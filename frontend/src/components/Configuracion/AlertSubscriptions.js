import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FiAlertTriangle, FiBattery, FiBell, FiChevronDown, FiChevronLeft, FiChevronRight, FiMail, FiMapPin, FiRefreshCw, FiTrash2, FiWifiOff } from "react-icons/fi";
import { useLocation } from "../../context/LocationContext";
import { API_URL } from "../../utils/api";
import { fetchAuth } from "../../utils/fetchAuth";
import PaginationControls from "../ui/PaginationControls";
import "../../styles/alert-subscriptions.css";

const EVENT_DEFAULTS = [
  { event_type: "SIN_COMUNICACION", enabled: false, node_ids: [], battery_threshold: 20 },
  { event_type: "BATERIA_BAJA", enabled: false, node_ids: [], battery_threshold: 20 },
];
const EVENT_LABELS = {
  SIN_COMUNICACION: { title: "Nodo sin comunicación", description: "Se avisa cuando vence el intervalo esperado de contacto del nodo." },
  BATERIA_BAJA: { title: "Nodo con batería baja", description: "Se avisa si un nodo alimentado por batería reporta un nivel válido bajo el umbral." },
};
const CONNECTION_LABELS = {
  RECIBIENDO: "Comunicación reciente",
  ATRASADO: "Sin respuesta reciente",
  SIN_COMUNICACION: "Sin comunicación registrada",
};
const NODES_PER_PAGE = 3;
const RECIPIENTS_PER_PAGE = 5;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Envío de prueba: sirve para comprobar el servicio de correo sin abrir una alerta.
const SHOW_EMAIL_TEST = true;
const NODE_STATE_LABELS = { OPERATIVO: "Operativo", INACTIVO: "Inactivo", "EN MANTENIMIENTO": "En mantenimiento", FALLANDO: "Sin respuesta" };

async function requestJson(url, options) {
  const response = await fetchAuth(url, options);
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || "No fue posible completar la solicitud.");
  return data;
}

function normalizarCorreos(values) {
  return [...new Set(values.map((email) => String(email || "").trim().toLowerCase()).filter(Boolean))];
}

function formatoFecha(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("es-MX");
}

function estadoCorreo(value) {
  const labels = {
    SENT: "Correo enviado",
    PENDING: "Correo pendiente",
    FAILED: "No se pudo enviar el correo",
    SIN_DESTINATARIO: "Sin destinatarios registrados",
  };
  return labels[value] || "Estado del correo no disponible";
}

