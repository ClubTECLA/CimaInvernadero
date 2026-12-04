import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Modal from "react-bootstrap/Modal";
import { API_URL, fetchJson } from "../../utils/api";
import { fetchAuth } from "../../utils/fetchAuth";
import { useLocation } from "../../context/LocationContext";
import "../../styles/gateway-admin.css";

const gatewayApi = `${API_URL}/api/gateway/v1`;
const REGISTROS_POR_PAGINA = 5;

async function gatewayJson(url, options) {
  let response;
  try {
    response = await fetchAuth(url, options);
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new Error("No fue posible conectar con el servidor. Compruebe su conexión e inténtelo de nuevo.");
  }

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status >= 500) {
      throw new Error("El servidor encontró un problema. Inténtelo de nuevo más tarde.");
    }
    const messages = {
      401: "La sesión terminó. Inicie sesión nuevamente.",
      403: "No tiene permiso para realizar esta acción.",
      404: "No se encontró la información solicitada.",
      408: "La solicitud tardó demasiado. Inténtelo de nuevo.",
      429: "Hay muchas solicitudes en este momento. Espere un momento e inténtelo de nuevo.",
    };
    const message = response.status === 409 && body?.error
      ? body.error
      : messages[response.status] || body?.error || `No se pudo completar la solicitud (${response.status}).`;
    throw new Error(message);
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("El servidor devolvió una respuesta vacía o no válida. Actualice e inténtelo de nuevo.");
  }
  return body;
}

function manifestStatusText(value) {
  return ({
    CURRENT: "Configuración confirmada por el nodo",
    OUT_OF_DATE: "El nodo informó una configuración anterior",
    UNKNOWN: "Esperando confirmación del nodo",
    REVOKED: "Vínculo revocado",
  })[value] || "Esperando confirmación del nodo";
}

