import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Modal from "react-bootstrap/Modal";
import { API_URL, fetchJson } from "../../utils/api";
import { parsearFechaHora } from "../../utils/fechaHora";
import { fetchAuth } from "../../utils/fetchAuth";
import ConfigSyncStatus from "../ui/ConfigSyncStatus";
import { INTERVALO_SYNC_PENDIENTE_MS } from "../../utils/configSync";
import { useLocation } from "../../context/LocationContext";
import FeedbackState from "../ui/FeedbackState";
import PaginationControls from "../ui/PaginationControls";
import "../../styles/gateway-admin.css";

const gatewayApi = `${API_URL}/api/gateway/v1`;
const REGISTROS_POR_PAGINA = 5;

function normalizeMac(value) { return String(value || "").replace(/[:-]/g, "").toUpperCase(); }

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

function formatDate(value) {
  if (!value) return "Sin registro";
  const date = parsearFechaHora(value);
  return date ? date.toLocaleString("es-MX", { timeZone: "America/Tijuana", hour12: false }) : String(value);
}

function capabilitiesText(value) {
  let capabilities = value;
  if (typeof capabilities === "string") {
    try { capabilities = JSON.parse(capabilities); } catch { return capabilities; }
  }
  if (!Array.isArray(capabilities)) return "No reportadas";
  const readableCapabilities = capabilities.map((capability) => {
    if (typeof capability === "string") return capability;
    if (!capability || typeof capability !== "object") return "";
    const slotCode = typeof capability.slot_code === "string" ? capability.slot_code.trim() : "";
    const measurementCodes = Array.isArray(capability.measurement_codes)
      ? capability.measurement_codes.filter((code) => typeof code === "string" && code.trim()).map((code) => code.trim())
      : [];
    if (!slotCode && !measurementCodes.length) return "";
    return `${slotCode || "Slot"}${measurementCodes.length ? `: ${measurementCodes.join(", ")}` : ""}`;
  }).filter(Boolean);
  return readableCapabilities.length ? readableCapabilities.join(" · ") : "No reportadas";
}

function manifestStatusText(value) {
  return ({
    CURRENT: "El nodo reporta las revisiones actuales",
    OUT_OF_DATE: "El nodo reporta revisiones anteriores",
    UNKNOWN: "El nodo aún no reporta sus revisiones",
    REVOKED: "Vínculo revocado",
  })[value] || "El nodo aún no reporta sus revisiones";
}

function gatewayManifestStatusText(value) {
  return ({
    CURRENT: "Gateway recibió la configuración vigente",
    OUT_OF_DATE: "Gateway tiene una configuración anterior",
    UNKNOWN: "Sin confirmación del gateway",
    REVOKED: "Vínculo revocado",
  })[value] || "Sin confirmación del gateway";
}

