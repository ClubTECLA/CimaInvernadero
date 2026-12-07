import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FiAlertTriangle, FiBattery, FiBell, FiChevronDown, FiMail, FiMapPin, FiRefreshCw, FiWifiOff } from "react-icons/fi";
import { useLocation } from "../../context/LocationContext";
import { API_URL } from "../../utils/api";
import { fetchAuth } from "../../utils/fetchAuth";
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
  ATRASADO: "Sin comunicación reciente",
  SIN_COMUNICACION: "Sin comunicación registrada",
};

async function requestJson(url, options) {
  const response = await fetchAuth(url, options);
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || "No fue posible completar la solicitud.");
  return data;
}

function correosDesdeTexto(value) {
  return [...new Set(String(value || "").split(/[\s,;]+/).map((email) => email.trim().toLowerCase()).filter(Boolean))];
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
  const [emailsText, setEmailsText] = useState("");
  const [events, setEvents] = useState(EVENT_DEFAULTS);
  const [testEmail, setTestEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [refreshingActive, setRefreshingActive] = useState(false);
  const [retryingIncidentId, setRetryingIncidentId] = useState(null);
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
      setEmailsText(data.correos.join("\n"));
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

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await requestJson(`${API_URL}/api/alertas/configuracion/${encodeURIComponent(locationId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ correos: correosDesdeTexto(emailsText), eventos: events }),
      });
      setNotice("Suscripciones guardadas. Los cambios se aplican al siguiente ciclo de revisión.");
      await load();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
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
            <label htmlFor="alert-recipients"><span><FiMail aria-hidden="true" /> Correos destinatarios</span>
              <textarea id="alert-recipients" rows="3" value={emailsText} onChange={(event) => setEmailsText(event.target.value)} placeholder="Una dirección por línea o separadas por coma" />
            </label>
            <small>Estos destinatarios recibirán los eventos habilitados de {location?.nombre}. Puede añadir varios correos.</small>
          </div>

          <div className="alert-subscriptions__event-list">
            {events.map((item) => {
              const meta = EVENT_LABELS[item.event_type];
              const batteryEvent = item.event_type === "BATERIA_BAJA";
              return <fieldset className="alert-subscriptions__event" key={item.event_type}>
                <legend>{meta.title}</legend>
                <p>{meta.description}</p>
                <label className="alert-subscriptions__toggle">
                  <input type="checkbox" checked={item.enabled} onChange={(event) => updateEvent(item.event_type, { enabled: event.target.checked })} />
                  <span>Activar este aviso</span>
                </label>
                {batteryEvent && <label className="alert-subscriptions__threshold">Avisar cuando la batería llegue a
                  <span><input type="number" min="1" max="50" step="1" value={item.battery_threshold} onChange={(event) => updateEvent(item.event_type, { battery_threshold: Number(event.target.value) })} disabled={!item.enabled} /> % o menos</span>
                </label>}
                <div className="alert-subscriptions__nodes-title"><strong>Nodos de {location?.nombre || "esta ubicación"}</strong><span>{item.node_ids.length} seleccionados</span><small>Los nodos inactivos o en mantenimiento se omiten.</small></div>
                {snapshot.nodos.length ? <div className="alert-subscriptions__nodes">
                  {snapshot.nodos.map((node) => <label key={node.id} className="alert-subscriptions__node">
                    <input type="checkbox" checked={item.node_ids.includes(Number(node.id))} disabled={!item.enabled || (batteryEvent && node.tipo_alimentacion !== "BATERIA")}
                      onChange={(event) => updateEvent(item.event_type, { node_ids: event.target.checked ? [...item.node_ids, Number(node.id)] : item.node_ids.filter((id) => id !== Number(node.id)) })} />
                    <span><strong>{node.nombre || `Nodo ${node.id}`}</strong>
                      <small>{node.zona || "Sin zona"} · {node.estado_administrativo || node.estado || "Sin estado"}{batteryEvent && node.tipo_alimentacion !== "BATERIA" ? " · Sin batería" : ""}</small>
                      {node.estado_comunicacion && <small className={`alert-subscriptions__connection is-${node.estado_comunicacion.toLowerCase()}`}>
                        {CONNECTION_LABELS[node.estado_comunicacion] || "Estado de comunicación no disponible"}
                      </small>}
                    </span>
                  </label>)}
                </div> : <p className="alert-subscriptions__empty">No hay nodos registrados en esta ubicación.</p>}
              </fieldset>;
            })}
          </div>

          <footer className="alert-subscriptions__actions">
            <span>{snapshot.correo_configurado ? "Servicio de correo configurado" : "Falta configurar SMTP en el servidor"}</span>
            <button type="submit" disabled={saving || loading}>{saving ? "Guardando…" : "Guardar suscripciones"}</button>
          </footer>
        </form>

        <form className="alert-subscriptions__test" onSubmit={sendTest}>
          <div className="alert-subscriptions__test-copy"><FiMail aria-hidden="true" /><span><strong>Verificar el correo</strong><small>Envíe un mensaje de prueba; no crea una alerta.</small><small>{snapshot.correo_configurado ? "El servidor de correo está listo." : "Se habilitará al configurar el correo del servidor."}</small></span></div>
          <div className="alert-subscriptions__test-address">
            <label htmlFor="alert-test-email">Destinatario de prueba</label>
            <input id="alert-test-email" type="email" required maxLength="254" value={testEmail} onChange={(event) => setTestEmail(event.target.value)} placeholder="correo@ejemplo.com" />
          </div>
          <button type="submit" disabled={testing || !snapshot.correo_configurado}><FiRefreshCw aria-hidden="true" /> {testing ? "Enviando…" : "Enviar prueba"}</button>
        </form>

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