export default function GatewayAdmin() {
  const { ubicaciones } = useLocation();
  const [gateways, setGateways] = useState([]);
  const [nodes, setNodes] = useState([]);
  const [gatewayId, setGatewayId] = useState("");
  const [gatewayPage, setGatewayPage] = useState(1);
  const [gatewaySearch, setGatewaySearch] = useState("");
  const [gatewayLocationFilter, setGatewayLocationFilter] = useState("");
  const [assignmentPage, setAssignmentPage] = useState(1);
  const [gatewayView, setGatewayView] = useState("nodes");
  const [assignments, setAssignments] = useState([]);
  const [gatewayName, setGatewayName] = useState("");
  const [registerOpen, setRegisterOpen] = useState(false);
  const [newGatewayLocationId, setNewGatewayLocationId] = useState("");
  const [newGatewayPhysicalReference, setNewGatewayPhysicalReference] = useState("");
  const [gatewayLocationId, setGatewayLocationId] = useState("");
  const [gatewayPhysicalReference, setGatewayPhysicalReference] = useState("");
  const [manualSqlNodeId, setManualSqlNodeId] = useState("");
  const [manualLinkOpen, setManualLinkOpen] = useState(false);
  const [registeredIdentity, setRegisteredIdentity] = useState(null);
  const [identityLoading, setIdentityLoading] = useState(false);
  const [identityError, setIdentityError] = useState("");
  const [oneTimeKey, setOneTimeKey] = useState(null);
  const [credentialCopyStatus, setCredentialCopyStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [inventoryUnavailable, setInventoryUnavailable] = useState(false);
  const [gatewayDetailsUnavailable, setGatewayDetailsUnavailable] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingConfirmation, setPendingConfirmation] = useState(null);
  const gatewayIdRef = useRef(gatewayId);
  gatewayIdRef.current = gatewayId;

  const activeGateways = useMemo(() => gateways.filter((item) => Number(item.activo)), [gateways]);
  const filteredGateways = useMemo(() => {
    const query = gatewaySearch.trim().toLocaleLowerCase("es");
    return activeGateways.filter((item) => {
      const searchable = `${item.nombre || ""} ${item.referencia_fisica || ""} ${item.ubicacion_nombre || ""}`.toLocaleLowerCase("es");
      return (!query || searchable.includes(query)) &&
        (!gatewayLocationFilter || String(item.ubicacion_id || "") === gatewayLocationFilter);
    });
  }, [activeGateways, gatewaySearch, gatewayLocationFilter]);
  const gatewayPageCount = Math.max(1, Math.ceil(filteredGateways.length / REGISTROS_POR_PAGINA));
  const assignmentPageCount = Math.max(1, Math.ceil(assignments.length / REGISTROS_POR_PAGINA));
  const gatewaysOnPage = filteredGateways.slice((gatewayPage - 1) * REGISTROS_POR_PAGINA, gatewayPage * REGISTROS_POR_PAGINA);
  const assignmentsOnPage = assignments.slice((assignmentPage - 1) * REGISTROS_POR_PAGINA, assignmentPage * REGISTROS_POR_PAGINA);
  const availableNodes = useMemo(() => nodes.filter((node) => !assignments.some((assignment) => Number(assignment.activo) && Number(assignment.nodo_id) === Number(node.id))), [nodes, assignments]);
  const selectedGateway = activeGateways.find((item) => String(item.gateway_id) === String(gatewayId));
  const identityNodeId = manualSqlNodeId;

  useEffect(() => {
    setGatewayPage((page) => Math.min(page, gatewayPageCount));
    setAssignmentPage((page) => Math.min(page, assignmentPageCount));
  }, [gatewayPageCount, assignmentPageCount]);

  useEffect(() => {
    setGatewayPage(1);
    setGatewayId((current) => filteredGateways.some((item) => String(item.gateway_id) === String(current))
      ? current
      : String(filteredGateways[0]?.gateway_id || ""));
  }, [filteredGateways]);

  function selectGateway(id) {
    setGatewayId(String(id));
    setGatewayView("nodes");
    setGatewayDetailsUnavailable(false);
    setAssignments([]);
    setAssignmentPage(1);
    setManualSqlNodeId("");
    setManualLinkOpen(false);
  }

  useEffect(() => {
    let active = true;
    setRegisteredIdentity(null);
    setIdentityError("");
    if (!identityNodeId) {
      setIdentityLoading(false);
      return () => { active = false; };
    }
    setIdentityLoading(true);
    fetchAuth(`${API_URL}/api/dispositivos/nodos/${identityNodeId}/configuracion`)
      .then(async (response) => {
        const body = await response.json().catch(() => null);
        if (!response.ok || !body) throw new Error(body?.error || "No fue posible consultar la identificación registrada del nodo.");
        return body;
      })
      .then((body) => { if (active) setRegisteredIdentity(body); })
      .catch((error) => { if (active) setIdentityError(error.message || "No fue posible consultar los datos registrados del nodo."); })
      .finally(() => { if (active) setIdentityLoading(false); });
    return () => { active = false; };
  }, [identityNodeId]);

  useEffect(() => {
    if (!selectedGateway) return;
    setGatewayLocationId(selectedGateway.ubicacion_id ? String(selectedGateway.ubicacion_id) : "");
    setGatewayPhysicalReference(selectedGateway.referencia_fisica || "");
  }, [selectedGateway]);

  const refreshInventory = useCallback(async (preferredGateway = "") => {
    setLoading(true);
    try {
      const [gatewayResponse, nodeResponse] = await Promise.all([
        gatewayJson(`${gatewayApi}/gateways`),
        fetchJson(`${API_URL}/api/dispositivos`),
      ]);
      if (!Array.isArray(gatewayResponse.gateways) || !Array.isArray(nodeResponse)) {
        throw new Error("El servidor devolvió listas incompletas. Actualice e inténtelo de nuevo.");
      }
      const nextGateways = gatewayResponse.gateways;
      const nextActiveGateways = nextGateways.filter((item) => Number(item.activo));
      setGateways(nextGateways);
      setRegisterOpen(!nextGateways.some((item) => Number(item.activo)));
      setNodes(nodeResponse);
      const preferred = preferredGateway === "__select_first__" ? "" : preferredGateway || gatewayIdRef.current;
      const nextSelected = nextGateways.some((item) => String(item.gateway_id) === String(preferred) && Number(item.activo))
        ? String(preferred)
        : String(nextActiveGateways[0]?.gateway_id || "");
      setGatewayId(nextSelected);
      const selectedIndex = nextActiveGateways.findIndex((item) => String(item.gateway_id) === nextSelected);
      setGatewayPage(selectedIndex < 0 ? 1 : Math.floor(selectedIndex / REGISTROS_POR_PAGINA) + 1);
      setInventoryUnavailable(false);
      setError("");
      return nextSelected;
    } catch (err) {
      setError(err.message || "No fue posible cargar gateways y nodos.");
      setInventoryUnavailable(true);
      setGateways([]);
      setNodes([]);
      setAssignments([]);
      setRegisterOpen(false);
      return "";
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshGateway = useCallback(async (id = gatewayId) => {
    if (!id) {
      setAssignments([]);
      setGatewayDetailsUnavailable(false);
      return;
    }
    try {
      const assignmentResponse = await gatewayJson(`${gatewayApi}/gateways/${id}/nodes`);
      if (!Array.isArray(assignmentResponse.assignments)) {
        throw new Error("El servidor devolvió datos incompletos del gateway. Actualice e inténtelo de nuevo.");
      }
      setAssignments(assignmentResponse.assignments);
      setGatewayDetailsUnavailable(false);
      setError("");
    } catch (err) {
      setError(err.message || "No fue posible consultar los vínculos del gateway.");
      setAssignments([]);
      setGatewayDetailsUnavailable(true);
    }
  }, [gatewayId]);

  async function refreshAll() {
    const selected = await refreshInventory();
    if (selected) await refreshGateway(selected);
  }

  useEffect(() => { refreshInventory(); }, [refreshInventory]);
  useEffect(() => { refreshGateway(gatewayId); }, [gatewayId, refreshGateway]);
  async function createGateway(event) {
    event.preventDefault();
    if (!gatewayName.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const created = await gatewayJson(`${gatewayApi}/gateways`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre: gatewayName.trim(),
          ubicacion_id: newGatewayLocationId ? Number(newGatewayLocationId) : null,
          referencia_fisica: newGatewayPhysicalReference.trim() || null,
        }),
      });
      setOneTimeKey(created);
      setCredentialCopyStatus("");
      setGatewayName("");
      setNewGatewayLocationId("");
      setNewGatewayPhysicalReference("");
      const selected = await refreshInventory(String(created.gateway_id));
      await refreshGateway(selected || String(created.gateway_id));
      setNotice("Gateway registrado. Guarda la clave ahora: la API solo la entrega una vez.");
    } catch (err) {
      setError(err.message || "No fue posible registrar el gateway.");
    } finally {
      setBusy(false);
    }
  }

  async function copyGatewayCredential() {
    try {
      await navigator.clipboard.writeText(oneTimeKey.api_key);
      setCredentialCopyStatus("Clave copiada. Guárdela en el provisionamiento seguro del gateway.");
    } catch {
      setCredentialCopyStatus("No se pudo copiar automáticamente. Seleccione y copie la clave manualmente.");
    }
  }

  async function saveGatewayPhysicalLocation(event) {
    event.preventDefault();
    if (!selectedGateway) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await gatewayJson(`${gatewayApi}/gateways/${gatewayId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre: selectedGateway.nombre,
          ubicacion_id: gatewayLocationId ? Number(gatewayLocationId) : null,
          referencia_fisica: gatewayPhysicalReference.trim() || null,
        }),
      });
      setNotice("Ubicación física del gateway actualizada. No cambia las zonas de sus nodos ni sus asignaciones de radio.");
      await refreshInventory(gatewayId);
    } catch (err) {
      setError(err.message || "No fue posible guardar la ubicación del gateway.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteGateway() {
    if (!selectedGateway) return;
    const deletedId = String(selectedGateway.gateway_id);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await gatewayJson(`${gatewayApi}/gateways/${deletedId}`, { method: "DELETE" });
      setGateways((current) => current.filter((item) => String(item.gateway_id) !== deletedId));
      setGatewayId("");
      setAssignments([]);
      if (String(oneTimeKey?.gateway_id) === deletedId) setOneTimeKey(null);
      setNotice("Gateway eliminado.");
      await refreshInventory("__select_first__");
    } catch (err) {
      setError(err.message || "No fue posible eliminar el gateway.");
    } finally {
      setBusy(false);
    }
  }

  async function assignKnownNode(event) {
    event.preventDefault();
    if (!gatewayId || !manualSqlNodeId || !registeredIdentity?.firmware_node_id || !registeredIdentity?.mac_address) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await gatewayJson(`${gatewayApi}/gateways/${gatewayId}/nodes`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nodo_id: Number(manualSqlNodeId),
          firmware_node_id: Number(registeredIdentity.firmware_node_id),
          mac_address: registeredIdentity.mac_address,
        }),
      });
      setNotice("Vínculo guardado en la plataforma. Queda pendiente hasta que el nodo reporte esta configuración.");
      setManualSqlNodeId("");
      setManualLinkOpen(false);
      await refreshGateway();
      await refreshInventory(gatewayId);
      setGatewayView("nodes");
    } catch (err) {
      setError(err.message || "No fue posible vincular el nodo.");
    } finally {
      setBusy(false);
    }
  }

  async function revokeAssignment(assignment) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await gatewayJson(`${gatewayApi}/gateways/${gatewayId}/nodes/${assignment.nodo_id}`, { method: "DELETE" });
      setNotice("Vínculo revocado; el historial de asignación se conserva.");
      await refreshGateway();
      await refreshInventory(gatewayId);
    } catch (err) {
      setError(err.message || "No fue posible revocar el vínculo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="gateway-admin" aria-labelledby="gateway-admin-title">
      <Modal
        show={Boolean(pendingConfirmation)}
        onHide={() => !busy && setPendingConfirmation(null)}
        centered
        dialogClassName="gateway-confirm-dialog"
        aria-labelledby="gateway-confirm-title"
      >
        <Modal.Header closeButton={!busy}>
          <Modal.Title id="gateway-confirm-title">{pendingConfirmation?.title}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p>{pendingConfirmation?.message}</p>
          {pendingConfirmation?.detail && <p className="gateway-confirm-detail">{pendingConfirmation.detail}</p>}
        </Modal.Body>
        <Modal.Footer>
          <button type="button" className="gateway-confirm-cancel" onClick={() => setPendingConfirmation(null)} disabled={busy}>Cancelar</button>
          <button
            type="button"
            className="gateway-confirm-action"
            disabled={busy}
            onClick={() => {
              const action = pendingConfirmation?.onConfirm;
              setPendingConfirmation(null);
              action?.();
            }}
          >
            {pendingConfirmation?.confirmLabel || "Confirmar"}
          </button>
        </Modal.Footer>
      </Modal>
      <header className="gateway-admin-heading">
        <div>
          <h2 id="gateway-admin-title">Gateways</h2>
          <p>Registre los equipos y revise qué nodos se comunican con cada uno.</p>
        </div>
        {!inventoryUnavailable && <button type="button" className="gateway-refresh" onClick={refreshAll} disabled={loading || busy}>Actualizar</button>}
      </header>

      <div className="gateway-link-guidance" role="note" aria-label="Información sobre los vínculos">
        <strong>Antes de vincular</strong>
        <p>Seleccione manualmente el nodo registrado y confirme sus datos. El vínculo se guarda en la plataforma; aparecerá como confirmado cuando el nodo reporte su configuración. Cada nodo puede tener un solo vínculo vigente.</p>
      </div>

      {inventoryUnavailable ? <div className="gateway-offline-state" role="alert">
        <strong>{error.startsWith("No fue posible conectar") ? "No hay conexión con el servidor" : "No fue posible cargar la información"}</strong>
        <p>{error}</p>
        <button type="button" onClick={refreshAll} disabled={loading || busy}>{loading ? "Conectando…" : "Reintentar conexión"}</button>
      </div> : error && !gatewayDetailsUnavailable && <p className="gateway-feedback gateway-feedback-error" role="alert">{error}</p>}
      {notice && <p className="gateway-feedback gateway-feedback-success" role="status">{notice}</p>}
      {oneTimeKey && <div className="gateway-secret" role="region" aria-labelledby="gateway-secret-title">
        <strong id="gateway-secret-title">Guarde esta clave ahora; no volverá a mostrarse</strong>
        <code>{oneTimeKey.api_key}</code>
        <span>Gateway #{oneTimeKey.gateway_id} · Servidor: {oneTimeKey.api_base_url || "Sin configurar; consulte a quien instaló el sistema."}</span>
        <details className="gateway-secret-help">
          <summary>¿Qué hago con esta clave?</summary>
          <p>Este registro no configura el equipo. La persona que instala el firmware debe agregar el ID del gateway y esta clave en su configuración segura y actualizar el equipo. La página local del ESP32 actualmente no permite ingresar estos dos datos.</p>
        </details>
        {credentialCopyStatus && <span role="status">{credentialCopyStatus}</span>}
        <div className="gateway-secret-actions">
          <button type="button" onClick={copyGatewayCredential}>Copiar clave</button>
          <button type="button" className="gateway-secret-dismiss" onClick={() => { setOneTimeKey(null); setCredentialCopyStatus(""); }}>Ya guardé la clave</button>
        </div>
      </div>}

      {!inventoryUnavailable && <details className="gateway-admin-card gateway-register-card" open={registerOpen} onToggle={(event) => setRegisterOpen(event.currentTarget.open)}>
        <summary className="gateway-details-summary"><span><strong>Registrar un gateway</strong><small>Solo necesita hacerlo una vez por equipo.</small></span></summary>
        <form onSubmit={createGateway} className="gateway-inline-form">
          <label htmlFor="gateway-new-name">Nombre descriptivo</label>
          <input id="gateway-new-name" value={gatewayName} maxLength={120} onChange={(event) => setGatewayName(event.target.value)} placeholder="Ej. Gateway principal" required />
          <label htmlFor="gateway-new-location">Ubicación física (opcional)</label>
          <select id="gateway-new-location" value={newGatewayLocationId} onChange={(event) => setNewGatewayLocationId(event.target.value)}>
            <option value="">Sin ubicación física asignada</option>
            {ubicaciones.map((location) => <option key={location.id} value={location.id}>{location.nombre}</option>)}
          </select>
          <label htmlFor="gateway-new-reference">Referencia de montaje (opcional)</label>
          <input id="gateway-new-reference" value={newGatewayPhysicalReference} maxLength={255} onChange={(event) => setNewGatewayPhysicalReference(event.target.value)} placeholder="Ej. pared norte, cerca de la entrada" />
          <button type="submit" disabled={busy || !gatewayName.trim()}>Registrar</button>
        </form>
        <p className="gateway-help">La clave aparecerá una sola vez. Téngala lista para entregarla de forma segura a quien instalará el equipo.</p>
      </details>}

      {!inventoryUnavailable && <div className="gateway-management-layout">
        <aside className="gateway-directory" aria-labelledby="gateway-directory-title">
          <div className="gateway-directory-heading">
            <h3 id="gateway-directory-title">Gateways habilitados</h3>
            <span>{activeGateways.length}</span>
          </div>
          {activeGateways.length > 1 && <div className="gateway-directory-tools" aria-label="Filtros de gateways">
            <label className="gateway-directory-search">
              <span>Buscar equipo o montaje</span>
              <input type="search" value={gatewaySearch} onChange={(event) => setGatewaySearch(event.target.value)} placeholder="Ej. Gateway norte" />
            </label>
            <label>
              <span>Ubicación</span>
              <select value={gatewayLocationFilter} onChange={(event) => setGatewayLocationFilter(event.target.value)}>
                <option value="">Todas las ubicaciones</option>
                {ubicaciones.map((location) => <option key={location.id} value={location.id}>{location.nombre}</option>)}
              </select>
            </label>
          </div>}
          {loading && !activeGateways.length ? <p className="gateway-empty">Cargando gateways…</p> : error && !activeGateways.length ? <p className="gateway-empty">No se pudo cargar la lista. Use “Actualizar” para volver a intentarlo.</p> : !activeGateways.length ? <p className="gateway-empty">No hay gateways habilitados disponibles.</p> : !filteredGateways.length ? <p className="gateway-empty">No hay equipos que coincidan con estos filtros.</p> : <>
            <div className="gateway-directory-list" role="group" aria-label="Gateways disponibles">
              {gatewaysOnPage.map((item) => (
                <button
                  key={item.gateway_id}
                  type="button"
                  className={`gateway-directory-row${String(item.gateway_id) === String(gatewayId) ? " selected" : ""}`}
                  aria-pressed={String(item.gateway_id) === String(gatewayId)}
                  onClick={() => selectGateway(item.gateway_id)}
                >
                  <strong>{item.nombre}</strong>
                  <span>{item.ubicacion_nombre || "Sin ubicación física"}{item.referencia_fisica ? ` · ${item.referencia_fisica}` : " · Sin referencia de montaje"}</span>
                </button>
              ))}
            </div>
            <GatewayPagination page={gatewayPage} pageCount={gatewayPageCount} total={filteredGateways.length} onChange={setGatewayPage} label="Páginas de gateways" />
          </>}
        </aside>

        <div className="gateway-workspace">
          {!selectedGateway ? <div className="gateway-workspace-empty"><p>{loading ? "Cargando la información…" : "Seleccione un gateway para revisar sus nodos y su ubicación."}</p></div> : <>
            <header className="gateway-selected-heading">
              <div>
                <h3>{selectedGateway.nombre}</h3>
                <p>{selectedGateway.ubicacion_nombre || "Sin ubicación física"}{selectedGateway.referencia_fisica ? ` · ${selectedGateway.referencia_fisica}` : ""}</p>
              </div>
              <span className="gateway-status-pill">Habilitado</span>
            </header>

            {gatewayDetailsUnavailable ? <div className="gateway-offline-state" role="alert">
              <strong>No se pudo actualizar este gateway</strong>
              <p>{error}</p>
              <button type="button" onClick={() => refreshGateway()} disabled={busy}>Reintentar</button>
            </div> : <>
            <div className="gateway-workspace-tabs" role="group" aria-label="Información del gateway">
              <button type="button" aria-pressed={gatewayView === "nodes"} onClick={() => setGatewayView("nodes")}>Nodos vinculados {assignments.length > 0 && <span>{assignments.length}</span>}</button>
              <button type="button" aria-pressed={gatewayView === "location"} onClick={() => setGatewayView("location")}>Ubicación y equipo</button>
            </div>

            {gatewayView === "nodes" && <section className="gateway-workspace-panel" aria-label="Nodos vinculados">
              <div className="gateway-linked-heading">
                <p className="gateway-panel-help">Vínculos actuales e historial de nodos asociados a este equipo.</p>
                <button type="button" className="gateway-link-another" onClick={() => setManualLinkOpen((open) => !open)} aria-expanded={manualLinkOpen}>
                  {manualLinkOpen ? "Cerrar vínculo" : "Vincular nodo"}
                </button>
              </div>
              {!assignments.length ? <div className="gateway-workspace-empty"><p>Aún no hay nodos vinculados a este gateway.</p></div> : <>
                <div className="gateway-assignment-list">
                  {assignmentsOnPage.map((item) => <article className={`gateway-assignment-row${Number(item.activo) ? " is-active" : " is-revoked"}`} key={item.asignacion_id}>
                    <div className="gateway-assignment-main">
                      <strong>{item.nombre || `Nodo ${item.nodo_id}`}</strong>
                      <span>{ubicaciones.find((location) => Number(location.id) === Number(nodes.find((node) => Number(node.id) === Number(item.nodo_id))?.ubicacion_id))?.nombre || "Ubicación pendiente"} · {nodes.find((node) => Number(node.id) === Number(item.nodo_id))?.zona || "Sin zona"}</span>
                      <details className="gateway-technical-details"><summary>Datos de identificación</summary><span>Registro web #{item.nodo_id} · ID de placa {item.firmware_node_id}</span><code>{item.mac_address || "Dirección MAC no disponible"}</code><span>Consulta cada {item.management_poll_interval_seconds || 600} segundos</span></details>
                    </div>
                    <div className="gateway-assignment-status"><span className="gateway-status-pill">{Number(item.activo) ? "Vínculo guardado" : "Vínculo revocado"}</span><span>Estado del nodo: {item.estado || "Sin dato"}</span><span className={item.manifest_sync_status === "CURRENT" ? "gateway-confirmed-status" : "gateway-pending-status"} role="status">{manifestStatusText(item.manifest_sync_status)}</span>
                      {Number(item.activo) && item.manifest_sync_status !== "CURRENT" && <button type="button" className="gateway-check-status" onClick={() => refreshGateway()} disabled={busy}>Comprobar estado</button>}
                    </div>
                    {Number(item.activo) && <button type="button" className="gateway-revoke" disabled={busy} onClick={() => setPendingConfirmation({
                      title: "Revocar vínculo",
                      message: `Se quitará el vínculo entre “${item.nombre || `Nodo ${item.nodo_id}`}” y este gateway.`,
                      detail: "El historial se conservará y el gateway dejará de enviar nuevos despachos a este nodo.",
                      confirmLabel: "Revocar vínculo",
                      onConfirm: () => revokeAssignment(item),
                    })}>Revocar vínculo</button>}
                    {Number(item.activo) && <GatewaySensorManager key={`${gatewayId}-${item.nodo_id}`} gatewayId={gatewayId} nodeId={item.nodo_id} onSaved={() => refreshGateway()} />}
                  </article>)}
                </div>
                <GatewayPagination page={assignmentPage} pageCount={assignmentPageCount} total={assignments.length} onChange={setAssignmentPage} label="Páginas de nodos vinculados" />
              </>}
              {manualLinkOpen && <form className="gateway-assignment-form gateway-manual-link-form" onSubmit={assignKnownNode}>
                <h4>Vincular nodo registrado</h4>
                <p>Elija el nodo y revise la identificación guardada en su ficha antes de confirmar.</p>
                  <label htmlFor="gateway-manual-node">Nodo registrado en el inventario</label>
                <select id="gateway-manual-node" value={manualSqlNodeId} onChange={(event) => setManualSqlNodeId(event.target.value)} required disabled={!availableNodes.length}>
                  <option value="">{availableNodes.length ? "Seleccione un nodo" : nodes.length ? "Todos los nodos ya tienen un vínculo vigente" : "No hay nodos registrados"}</option>
                  {availableNodes.map((node) => {
                    const locationName = ubicaciones.find((location) => Number(location.id) === Number(node.ubicacion_id))?.nombre;
                    return <option key={node.id} value={node.id}>{`${node.nombre} · ${locationName || "Sin ubicación"} · ${node.zona || "Sin zona"}`}</option>;
                  })}
                </select>
                {manualSqlNodeId && <div className="gateway-registered-identity" aria-live="polite">
                  <strong>Datos de la ficha del nodo</strong>
                  {identityLoading ? <span>Consultando datos…</span> : identityError ? <span role="alert">{identityError}</span> : registeredIdentity ? <>
                    <span>ID de placa: {registeredIdentity.firmware_node_id || "Pendiente de registrar"}</span>
                    <span>Dirección MAC: {registeredIdentity.mac_address || "Pendiente de registrar"}</span>
                  </> : null}
                </div>}
                <p className="gateway-assignment-location-help">Si falta la identificación, complete la ficha del nodo en la sección Nodos antes de continuar.</p>
                <label className="gateway-confirm-check"><input type="checkbox" required /> Confirmo que seleccioné y comprobé el nodo correcto.</label>
                <div className="gateway-manual-link-actions">
                  <button type="button" className="gateway-cancel-link" onClick={() => { setManualLinkOpen(false); setManualSqlNodeId(""); }}>Cancelar</button>
                  <button type="submit" disabled={busy || !manualSqlNodeId || identityLoading || identityError || !registeredIdentity?.firmware_node_id || !registeredIdentity?.mac_address}>Guardar vínculo</button>
                </div>
              </form>}
            </section>}

            {gatewayView === "location" && <section className="gateway-workspace-panel" aria-label="Ubicación y equipo">
              <details className="gateway-location-details" open>
                <summary>Ubicación física del gateway</summary>
                <form onSubmit={saveGatewayPhysicalLocation} className="gateway-inline-form gateway-physical-location-form">
                  <label htmlFor="gateway-physical-location">Lugar donde está instalado</label>
                  <select id="gateway-physical-location" value={gatewayLocationId} onChange={(event) => setGatewayLocationId(event.target.value)}>
                    <option value="">Sin ubicación física asignada</option>
                    {ubicaciones.map((location) => <option key={location.id} value={location.id}>{location.nombre}</option>)}
                  </select>
                  <details className="gateway-optional-reference">
                    <summary>Agregar referencia de montaje (opcional)</summary>
                    <input id="gateway-physical-reference" aria-label="Referencia de montaje" value={gatewayPhysicalReference} maxLength={255} onChange={(event) => setGatewayPhysicalReference(event.target.value)} placeholder="Ej. cuarto de control, pared norte" />
                  </details>
                  <button type="submit" disabled={busy}>Guardar ubicación</button>
                </form>
                <details className="gateway-technical-details"><summary>Información técnica</summary><span>Identificador del gateway: {gatewayId}</span></details>
              </details>
              <details className="gateway-delete-details">
                <summary>Eliminar gateway</summary>
                <p>Solo se puede borrar si no tiene vínculos ni actividad o historial guardado.</p>
                <button type="button" className="gateway-delete" onClick={() => setPendingConfirmation({
                  title: "Eliminar gateway",
                  message: `Se eliminará “${selectedGateway.nombre}”.`,
                  detail: "Solo es posible si el gateway no tiene vínculos, actividad ni historial guardado.",
                  confirmLabel: "Eliminar gateway",
                  onConfirm: deleteGateway,
                })} disabled={busy}>Eliminar gateway</button>
              </details>
            </section>}
            </>}
          </>}
        </div>
      </div>}

    </section>
  );
}

function GatewayPagination({ page, pageCount, total, onChange, label }) {
  const start = total ? (page - 1) * REGISTROS_POR_PAGINA + 1 : 0;
  const end = Math.min(page * REGISTROS_POR_PAGINA, total);
  return (
    <div className="gateway-pagination">
      {pageCount > 1 && <span aria-live="polite">Mostrando {start}–{end} de {total}</span>}
      {pageCount > 1 && <nav aria-label={label}>
        <button type="button" onClick={() => onChange((current) => Math.max(1, current - 1))} disabled={page <= 1}>Anterior</button>
        <span>Página {page} de {pageCount}</span>
        <button type="button" onClick={() => onChange((current) => Math.min(pageCount, current + 1))} disabled={page >= pageCount}>Siguiente</button>
      </nav>}
    </div>
  );
}

function GatewaySensorManager({ gatewayId, nodeId, onSaved }) {
  const [sensors, setSensors] = useState([]);
  const [mappings, setMappings] = useState([]);
  const [sensorId, setSensorId] = useState("");
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [firmwareSensorId, setFirmwareSensorId] = useState("");
  const [channel, setChannel] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const base = `${gatewayApi}/gateways/${gatewayId}/nodes/${nodeId}/sensors`;
  const existingMapping = mappings.find((mapping) => String(mapping.sensor_id) === String(sensorId));

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [componentRows, mappingResponse] = await Promise.all([
        fetchJson(`${API_URL}/api/dispositivos/nodos/${nodeId}/componentes`),
        gatewayJson(base),
      ]);
      if (!Array.isArray(componentRows) || !Array.isArray(mappingResponse?.sensores)) {
        throw new Error("El servidor devolvió datos incompletos de sensores. Vuelva a intentarlo.");
      }
      setSensors(componentRows.filter((item) => item.categoria === "SENSOR" && item.estado !== "RETIRADO"));
      setMappings(mappingResponse.sensores);
      setError("");
    } catch (err) {
      setError(err.message || "No fue posible cargar los mapeos de sensores.");
    } finally { setLoading(false); }
  }, [base, nodeId]);

  useEffect(() => { refresh(); }, [refresh]);

  async function assignSensor(event) {
    event.preventDefault();
    if (!sensorId || !firmwareSensorId.trim() || !channel.trim()) return;
    setSaving(true); setError(""); setNotice("");
    try {
      await gatewayJson(base, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sensor_id: Number(sensorId), sensor_firmware_id: firmwareSensorId.trim(), canal: channel.trim() }),
      });
      setNotice("Mapeo guardado; queda sujeto a la sincronización del manifiesto del gateway.");
      setSensorId(""); setConfirmReplace(false); setFirmwareSensorId(""); setChannel("");
      await refresh();
      onSaved?.();
    } catch (err) { setError(err.message || "No fue posible guardar el mapeo."); }
    finally { setSaving(false); }
  }

  return <div className="gateway-sensor-manager">
    <div className="gateway-sensor-heading"><strong>Sensores del nodo</strong><span>{loading ? "Consultando…" : error ? "No disponible" : `${mappings.length} mapeados`}</span></div>
    {loading ? <p className="gateway-help">Consultando sensores…</p> : error ? <div className="gateway-sensor-unavailable" role="status">
      <span>No se pudieron cargar los sensores de este nodo.</span>
      <button type="button" onClick={refresh} disabled={loading || saving}>Reintentar</button>
    </div> : <>
      {notice && <p className="gateway-feedback gateway-feedback-success" role="status">{notice}</p>}
      {mappings.length > 0 ? <ul className="gateway-sensor-list">{mappings.map((mapping) => <li key={mapping.asignacion_sensor_id}><strong>{mapping.nombre}</strong><span>{mapping.tipo_sensor} · Sensor SQL #{mapping.sensor_id}</span><code>ID firmware {mapping.sensor_firmware_id} · Canal {mapping.canal}</code></li>)}</ul> : <p className="gateway-help">No hay sensores mapeados actualmente.</p>}
      {sensors.length ? <form className="gateway-sensor-form" onSubmit={assignSensor}>
        <div className="gateway-sensor-field"><label htmlFor={`gateway-sensor-${gatewayId}-${nodeId}`}>Sensor instalado</label><select id={`gateway-sensor-${gatewayId}-${nodeId}`} value={sensorId} onChange={(event) => { setSensorId(event.target.value); setConfirmReplace(false); }} required><option value="">Seleccione un sensor</option>{sensors.map((sensor) => <option key={sensor.id} value={sensor.id}>#{sensor.id} · {sensor.nombre || sensor.tipo}</option>)}</select></div>
        <div className="gateway-sensor-field"><label htmlFor={`gateway-sensor-fw-${gatewayId}-${nodeId}`}>ID del sensor en firmware</label><input id={`gateway-sensor-fw-${gatewayId}-${nodeId}`} value={firmwareSensorId} onChange={(event) => setFirmwareSensorId(event.target.value)} maxLength={100} pattern="[A-Za-z0-9._:-]+" required /></div>
        <div className="gateway-sensor-field"><label htmlFor={`gateway-sensor-channel-${gatewayId}-${nodeId}`}>Canal reportado</label><input id={`gateway-sensor-channel-${gatewayId}-${nodeId}`} value={channel} onChange={(event) => setChannel(event.target.value)} maxLength={100} pattern="[A-Za-z0-9._:-]+" required /></div>
        {existingMapping && <label className="gateway-confirm-check"><input type="checkbox" checked={confirmReplace} onChange={(event) => setConfirmReplace(event.target.checked)} required /> Confirmo que deseo sustituir el mapeo actual.</label>}
        <button type="submit" disabled={saving || Boolean(existingMapping && !confirmReplace)}>{saving ? "Guardando…" : "Guardar mapeo"}</button>
      </form> : <p className="gateway-help">Este nodo no tiene sensores activos para mapear.</p>}
    </>}
  </div>;
}