export default function GatewayAdmin() {
  const { ubicaciones } = useLocation();
  const [gateways, setGateways] = useState([]);
  const [nodes, setNodes] = useState([]);
  const [gatewayId, setGatewayId] = useState("");
  const [gatewayPage, setGatewayPage] = useState(1);
  const [assignmentPage, setAssignmentPage] = useState(1);
  const [candidatePage, setCandidatePage] = useState(1);
  const [gatewayView, setGatewayView] = useState("nodes");
  const [assignments, setAssignments] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [selectedCandidateKey, setSelectedCandidateKey] = useState("");
  const [sqlNodeId, setSqlNodeId] = useState("");
  const [gatewayName, setGatewayName] = useState("");
  const [newGatewayMacAddress, setNewGatewayMacAddress] = useState("");
  const [registerOpen, setRegisterOpen] = useState(false);
  const [newGatewayLocationId, setNewGatewayLocationId] = useState("");
  const [newGatewayPhysicalReference, setNewGatewayPhysicalReference] = useState("");
  const [gatewayLocationId, setGatewayLocationId] = useState("");
  const [gatewayPhysicalReference, setGatewayPhysicalReference] = useState("");
  const [gatewayMacAddress, setGatewayMacAddress] = useState("");
  const [manualSqlNodeId, setManualSqlNodeId] = useState("");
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
  const gatewayPageCount = Math.max(1, Math.ceil(activeGateways.length / REGISTROS_POR_PAGINA));
  const assignmentPageCount = Math.max(1, Math.ceil(assignments.length / REGISTROS_POR_PAGINA));
  const candidatePageCount = Math.max(1, Math.ceil(candidates.length / REGISTROS_POR_PAGINA));
  const gatewaysOnPage = activeGateways.slice((gatewayPage - 1) * REGISTROS_POR_PAGINA, gatewayPage * REGISTROS_POR_PAGINA);
  const assignmentsOnPage = assignments.slice((assignmentPage - 1) * REGISTROS_POR_PAGINA, assignmentPage * REGISTROS_POR_PAGINA);
  const candidatesOnPage = candidates.slice((candidatePage - 1) * REGISTROS_POR_PAGINA, candidatePage * REGISTROS_POR_PAGINA);
  const nodesWithLocation = useMemo(() => nodes.filter((node) => node.ubicacion_id), [nodes]);
  const selectedCandidate = candidates.find((item) => `${item.firmware_node_id}:${item.mac_address}` === selectedCandidateKey);
  const selectedGateway = activeGateways.find((item) => String(item.gateway_id) === String(gatewayId));
  const identityNodeId = selectedCandidate ? sqlNodeId : manualSqlNodeId;
  const candidateIdentityMatches = Boolean(selectedCandidate && registeredIdentity &&
    Number(registeredIdentity.firmware_node_id) === Number(selectedCandidate.firmware_node_id) &&
    normalizeMac(registeredIdentity.mac_address) === normalizeMac(selectedCandidate.mac_address));

  useEffect(() => {
    setGatewayPage((page) => Math.min(page, gatewayPageCount));
    setAssignmentPage((page) => Math.min(page, assignmentPageCount));
    setCandidatePage((page) => Math.min(page, candidatePageCount));
  }, [gatewayPageCount, assignmentPageCount, candidatePageCount]);

  function selectGateway(id) {
    setGatewayId(String(id));
    setGatewayView("nodes");
    setGatewayDetailsUnavailable(false);
    setAssignments([]);
    setCandidates([]);
    setAssignmentPage(1);
    setCandidatePage(1);
    setSelectedCandidateKey("");
    setSqlNodeId("");
    setManualSqlNodeId("");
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
    setGatewayMacAddress(selectedGateway.mac_address || "");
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
      setCandidates([]);
      setSelectedCandidateKey("");
      return "";
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshGateway = useCallback(async (id = gatewayId, { silent = false } = {}) => {
    if (!id) {
      setAssignments([]);
      setCandidates([]);
      setGatewayDetailsUnavailable(false);
      return;
    }
    try {
      const [assignmentResponse, candidateResponse] = await Promise.all([
        gatewayJson(`${gatewayApi}/gateways/${id}/nodes`),
        gatewayJson(`${gatewayApi}/gateways/${id}/candidates`),
      ]);
      if (!Array.isArray(assignmentResponse.assignments) || !Array.isArray(candidateResponse.candidates)) {
        throw new Error("El servidor devolvió datos incompletos del gateway. Actualice e inténtelo de nuevo.");
      }
      setAssignments(assignmentResponse.assignments);
      setCandidates(candidateResponse.candidates);
      setGatewayDetailsUnavailable(false);
      if (!silent) setSelectedCandidateKey("");
      setError("");
    } catch (err) {
      // Una consulta automática fallida no borra lo que el usuario ya ve.
      if (silent) return;
      setError(err.message || "No fue posible consultar asignaciones y observaciones.");
      setAssignments([]);
      setCandidates([]);
      setSelectedCandidateKey("");
      setGatewayDetailsUnavailable(true);
    }
  }, [gatewayId]);

  async function refreshAll() {
    const selected = await refreshInventory();
    if (selected) await refreshGateway(selected);
  }

  useEffect(() => { refreshInventory(); }, [refreshInventory]);
  useEffect(() => { refreshGateway(gatewayId); }, [gatewayId, refreshGateway]);
  // Mientras algún nodo tenga configuración sin confirmar, se vuelve a consultar sin recargar la página.
  const hasPendingConfig = assignments.some((item) => item.config_sync && item.config_sync.resumen !== "AL_DIA");
  useEffect(() => {
    if (!gatewayId || !hasPendingConfig) return undefined;
    const timer = setInterval(() => { refreshGateway(gatewayId, { silent: true }); }, INTERVALO_SYNC_PENDIENTE_MS);
    return () => clearInterval(timer);
  }, [gatewayId, hasPendingConfig, refreshGateway]);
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
          mac_address: newGatewayMacAddress.trim() || null,
          ubicacion_id: newGatewayLocationId ? Number(newGatewayLocationId) : null,
          referencia_fisica: newGatewayPhysicalReference.trim() || null,
        }),
      });
      setOneTimeKey(created);
      setCredentialCopyStatus("");
      setRegisterOpen(false);
      setGatewayName("");
      setNewGatewayMacAddress("");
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
          mac_address: gatewayMacAddress.trim().toUpperCase(),
          ubicacion_id: gatewayLocationId ? Number(gatewayLocationId) : null,
          referencia_fisica: gatewayPhysicalReference.trim() || null,
        }),
      });
      setNotice("Datos del gateway actualizados. No cambia las zonas de sus nodos ni sus asignaciones de radio.");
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
      setCandidates([]);
      if (String(oneTimeKey?.gateway_id) === deletedId) setOneTimeKey(null);
      setNotice("Gateway eliminado.");
      await refreshInventory("__select_first__");
    } catch (err) {
      setError(err.message || "No fue posible eliminar el gateway.");
    } finally {
      setBusy(false);
    }
  }

  async function assignCandidate(event) {
    event.preventDefault();
    if (!selectedCandidate || !sqlNodeId || !candidateIdentityMatches) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await gatewayJson(`${gatewayApi}/gateways/${gatewayId}/nodes`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nodo_id: Number(sqlNodeId),
          firmware_node_id: Number(selectedCandidate.firmware_node_id),
          mac_address: selectedCandidate.mac_address,
        }),
      });
      setNotice("Asignación guardada. La observación identificó un candidato; la selección SQL y el vínculo se confirmaron manualmente.");
      setSelectedCandidateKey("");
      setSqlNodeId("");
      await refreshGateway();
      await refreshInventory(gatewayId);
      setGatewayView("nodes");
    } catch (err) {
      setError(err.message || "No fue posible asignar el nodo.");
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
      setNotice("Nodo vinculado manualmente. El ID SQL, el ID provisionado de firmware y la MAC STA quedaron asociados en el inventario.");
      setManualSqlNodeId("");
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
      <Modal
        show={registerOpen}
        onHide={() => !busy && setRegisterOpen(false)}
        centered
        dialogClassName="gateway-register-dialog"
        aria-labelledby="gateway-register-title"
      >
        <Modal.Header closeButton={!busy}>
          <Modal.Title id="gateway-register-title">Registrar gateway</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p className="gateway-register-intro">Registre el equipo una sola vez. La clave se mostrará al terminar y solo podrá copiarse en ese momento.</p>
          <form id="gateway-register-form" onSubmit={createGateway} className="gateway-inline-form gateway-register-form">
            <label className="gateway-register-field">
              <span>Nombre descriptivo</span>
              <input id="gateway-new-name" value={gatewayName} maxLength={120} onChange={(event) => setGatewayName(event.target.value)} placeholder="Ej. Gateway principal" required autoFocus />
            </label>
            <label className="gateway-register-field">
              <span>Dirección MAC del gateway <small>(opcional)</small></span>
              <input id="gateway-new-mac" value={newGatewayMacAddress} maxLength={17} onChange={(event) => setNewGatewayMacAddress(event.target.value.toUpperCase())} placeholder="24:6F:28:AB:CD:EF" autoCapitalize="characters" autoComplete="off" />
            </label>
            <label className="gateway-register-field">
              <span>Ubicación física <small>(opcional)</small></span>
              <select id="gateway-new-location" value={newGatewayLocationId} onChange={(event) => setNewGatewayLocationId(event.target.value)}>
                <option value="">Sin ubicación física asignada</option>
                {ubicaciones.map((location) => <option key={location.id} value={location.id}>{location.nombre}</option>)}
              </select>
            </label>
            <label className="gateway-register-field gateway-register-field--reference">
              <span>Referencia de montaje <small>(opcional)</small></span>
              <input id="gateway-new-reference" value={newGatewayPhysicalReference} maxLength={255} onChange={(event) => setNewGatewayPhysicalReference(event.target.value)} placeholder="Ej. pared norte, cerca de la entrada" />
            </label>
          </form>
          <p className="gateway-help">La MAC puede registrarse aquí o aprenderse en un heartbeat autenticado; el firmware debe reportarla. La clave aparecerá una sola vez. Téngala lista para entregarla de forma segura a quien instalará el equipo.</p>
        </Modal.Body>
        <Modal.Footer>
          <button type="button" className="gateway-register-cancel" onClick={() => setRegisterOpen(false)} disabled={busy}>Cancelar</button>
          <button type="submit" form="gateway-register-form" disabled={busy || !gatewayName.trim()}>{busy ? "Registrando…" : "Registrar gateway"}</button>
        </Modal.Footer>
      </Modal>
      <header className="gateway-admin-heading">
        <div>
          <h2 id="gateway-admin-title">Gateways</h2>
          <p>Registre los equipos y revise qué nodos se comunican con cada uno.</p>
        </div>
        {!inventoryUnavailable && <div className="gateway-admin-actions">
          <button type="button" className="gateway-register-trigger" onClick={() => { setError(""); setRegisterOpen(true); }} disabled={busy}>Registrar gateway</button>
          <button type="button" className="gateway-refresh" onClick={refreshAll} disabled={loading || busy}>Actualizar</button>
        </div>}
      </header>

      <details className="gateway-explanation">
        <summary>¿Cómo funciona el proceso?</summary>
        <p>Primero registre el gateway y guarde su clave para quien instala el equipo. Después, seleccione el gateway aquí y confirme qué nodo se comunica con él. La ubicación del gateway indica dónde está instalado; cada nodo conserva su propia ubicación en el plano.</p>
      </details>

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

      {!inventoryUnavailable && <div className="gateway-management-layout">
        <aside className="gateway-directory" aria-labelledby="gateway-directory-title">
          <div className="gateway-directory-heading">
            <h3 id="gateway-directory-title">Gateways activos</h3>
            <span>{activeGateways.length}</span>
          </div>
          {loading && !activeGateways.length ? <FeedbackState compact variant="loading" title="Cargando gateways" className="gateway-admin-feedback" /> : error && !activeGateways.length ? <FeedbackState compact variant="error" title="No se pudo cargar la lista" message="Use “Actualizar” para volver a intentarlo." className="gateway-admin-feedback" /> : activeGateways.length ? <>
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
                  <span>{item.ubicacion_nombre || "Sin ubicación física"}</span>
                </button>
              ))}
            </div>
            <GatewayPagination page={gatewayPage} pageCount={gatewayPageCount} total={activeGateways.length} onChange={setGatewayPage} label="Páginas de gateways" />
          </> : <FeedbackState compact variant="empty" title="No hay gateways activos disponibles." className="gateway-admin-feedback" />}
        </aside>

        <div className="gateway-workspace">
          {!selectedGateway ? <div className="gateway-workspace-empty"><p>{loading ? "Cargando la información…" : "Seleccione un gateway para revisar sus nodos y su ubicación."}</p></div> : <>
            <header className="gateway-selected-heading">
              <div>
                <h3>{selectedGateway.nombre}</h3>
                <div className="gateway-selected-context">
                  <span><small>Ubicación física</small><strong>{selectedGateway.ubicacion_nombre || "Sin ubicación asignada"}</strong></span>
                  <span><small>MAC del gateway</small><strong>{selectedGateway.mac_address || "Pendiente de registrar"}</strong></span>
                  {selectedGateway.referencia_fisica && <span><small>Referencia de montaje</small><strong>{selectedGateway.referencia_fisica}</strong></span>}
                </div>
              </div>
              <span className="gateway-status-pill">Activo</span>
            </header>

            {gatewayDetailsUnavailable ? <div className="gateway-offline-state" role="alert">
              <strong>No se pudo actualizar este gateway</strong>
              <p>{error}</p>
              <button type="button" onClick={() => refreshGateway()} disabled={busy}>Reintentar</button>
            </div> : <>
            <div className="gateway-workspace-tabs" role="group" aria-label="Información del gateway">
              <button type="button" aria-pressed={gatewayView === "nodes"} onClick={() => setGatewayView("nodes")}>Nodos vinculados <span>{assignments.length}</span></button>
              <button type="button" aria-pressed={gatewayView === "detected"} onClick={() => setGatewayView("detected")}>Detectados <span>{candidates.length}</span></button>
              <button type="button" aria-pressed={gatewayView === "location"} onClick={() => setGatewayView("location")}>Ubicación y equipo</button>
            </div>

            {gatewayView === "nodes" && <section className="gateway-workspace-panel" aria-label="Nodos vinculados">
              <p className="gateway-panel-help">Vínculos actuales e historial de nodos asociados a este equipo.</p>
              {!assignments.length ? <div className="gateway-workspace-empty"><p>Aún no hay nodos vinculados a este gateway.</p><button type="button" onClick={() => setGatewayView("detected")}>Vincular un nodo</button></div> : <>
                <div className="gateway-assignment-list">
                  {assignmentsOnPage.map((item) => <article className={`gateway-assignment-row${Number(item.activo) ? " is-active" : " is-revoked"}`} key={item.asignacion_id}>
                    <div className="gateway-assignment-main">
                      <strong>{item.nombre || `Nodo ${item.nodo_id}`}</strong>
                      <span>{ubicaciones.find((location) => Number(location.id) === Number(nodes.find((node) => Number(node.id) === Number(item.nodo_id))?.ubicacion_id))?.nombre || "Ubicación pendiente"} · {nodes.find((node) => Number(node.id) === Number(item.nodo_id))?.zona || "Sin zona"}</span>
                      <details className="gateway-technical-details"><summary>Datos de identificación</summary>
                        <dl className="gateway-technical-grid">
                          <div><dt>Registro web</dt><dd>#{item.nodo_id}</dd></div>
                          <div><dt>ID de placa</dt><dd>{item.firmware_node_id || "No reportado"}</dd></div>
                          <div className="gateway-technical-grid-wide"><dt>MAC de radio</dt><dd><code>{item.mac_address || "Dirección MAC no disponible"}</code></dd></div>
                          <div><dt>Último intervalo</dt><dd>{item.intervalo_lectura_segundos || "Sin dato"} s</dd></div>
                          <div><dt>Consulta de gestión</dt><dd>{item.management_poll_interval_seconds || 600} s</dd></div>
                        </dl>
                      </details>
                    </div>
                    <div className="gateway-assignment-status"><span className="gateway-status-pill">{Number(item.activo) ? "Vínculo guardado" : "Vínculo revocado"}</span><span>Estado del nodo: {item.estado || "Sin dato"}</span>{!item.config_sync && <span>{gatewayManifestStatusText(item.gateway_sync_status)}</span>}{!item.config_sync && <span>{manifestStatusText(item.manifest_sync_status)}</span>}{!item.config_sync && item.gateway_recibio_at && <span>Gateway confirmó: {formatDate(item.gateway_recibio_at)}</span>}</div>
                    {item.config_sync && <ConfigSyncStatus sync={item.config_sync} titulo="Configuración en este gateway" />}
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
                <button type="button" className="gateway-link-another" onClick={() => setGatewayView("detected")}>Vincular otro nodo</button>
              </>}
            </section>}

            {gatewayView === "detected" && <section className="gateway-workspace-panel" aria-label="Nodos detectados">
              <p className="gateway-panel-help">El gateway informa de estos equipos; revise su identidad antes de confirmar un vínculo.</p>
              {!candidates.length ? <p className="gateway-empty">Aún no se detectan nodos. Compruebe que el gateway y el nodo estén encendidos y actualice la información.</p> : <>
                <div className="gateway-candidate-list">
                  {candidatesOnPage.map((candidate) => {
                    const key = `${candidate.firmware_node_id}:${candidate.mac_address}`;
                    const selected = key === selectedCandidateKey;
                    return <article className={`gateway-candidate${selected ? " selected" : ""}`} key={key}>
                      <div className="gateway-candidate-details"><span className="gateway-observed-label">Detectado por el gateway</span><strong>ID de placa {candidate.firmware_node_id}</strong><code>{candidate.mac_address}</code><details className="gateway-technical-details"><summary>Más datos del equipo</summary><span>Firmware: {candidate.firmware_version || "No reportado"} · Protocolo: {candidate.wire_version || "No reportado"}</span><span>Componentes reportados: {capabilitiesText(candidate.capabilities)}</span><span>Última detección: {formatDate(candidate.last_seen_at)}</span></details></div>
                      <button type="button" className="gateway-select-candidate" onClick={() => { setSelectedCandidateKey(selected ? "" : key); setSqlNodeId(""); }}>{selected ? "Cancelar selección" : "Seleccionar para vincular"}</button>
                    </article>;
                  })}
                </div>
                <GatewayPagination page={candidatePage} pageCount={candidatePageCount} total={candidates.length} onChange={setCandidatePage} label="Páginas de nodos detectados" />
              </>}

              {selectedCandidate && <form className="gateway-assignment-form" onSubmit={assignCandidate}>
                <h4>Confirmar vínculo</h4>
                <p>Equipo detectado: ID de placa {selectedCandidate.firmware_node_id} · {selectedCandidate.mac_address}</p>
                <label htmlFor="gateway-sql-node">Seleccione el nodo registrado</label>
                <select id="gateway-sql-node" value={sqlNodeId} onChange={(event) => setSqlNodeId(event.target.value)} required disabled={!nodesWithLocation.length}>
                  <option value="">{nodesWithLocation.length ? "Seleccione un nodo" : "No hay nodos con ubicación asignada"}</option>
                  {nodesWithLocation.map((node) => {
                    const locationName = ubicaciones.find((location) => Number(location.id) === Number(node.ubicacion_id))?.nombre;
                    return <option key={node.id} value={node.id}>{`${node.nombre} · ${locationName || "Ubicación"} · ${node.zona || "Sin zona"}`}</option>;
                  })}
                </select>
                <p className="gateway-assignment-location-help">Solo se pueden vincular nodos con ubicación asignada. Complete su ubicación y zona en la sección Nodos antes de continuar.</p>
                {sqlNodeId && <div className="gateway-registered-identity" aria-live="polite">
                  <strong>Datos guardados en la ficha del nodo</strong>
                  {identityLoading ? <span>Consultando identificación…</span> : identityError ? <span role="alert">{identityError}</span> : registeredIdentity ? <>
                    <span>ID de placa: {registeredIdentity.firmware_node_id || "Pendiente de registrar"}</span>
                    <span>MAC de radio: {registeredIdentity.mac_address || "Pendiente de registrar"}</span>
                    {registeredIdentity.firmware_node_id && registeredIdentity.mac_address && !candidateIdentityMatches && <span>Compare estos datos con la placa observada antes de confirmar el vínculo.</span>}
                  </> : null}
                </div>}
                <label className="gateway-confirm-check"><input type="checkbox" required /> Confirmo que seleccioné el nodo correcto para este equipo observado.</label>
                <button type="submit" disabled={busy || !sqlNodeId || !candidateIdentityMatches || identityLoading}>Confirmar asignación</button>
                {sqlNodeId && registeredIdentity && !identityLoading && !candidateIdentityMatches && <p className="gateway-identity-warning" role="status">El ID de placa y la MAC guardados no coinciden con lo que detectó este gateway. Corrija la ficha del nodo o elija el nodo correcto.</p>}
              </form>}

              <details className="gateway-manual-assignment-card">
                <summary>Vincular con los datos de la placa</summary>
                <p className="gateway-panel-help">Use esta opción si el nodo no aparece entre los detectados.</p>
                <form className="gateway-assignment-form" onSubmit={assignKnownNode}>
                  <label htmlFor="gateway-manual-node">Nodo registrado en el inventario</label>
                  <select id="gateway-manual-node" value={manualSqlNodeId} onChange={(event) => setManualSqlNodeId(event.target.value)} required disabled={!nodesWithLocation.length}>
                    <option value="">{nodesWithLocation.length ? "Seleccione un nodo" : "Primero asigne ubicación al nodo"}</option>
                    {nodesWithLocation.map((node) => {
                      const locationName = ubicaciones.find((location) => Number(location.id) === Number(node.ubicacion_id))?.nombre;
                      return <option key={node.id} value={node.id}>{`${node.nombre} · ${locationName || "Ubicación"} · ${node.zona || "Sin zona"}`}</option>;
                    })}
                  </select>
                  {manualSqlNodeId && <div className="gateway-registered-identity" aria-live="polite">
                    <strong>Identificación guardada en la ficha</strong>
                    {identityLoading ? <span>Consultando datos…</span> : identityError ? <span role="alert">{identityError}</span> : registeredIdentity ? <>
                      <span>ID de placa: {registeredIdentity.firmware_node_id || "Pendiente de registrar"}</span>
                      <span>MAC de radio: {registeredIdentity.mac_address || "Pendiente de registrar"}</span>
                    </> : null}
                  </div>}
                  <p className="gateway-assignment-location-help">Si falta algún dato, cierre esta pantalla y complete la identificación en la ficha del nodo.</p>
                  <label className="gateway-confirm-check"><input type="checkbox" required /> Confirmo que comprobé los datos de la placa.</label>
                  <button type="submit" disabled={busy || !manualSqlNodeId || identityLoading || identityError || !registeredIdentity?.firmware_node_id || !registeredIdentity?.mac_address}>Vincular nodo</button>
                </form>
              </details>
            </section>}

            {gatewayView === "location" && <section className="gateway-workspace-panel" aria-label="Ubicación y equipo">
              <details className="gateway-location-details" open>
                <summary>Ubicación física del gateway</summary>
                <form onSubmit={saveGatewayPhysicalLocation} className="gateway-inline-form gateway-physical-location-form">
                  <label className="gateway-location-field" htmlFor="gateway-physical-location"><span>Lugar de instalación</span>
                  <select id="gateway-physical-location" value={gatewayLocationId} onChange={(event) => setGatewayLocationId(event.target.value)}>
                    <option value="">Sin ubicación física asignada</option>
                    {ubicaciones.map((location) => <option key={location.id} value={location.id}>{location.nombre}</option>)}
                  </select>
                  </label>
                  <label className="gateway-location-field" htmlFor="gateway-physical-reference"><span>Referencia de montaje <small>(opcional)</small></span>
                    <input id="gateway-physical-reference" value={gatewayPhysicalReference} maxLength={255} onChange={(event) => setGatewayPhysicalReference(event.target.value)} placeholder="Ej. cuarto de control, pared norte" />
                  </label>
                  <label className="gateway-location-field" htmlFor="gateway-physical-mac"><span>Dirección MAC del gateway <small>(opcional)</small></span>
                    <input id="gateway-physical-mac" value={gatewayMacAddress} maxLength={17} onChange={(event) => setGatewayMacAddress(event.target.value.toUpperCase())} placeholder="24:6F:28:AB:CD:EF" autoCapitalize="characters" autoComplete="off" />
                  </label>
                  <button type="submit" disabled={busy}>Guardar datos</button>
                </form>
                <p className="gateway-help">La MAC puede capturarse aquí o reportarse en el heartbeat autenticado, si el firmware lo implementa. Debe coincidir con la interfaz Wi‑Fi STA del C5.</p>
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
      <span aria-live="polite">{total ? `Mostrando ${start}–${end} de ${total}` : "Sin registros"}</span>
      {pageCount > 1 && <PaginationControls
        ariaLabel={label}
        page={page}
        pageCount={pageCount}
        onChange={onChange}
        previousLabel="Anterior"
        nextLabel="Siguiente"
        previousText="Anterior"
        nextText="Siguiente"
        pageText={`Página ${page} de ${pageCount}`}
      />}
    </div>
  );
}

function GatewaySensorManager({ gatewayId, nodeId, onSaved }) {
  const [sensors, setSensors] = useState([]);
  const [mappings, setMappings] = useState([]);
  const [sensorId, setSensorId] = useState("");
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [firmwareSensorId, setFirmwareSensorId] = useState("");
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
    if (!sensorId || !firmwareSensorId.trim()) return;
    setSaving(true); setError(""); setNotice("");
    try {
      await gatewayJson(base, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sensor_id: Number(sensorId), sensor_firmware_id: firmwareSensorId.trim() }),
      });
      setNotice("Mapeo guardado; queda sujeto a la sincronización del manifiesto del gateway.");
      setSensorId(""); setConfirmReplace(false); setFirmwareSensorId("");
      await refresh();
      onSaved?.();
    } catch (err) { setError(err.message || "No fue posible guardar el mapeo."); }
    finally { setSaving(false); }
  }

  return <div className="gateway-sensor-manager">
    <div className="gateway-sensor-heading"><strong>Sensores del nodo</strong><span>{loading ? "Consultando…" : error ? "No disponible" : `${mappings.length} mapeados`}</span></div>
    <p className="gateway-help">Vincule el ID lógico que reporta el firmware con el sensor registrado. Los pines y canales físicos se configuran únicamente en el firmware del nodo.</p>
    {loading ? <p className="gateway-help">Consultando sensores…</p> : error ? <div className="gateway-sensor-unavailable" role="status">
      <span>No se pudieron cargar los sensores de este nodo.</span>
      <button type="button" onClick={refresh} disabled={loading || saving}>Reintentar</button>
    </div> : <>
      {notice && <p className="gateway-feedback gateway-feedback-success" role="status">{notice}</p>}
      {mappings.length > 0 ? <ul className="gateway-sensor-list">{mappings.map((mapping) => <li key={mapping.asignacion_sensor_id}><strong>{mapping.nombre}</strong><span>{mapping.tipo_sensor} · Sensor SQL #{mapping.sensor_id}</span><div className="gateway-sensor-firmware"><span className="gateway-sensor-firmware-label">ID lógico del firmware</span><code>{mapping.sensor_firmware_id}</code></div></li>)}</ul> : <p className="gateway-help">No hay sensores mapeados actualmente.</p>}
      {sensors.length ? <form className="gateway-sensor-form" onSubmit={assignSensor}>
        <div className="gateway-sensor-field"><label htmlFor={`gateway-sensor-${gatewayId}-${nodeId}`}>Sensor instalado</label><select id={`gateway-sensor-${gatewayId}-${nodeId}`} value={sensorId} onChange={(event) => { setSensorId(event.target.value); setConfirmReplace(false); }} required><option value="">Seleccione un sensor</option>{sensors.map((sensor) => <option key={sensor.id} value={sensor.id}>#{sensor.id} · {sensor.nombre || sensor.tipo}</option>)}</select></div>
        <div className="gateway-sensor-field"><label htmlFor={`gateway-sensor-fw-${gatewayId}-${nodeId}`}>ID lógico del sensor en el firmware</label><input id={`gateway-sensor-fw-${gatewayId}-${nodeId}`} value={firmwareSensorId} onChange={(event) => setFirmwareSensorId(event.target.value)} maxLength={100} pattern="[A-Za-z0-9._:-]+" placeholder="Ej.: dht22-1 o sen0193-1" required /></div>
        {existingMapping && <label className="gateway-confirm-check"><input type="checkbox" checked={confirmReplace} onChange={(event) => setConfirmReplace(event.target.checked)} required /> Confirmo que deseo sustituir el mapeo actual.</label>}
        <button type="submit" disabled={saving || Boolean(existingMapping && !confirmReplace)}>{saving ? "Guardando…" : "Guardar mapeo"}</button>
      </form> : <p className="gateway-help">Este nodo no tiene sensores activos para mapear.</p>}
    </>}
  </div>;
}