export default function AlertSubscriptions() {
  const { ubicaciones, ubicacionId } = useLocation();
  const [locationId, setLocationId] = useState(ubicacionId || "");
  const [snapshot, setSnapshot] = useState(null);
  const [recipients, setRecipients] = useState([]);
  const [recipientPage, setRecipientPage] = useState(1);
  const [editingRecipientIndex, setEditingRecipientIndex] = useState(null);
  const [recipientDraft, setRecipientDraft] = useState("");
  const [isAddingRecipient, setIsAddingRecipient] = useState(false);
  const [events, setEvents] = useState(EVENT_DEFAULTS);
  const [testEmail, setTestEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [refreshingActive, setRefreshingActive] = useState(false);
  const [retryingIncidentId, setRetryingIncidentId] = useState(null);
  const [nodePages, setNodePages] = useState({});
  const loadSequence = useRef(0);
  const previousContextLocationId = useRef(ubicacionId);
  const location = useMemo(() => ubicaciones.find((item) => String(item.id) === String(locationId)), [ubicaciones, locationId]);

  useEffect(() => {
    if (!ubicaciones.length) return;
    const contextChanged = String(previousContextLocationId.current || "") !== String(ubicacionId || "");
    previousContextLocationId.current = ubicacionId;
    const contextLocationExists = ubicaciones.some((item) => String(item.id) === String(ubicacionId));
    if (contextChanged && contextLocationExists && String(ubicacionId) !== String(locationId)) {
      setLocationId(String(ubicacionId));
    } else if (!ubicaciones.some((item) => String(item.id) === String(locationId))) {
      setLocationId(String(ubicaciones[0].id));
    }
  }, [ubicaciones, ubicacionId, locationId]);

  const load = useCallback(async () => {
    if (!locationId) return;
    const sequence = ++loadSequence.current;
    setLoading(true);
    setError("");
    setSnapshot(null);
    try {
      const data = await requestJson(`${API_URL}/api/alertas/configuracion?ubicacion_id=${encodeURIComponent(locationId)}`);
      if (sequence !== loadSequence.current) return;
      setSnapshot(data);
      setRecipients((data.destinatarios || data.correos.map((email) => ({ email, enabled: true })))
        .map((item) => ({ email: item.email, enabled: item.enabled !== false })));
      setRecipientPage(1);
      setEditingRecipientIndex(null);
      setRecipientDraft("");
      setIsAddingRecipient(false);
      setTestEmail(data.correos[0] || "");
      setEvents(EVENT_DEFAULTS.map((base) => ({ ...base, ...(data.eventos.find((item) => item.event_type === base.event_type) || {}) })));
    } catch (loadError) {
      if (sequence !== loadSequence.current) return;
      setSnapshot(null);
      setError(loadError.message);
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }, [locationId]);

  const refreshActive = useCallback(async () => {
    if (!locationId) return;
    setRefreshingActive(true);
    try {
      const data = await requestJson(`${API_URL}/api/alertas/activas?ubicacion_id=${encodeURIComponent(locationId)}`);
      setSnapshot((current) => current ? { ...current, alertas_activas: data.alertas_activas } : current);
    } catch (refreshError) {
      setError(refreshError.message);
    } finally {
      setRefreshingActive(false);
    }
  }, [locationId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => () => { loadSequence.current += 1; }, [load]);
  useEffect(() => {
    if (!snapshot) return undefined;
    const timer = window.setInterval(refreshActive, 30000);
    return () => window.clearInterval(timer);
  }, [snapshot, refreshActive]);

  function updateEvent(eventType, update) {
    setEvents((current) => current.map((item) => item.event_type === eventType ? { ...item, ...update } : item));
  }

  async function persistSubscriptions(recipientRows) {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await requestJson(`${API_URL}/api/alertas/configuracion/${encodeURIComponent(locationId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          correos: normalizarCorreos(recipientRows.map((item) => item.email)),
          destinatarios: recipientRows.map((item) => ({ ...item, email: String(item.email || "").trim().toLowerCase() })),
          eventos: events,
        }),
      });
      setNotice("Suscripciones guardadas. Los cambios se aplican al siguiente ciclo de revisión.");
      setEditingRecipientIndex(null);
      setRecipientDraft("");
      setIsAddingRecipient(false);
      await load();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  async function save(event) {
    event.preventDefault();
    if (editingRecipientIndex !== null) {
      setError("Guarde o cancele la edición del correo antes de guardar las suscripciones.");
      return;
    }
    await persistSubscriptions(recipients);
  }

  function startEditingRecipient(index) {
    setEditingRecipientIndex(index);
    setRecipientDraft(recipients[index]?.email || "");
    setIsAddingRecipient(false);
    setError("");
  }

  function addRecipient() {
    if (editingRecipientIndex !== null) {
      setError("Guarde o cancele la edición actual antes de añadir otro correo.");
      return;
    }
    const index = recipients.length;
    setRecipients([...recipients, { email: "", enabled: true }]);
    setRecipientPage(Math.floor(index / RECIPIENTS_PER_PAGE) + 1);
    setEditingRecipientIndex(index);
    setRecipientDraft("");
    setIsAddingRecipient(true);
    setError("");
  }

  function cancelRecipientEdit() {
    if (isAddingRecipient) {
      const remaining = recipients.filter((_, index) => index !== editingRecipientIndex);
      setRecipients(remaining);
      setRecipientPage((page) => Math.min(page, Math.max(1, Math.ceil(remaining.length / RECIPIENTS_PER_PAGE))));
    }
    setEditingRecipientIndex(null);
    setRecipientDraft("");
    setIsAddingRecipient(false);
    setError("");
  }

  function removeRecipient(index) {
    const remaining = recipients.filter((_, row) => row !== index);
    setRecipients(remaining);
    if (editingRecipientIndex === index) {
      setEditingRecipientIndex(null);
      setRecipientDraft("");
      setIsAddingRecipient(false);
    } else if (editingRecipientIndex !== null && editingRecipientIndex > index) {
      setEditingRecipientIndex(editingRecipientIndex - 1);
    }
    setRecipientPage((page) => Math.min(page, Math.max(1, Math.ceil(remaining.length / RECIPIENTS_PER_PAGE))));
  }

  async function saveRecipient(index) {
    const email = recipientDraft.trim().toLowerCase();
    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
      setError("Escriba una dirección de correo válida antes de guardar.");
      return;
    }
    if (recipients.some((item, row) => row !== index && item.email.trim().toLowerCase() === email)) {
      setError("Ese correo ya está registrado en esta ubicación.");
      return;
    }
    const updatedRecipients = recipients.map((item, row) => row === index ? { ...item, email } : item);
    await persistSubscriptions(updatedRecipients);
  }

  async function sendTest(event) {
    event.preventDefault();
    setTesting(true);
    setError("");
    setNotice("");
    try {
      await requestJson(`${API_URL}/api/alertas/correo-prueba`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ correo: testEmail }),
      });
      setNotice("Correo de prueba enviado. Confirme su recepción en el buzón.");
    } catch (testError) {
      setError(testError.message);
    } finally {
      setTesting(false);
    }
  }

  async function retryFailedEmail(incidentId) {
    setRetryingIncidentId(incidentId);
    setError("");
    setNotice("");
    try {
      await requestJson(`${API_URL}/api/alertas/activas/${incidentId}/reintentar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ubicacion_id: Number(locationId) }),
      });
      setNotice("Correo puesto nuevamente en la cola de envío.");
      await refreshActive();
    } catch (retryError) {
      setError(retryError.message);
    } finally {
      setRetryingIncidentId(null);
    }
  }

  const recipientPageCount = Math.max(1, Math.ceil(recipients.length / RECIPIENTS_PER_PAGE));
  const currentRecipientPage = Math.min(recipientPage, recipientPageCount);
  const firstRecipientIndex = (currentRecipientPage - 1) * RECIPIENTS_PER_PAGE;
  const visibleRecipients = recipients
    .slice(firstRecipientIndex, firstRecipientIndex + RECIPIENTS_PER_PAGE)
    .map((recipient, offset) => ({ recipient, index: firstRecipientIndex + offset }));

  return (
    <section className="alert-subscriptions" aria-labelledby="alert-subscriptions-title">
      <header className="alert-subscriptions__header">
        <div><span className="alert-subscriptions__eyebrow"><FiBell aria-hidden="true" /> Administración</span>
          <h2 id="alert-subscriptions-title">Alertas por correo</h2>
          <p>Elija los nodos que se vigilan y quién recibe avisos en cada ubicación.</p>
        </div>
        <label className="alert-subscriptions__location">Ubicación
          {ubicaciones.length > 1 ? <span className="alert-subscriptions__location-control">
            <select value={locationId} onChange={(event) => setLocationId(event.target.value)} aria-label="Seleccionar ubicación">
              {ubicaciones.map((item) => <option key={item.id} value={item.id}>{item.nombre}</option>)}
            </select>
            <FiChevronDown aria-hidden="true" />
          </span> : <span className="alert-subscriptions__location-fixed">
            <FiMapPin aria-hidden="true" />
            {location?.nombre || ubicaciones[0]?.nombre || "No hay ubicaciones registradas"}
          </span>}
        </label>
      </header>

      {error && <div className="alert-subscriptions__message is-error" role="alert">{error}</div>}
      {notice && <div className="alert-subscriptions__message is-success" role="status">{notice}</div>}

      {loading && !snapshot ? <p className="alert-subscriptions__empty" role="status">Cargando configuración…</p> : !location ?
        <p className="alert-subscriptions__empty" role="status">Registre una ubicación para configurar sus alertas.</p> : snapshot && <>
        <form onSubmit={save}>
          <div className="alert-subscriptions__recipient-panel">
            <div className="alert-subscriptions__recipient-heading">
              <div><strong><FiMail aria-hidden="true" /> Destinatarios de {location?.nombre}</strong>
                <small>Quién recibe los avisos de esta ubicación.</small></div>
              <button type="button" className="alert-subscriptions__recipient-add" onClick={addRecipient} disabled={saving || editingRecipientIndex !== null}>Añadir correo</button>
            </div>
            <div className="alert-subscriptions__recipient-table-wrap">
              <table className="alert-subscriptions__recipient-table">
                <thead><tr><th scope="col">Correo</th><th scope="col">Recibe estos avisos</th><th scope="col">Estado</th><th scope="col"><span className="visually-hidden">Acciones</span></th></tr></thead>
                <tbody>
                  {visibleRecipients.map(({ recipient, index }) => {
                    const isEditing = editingRecipientIndex === index;
                    return <tr key={`recipient-${index}`} className={recipient.enabled ? "is-enabled" : "is-disabled"}>
                    <td data-label="Correo"><input
                      type="email" maxLength="254" value={isEditing ? recipientDraft : recipient.email}
                      onChange={(event) => setRecipientDraft(event.target.value)}
                      aria-label={`Correo destinatario ${index + 1}`} placeholder="nombre@ejemplo.com"
                      readOnly={!isEditing} required={isEditing}
                    /></td>
                    <td data-label="Recibe estos avisos"><div className="alert-subscriptions__recipient-events">
                      {events.filter((item) => item.enabled && item.node_ids.length).map((item) => {
                        const title = EVENT_LABELS[item.event_type]?.title || item.event_type;
                        const nodes = snapshot.nodos.filter((node) => item.node_ids.includes(Number(node.id))).map((node) => node.nombre || `Nodo ${node.id}`);
                        return <span className="alert-subscriptions__recipient-event" key={item.event_type}>
                          <strong>{title}</strong><small>{nodes.length ? nodes.join(", ") : "Sin nodos seleccionados"}</small>
                        </span>;
                      })}
                      {!events.some((item) => item.enabled && item.node_ids.length) && <small className="alert-subscriptions__no-events">Sin avisos activos en esta ubicación</small>}
                    </div></td>
                    <td data-label="Estado"><label className="alert-subscriptions__recipient-status">
                      <input type="checkbox" role="switch" className="alert-subscriptions__switch" checked={recipient.enabled} onChange={(event) => setRecipients((current) => current.map((item, row) => row === index ? { ...item, enabled: event.target.checked } : item))} aria-label={`Habilitar alertas para el correo ${index + 1}`} disabled={saving} />
                      <span>{recipient.enabled ? "Activo" : "En pausa"}</span>
                    </label></td>
                    <td data-label="Acciones"><div className="alert-subscriptions__recipient-actions">
                      {isEditing ? <>
                        <button type="button" className="alert-subscriptions__primary-action" onClick={() => saveRecipient(index)} disabled={saving || loading} aria-label={`Guardar correo destinatario ${index + 1}`}>{saving ? "Guardando…" : "Guardar"}</button>
                        <button type="button" className="alert-subscriptions__recipient-cancel" onClick={cancelRecipientEdit} disabled={saving}>Cancelar</button>
                      </> : <button type="button" className="alert-subscriptions__recipient-edit" onClick={() => startEditingRecipient(index)} disabled={saving || editingRecipientIndex !== null} aria-label={`Editar correo destinatario ${index + 1}`}>Editar</button>}
                      <button type="button" className="alert-subscriptions__recipient-remove" onClick={() => removeRecipient(index)} aria-label={`Quitar correo destinatario ${index + 1}`} title="Quitar correo" disabled={saving}><FiTrash2 aria-hidden="true" /></button>
                    </div></td>
                  </tr>;
                  })}
                  {!recipients.length && <tr><td colSpan="4"><p className="alert-subscriptions__recipient-empty">Aún no hay destinatarios. Añada un correo para recibir avisos.</p></td></tr>}
                </tbody>
              </table>
            </div>
            {recipientPageCount > 1 && <PaginationControls
              className="alert-subscriptions__recipient-pagination"
              page={currentRecipientPage}
              pageCount={recipientPageCount}
              onChange={setRecipientPage}
              ariaLabel="Paginación de correos destinatarios"
              previousLabel="Correos anteriores"
              nextLabel="Más correos"
              pageText={`${firstRecipientIndex + 1}–${Math.min(firstRecipientIndex + RECIPIENTS_PER_PAGE, recipients.length)} de ${recipients.length}`}
            />}
            <small className="alert-subscriptions__recipient-note">Los avisos que active abajo llegan a todos los correos activos. Un correo que se reactiva solo recibe alertas nuevas.</small>
          </div>

          <div className="alert-subscriptions__event-list">
            {events.map((item) => {
              const meta = EVENT_LABELS[item.event_type];
              const batteryEvent = item.event_type === "BATERIA_BAJA";
              const EventIcon = batteryEvent ? FiBattery : FiWifiOff;
              return <fieldset className={`alert-subscriptions__event${batteryEvent ? " is-battery" : " is-communication"}`} key={item.event_type}>
                <legend className="alert-subscriptions__event-legend">
                  <span className="alert-subscriptions__event-icon" aria-hidden="true"><EventIcon /></span>
                  <span>{meta.title}</span>
                </legend>
                <p className="alert-subscriptions__event-description">{meta.description}</p>
                <label className="alert-subscriptions__toggle">
                  <input type="checkbox" role="switch" checked={item.enabled} onChange={(event) => updateEvent(item.event_type, { enabled: event.target.checked })} />
                  <span className="alert-subscriptions__toggle-track" aria-hidden="true" />
                  <strong>{item.enabled ? "Aviso activo" : "Aviso apagado"}</strong>
                  <small>{item.enabled ? "Se enviará correo" : "No se enviará correo"}</small>
                </label>
                {batteryEvent && <label className="alert-subscriptions__threshold">Avisar cuando la batería llegue a
                  <span><input type="number" min="1" max="50" step="1" value={item.battery_threshold} onChange={(event) => updateEvent(item.event_type, { battery_threshold: Number(event.target.value) })} disabled={!item.enabled} /> % o menos</span>
                </label>}
                {snapshot.nodos.length ? (() => {
                  const pageCount = Math.ceil(snapshot.nodos.length / NODES_PER_PAGE);
                  const page = Math.min(nodePages[item.event_type] || 0, pageCount - 1);
                  const pageNodes = snapshot.nodos.slice(page * NODES_PER_PAGE, (page + 1) * NODES_PER_PAGE);
                  const eligibleNodes = snapshot.nodos.filter((node) => !batteryEvent || node.tipo_alimentacion === "BATERIA");
                  const allEligibleSelected = eligibleNodes.length > 0 && eligibleNodes.every((node) => item.node_ids.includes(Number(node.id)));
                  const firstNode = page * NODES_PER_PAGE + 1;
                  const lastNode = Math.min((page + 1) * NODES_PER_PAGE, snapshot.nodos.length);
                  return <>
                  <div className="alert-subscriptions__nodes-title">
                    <div><strong>Nodos a vigilar</strong><small>{item.enabled ? "Los inactivos o en mantenimiento se omiten." : "Active el aviso para elegir nodos."}</small></div>
                    <div className="alert-subscriptions__node-selection-actions">
                      <span>{item.node_ids.length} de {eligibleNodes.length}</span>
                      <button type="button" onClick={() => updateEvent(item.event_type, {
                        node_ids: allEligibleSelected ? [] : eligibleNodes.map((node) => Number(node.id)),
                      })} disabled={!item.enabled || !eligibleNodes.length}>
                        {allEligibleSelected ? "Quitar todos" : "Seleccionar todos"}
                      </button>
                    </div>
                  </div>
                  <div className="alert-subscriptions__nodes">
                  {pageNodes.map((node) => {
                    const selected = item.node_ids.includes(Number(node.id));
                    const disabled = !item.enabled || (batteryEvent && node.tipo_alimentacion !== "BATERIA");
                    const nodeStateKey = String(node.estado_administrativo || node.estado || "").toUpperCase();
                    // Solo se marca lo que impide la alerta: estado distinto de operativo o nodo sin batería.
                    const nodeTags = [
                      nodeStateKey && nodeStateKey !== "OPERATIVO" ? NODE_STATE_LABELS[nodeStateKey] || nodeStateKey.toLowerCase() : null,
                      !nodeStateKey ? "Sin estado" : null,
                      batteryEvent && node.tipo_alimentacion !== "BATERIA" ? "Sin batería" : null,
                    ].filter(Boolean);
                    return <label key={node.id} className={`alert-subscriptions__node${selected ? " is-selected" : ""}${disabled ? " is-disabled" : ""}`}>
                    <input type="checkbox" checked={selected} disabled={disabled}
                      onChange={(event) => updateEvent(item.event_type, { node_ids: event.target.checked ? [...item.node_ids, Number(node.id)] : item.node_ids.filter((id) => id !== Number(node.id)) })} />
                    <span className="alert-subscriptions__node-copy">
                      <strong>{node.nombre || `Nodo ${node.id}`}</strong>
                      <small className="alert-subscriptions__node-meta">{node.zona || "Sin zona"}</small>
                      {nodeTags.length > 0 && <small className="alert-subscriptions__node-state">{nodeTags.join(" · ")}</small>}
                      {node.estado_comunicacion && <small className={`alert-subscriptions__connection is-${node.estado_comunicacion.toLowerCase()}`}>
                        {CONNECTION_LABELS[node.estado_comunicacion] || "Estado de comunicación no disponible"}
                      </small>}
                    </span>
                  </label>;
                  })}
                  </div>
                  {pageCount > 1 && <nav className="alert-subscriptions__node-pagination" aria-label={`Paginación de nodos: ${meta.title}`}>
                    <span>{firstNode}–{lastNode} de {snapshot.nodos.length}</span>
                    <div>
                      <button type="button" aria-label="Página anterior" onClick={() => setNodePages((current) => ({ ...current, [item.event_type]: page - 1 }))} disabled={page === 0}><FiChevronLeft aria-hidden="true" /></button>
                      <span aria-live="polite">{page + 1} / {pageCount}</span>
                      <button type="button" aria-label="Página siguiente" onClick={() => setNodePages((current) => ({ ...current, [item.event_type]: page + 1 }))} disabled={page >= pageCount - 1}><FiChevronRight aria-hidden="true" /></button>
                    </div>
                  </nav>}
                  </>;
                })() : <p className="alert-subscriptions__empty">No hay nodos registrados en esta ubicación.</p>}
              </fieldset>;
            })}
          </div>

          <footer className="alert-subscriptions__actions">
            <span>{editingRecipientIndex !== null ? "Guarde o cancele la edición del correo para continuar." : snapshot.correo_configurado ? "Servicio de correo configurado" : "Falta configurar el servicio de correo en el servidor"}</span>
            <button type="submit" className="alert-subscriptions__primary-action" disabled={saving || loading || editingRecipientIndex !== null}>{saving ? "Guardando…" : "Guardar suscripciones"}</button>
          </footer>
        </form>

        {SHOW_EMAIL_TEST && <form className="alert-subscriptions__test" onSubmit={sendTest}>
          <div className="alert-subscriptions__test-copy"><FiMail aria-hidden="true" /><span><strong>Verificar el correo</strong><small>Envíe un mensaje de prueba; no crea una alerta.</small><small>{snapshot.correo_configurado ? "El servicio de correo está listo." : "Se habilitará al configurar el correo del servidor."}</small></span></div>
          <div className="alert-subscriptions__test-address">
            <label htmlFor="alert-test-email">Destinatario de prueba</label>
            <input id="alert-test-email" type="email" required maxLength="254" value={testEmail} onChange={(event) => setTestEmail(event.target.value)} placeholder="correo@ejemplo.com" />
          </div>
          <button type="submit" className="alert-subscriptions__primary-action" disabled={testing || !snapshot.correo_configurado}><FiRefreshCw aria-hidden="true" /> {testing ? "Enviando…" : "Enviar prueba"}</button>
        </form>}

        <section className="alert-subscriptions__active" aria-labelledby="active-alerts-title">
          <div className="alert-subscriptions__section-heading"><div><h3 id="active-alerts-title">Alertas activas</h3><p>Incidencias actuales de esta ubicación.</p></div><div className="alert-subscriptions__active-tools"><span>{snapshot.alertas_activas.length}</span><button type="button" className="alert-subscriptions__refresh" onClick={refreshActive} disabled={refreshingActive} aria-label="Actualizar alertas activas"><FiRefreshCw aria-hidden="true" /></button></div></div>
            {snapshot.alertas_activas.length ? <ul>{snapshot.alertas_activas.map((alert) => {
              const esSinComunicacion = alert.event_type === "SIN_COMUNICACION";
              const IconoAlerta = esSinComunicacion ? FiWifiOff : FiBattery;
              return <li key={alert.id} className={esSinComunicacion ? "is-communication" : "is-battery"}>
            <span className="alert-subscriptions__incident-icon" aria-hidden="true"><IconoAlerta /></span>
            <span className="alert-subscriptions__incident-copy"><strong>{EVENT_LABELS[alert.event_type]?.title || alert.event_type}</strong><small>{alert.dispositivo} · {alert.zona || "Sin zona"} · Desde {formatoFecha(alert.opened_at)}</small><small>{estadoCorreo(alert.correo_estado)}</small></span>
            {alert.event_type === "BATERIA_BAJA" && <b>{alert.observed_value}%</b>}
            {alert.correo_estado === "FAILED" && <button type="button" onClick={() => retryFailedEmail(alert.id)} disabled={retryingIncidentId === alert.id}>{retryingIncidentId === alert.id ? "Reintentando…" : "Reintentar correo"}</button>}
          </li>;
            })}</ul> : <p className="alert-subscriptions__empty"><FiAlertTriangle aria-hidden="true" /> No hay alertas activas para esta ubicación.</p>}
        </section>
      </>}
    </section>
  );
}
