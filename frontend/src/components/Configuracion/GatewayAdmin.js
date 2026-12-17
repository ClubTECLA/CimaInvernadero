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
    const failure = new Error(message);
    failure.codigo = body?.codigo || null;
    failure.detalle = body || null;
    throw failure;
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

function gatewayManifestStatusText(value) {
  return ({
    CURRENT: "Gateway recibió la configuración vigente",
    OUT_OF_DATE: "Gateway tiene una configuración anterior",
    UNKNOWN: "Sin confirmación del gateway",
    REVOKED: "Vínculo revocado",
  })[value] || "Sin confirmación del gateway";
}

function candidateTag(candidate) {
  const porId = candidate.nodo_mismo_id;
  const porMac = candidate.nodo_misma_mac;
  if (candidate.estado_identidad === "COINCIDE_CON_FICHA" && porId) return { tone: "match", text: `Coincide con la ficha de ${porId.nombre}` };
  if (porMac && candidate.estado_identidad === "CONFLICTO") return { tone: "conflict", text: `Esta MAC está registrada en ${porMac.nombre}` };
  if (porId && candidate.estado_identidad === "CONFLICTO") return { tone: "conflict", text: `El ID de placa ${candidate.firmware_node_id} ya es de ${porId.nombre}: ¿placa de reemplazo?` };
  if (candidate.estado_identidad === "CONFLICTO") return { tone: "conflict", text: "Coincide en parte con otro nodo" };
  return { tone: "new", text: "Placa nueva" };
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
  const [replaceBoard, setReplaceBoard] = useState(false);
  const [manualFirmwareId, setManualFirmwareId] = useState("");
  const [manualMac, setManualMac] = useState("");
  const [moveOffer, setMoveOffer] = useState(null);
  const [replacingAssignment, setReplacingAssignment] = useState(null);
  const gatewayIdRef = useRef(gatewayId);
  gatewayIdRef.current = gatewayId;

  const activeGateways = useMemo(() => gateways.filter((item) => Number(item.activo)), [gateways]);
  const gatewayPageCount = Math.max(1, Math.ceil(activeGateways.length / REGISTROS_POR_PAGINA));
  const activeAssignments = useMemo(() => assignments.filter((item) => Number(item.activo)), [assignments]);
  const assignmentHistory = useMemo(() => assignments.filter((item) => !Number(item.activo)), [assignments]);
  const assignmentPageCount = Math.max(1, Math.ceil(activeAssignments.length / REGISTROS_POR_PAGINA));
  const candidatePageCount = Math.max(1, Math.ceil(candidates.length / REGISTROS_POR_PAGINA));
  const gatewaysOnPage = activeGateways.slice((gatewayPage - 1) * REGISTROS_POR_PAGINA, gatewayPage * REGISTROS_POR_PAGINA);
  const assignmentsOnPage = activeAssignments.slice((assignmentPage - 1) * REGISTROS_POR_PAGINA, assignmentPage * REGISTROS_POR_PAGINA);
  const candidatesOnPage = candidates.slice((candidatePage - 1) * REGISTROS_POR_PAGINA, candidatePage * REGISTROS_POR_PAGINA);
  const nodesWithLocation = useMemo(() => nodes.filter((node) => node.ubicacion_id), [nodes]);
  const selectedCandidate = candidates.find((item) => `${item.firmware_node_id}:${item.mac_address}` === selectedCandidateKey);
  const selectedGateway = activeGateways.find((item) => String(item.gateway_id) === String(gatewayId));
  const identityNodeId = selectedCandidate ? sqlNodeId : manualSqlNodeId;
  const manualIdentityDiffers = Boolean(registeredIdentity && manualSqlNodeId && (
    String(manualFirmwareId).trim() !== String(registeredIdentity.firmware_node_id ?? "") ||
    normalizeMac(manualMac) !== normalizeMac(registeredIdentity.mac_address)));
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
    setReplaceBoard(false);
    setMoveOffer(null);
    setReplacingAssignment(null);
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
      .then((body) => {
        if (!active) return;
        setRegisteredIdentity(body);
        setManualFirmwareId(body?.firmware_node_id == null ? "" : String(body.firmware_node_id));
        setManualMac(body?.mac_address || "");
      })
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

  // Un solo camino para vincular: con la ficha tal cual, reemplazando la placa (ID y MAC) o
  // trasladando el nodo desde otro gateway. La API hace cada caso en una transacción.
  async function linkNode({ nodoId, firmwareNodeId, macAddress, reemplazar = false, mover = false, nombre = "" }) {
    setBusy(true);
    setError("");
    setNotice("");
    setMoveOffer(null);
    try {
      const result = await gatewayJson(`${gatewayApi}/gateways/${gatewayId}/nodes`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nodo_id: Number(nodoId),
          firmware_node_id: Number(firmwareNodeId),
          mac_address: macAddress,
          ...(reemplazar ? { reemplazar_placa: true } : {}),
          ...(mover ? { mover_gateway: true } : {}),
        }),
      });
      const partes = [];
      if (result.placa_reemplazada) partes.push(`la ficha ahora usa el ID de placa ${result.firmware_node_id} y la MAC ${result.mac_address}`);
      if (result.movido_desde_gateway_id) partes.push("se cerró el vínculo en el gateway anterior");
      setNotice(`${nombre || "Nodo"} vinculado${partes.length ? `: ${partes.join("; ")}` : ""}. El historial se conserva. El gateway lo aplicará en su siguiente consulta.`);
      setSelectedCandidateKey("");
      setSqlNodeId("");
      setManualSqlNodeId("");
      setReplaceBoard(false);
      setReplacingAssignment(null);
      await refreshGateway();
      await refreshInventory(gatewayId);
      setGatewayView("nodes");
    } catch (err) {
      if (err.codigo === "VINCULADO_A_OTRO_GATEWAY") {
        setMoveOffer({ nodoId, firmwareNodeId, macAddress, reemplazar, nombre, gatewayNombre: err.detalle?.gateway_nombre || "otro gateway" });
      }
      setError(err.message || "No fue posible vincular el nodo.");
    } finally {
      setBusy(false);
    }
  }

  function nodeName(id) {
    return nodes.find((node) => Number(node.id) === Number(id))?.nombre || `Nodo ${id}`;
  }

  async function assignCandidate(event) {
    event.preventDefault();
    if (!selectedCandidate || !sqlNodeId || (!candidateIdentityMatches && !replaceBoard)) return;
    await linkNode({ nodoId: sqlNodeId, firmwareNodeId: selectedCandidate.firmware_node_id, macAddress: selectedCandidate.mac_address,
      reemplazar: !candidateIdentityMatches, nombre: nodeName(sqlNodeId) });
  }

  async function assignKnownNode(event) {
    event.preventDefault();
    if (!gatewayId || !manualSqlNodeId || !String(manualFirmwareId).trim() || !manualMac.trim() || (manualIdentityDiffers && !replaceBoard)) return;
    await linkNode({ nodoId: manualSqlNodeId, firmwareNodeId: manualFirmwareId, macAddress: manualMac.trim(),
      reemplazar: manualIdentityDiffers, nombre: nodeName(manualSqlNodeId) });
  }

  async function replaceAssignedBoard(event) {
    event.preventDefault();
    if (!replacingAssignment) return;
    await linkNode({ nodoId: replacingAssignment.nodo_id, firmwareNodeId: replacingAssignment.firmware_node_id,
      macAddress: replacingAssignment.mac_address.trim(), reemplazar: true, nombre: replacingAssignment.nombre });
  }

  async function revokeAssignment(assignment) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await gatewayJson(`${gatewayApi}/gateways/${gatewayId}/nodes/${assignment.nodo_id}`, { method: "DELETE" });
      setNotice(`${assignment.nombre || "Nodo"} desvinculado. El historial se conserva y el gateway dejará de atenderlo en su siguiente consulta.`);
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
              <button type="button" aria-pressed={gatewayView === "nodes"} onClick={() => setGatewayView("nodes")}>Nodos vinculados <span>{activeAssignments.length}</span></button>
              <button type="button" aria-pressed={gatewayView === "detected"} onClick={() => setGatewayView("detected")}>Detectados <span>{candidates.length}</span></button>
              <button type="button" aria-pressed={gatewayView === "location"} onClick={() => setGatewayView("location")}>Ubicación y equipo</button>
            </div>

            {gatewayView === "nodes" && <section className="gateway-workspace-panel" aria-label="Nodos vinculados">
              <p className="gateway-panel-help">Nodos que este gateway atiende ahora. Los sensores de cada nodo se editan en Nodos → Editar.</p>
              {moveOffer && <div className="gateway-move-offer" role="status">
                <span>{moveOffer.nombre || "El nodo"} está vinculado a “{moveOffer.gatewayNombre}”.</span>
                <button type="button" disabled={busy} onClick={() => linkNode({ ...moveOffer, mover: true })}>Mover a este gateway</button>
              </div>}
              {!activeAssignments.length ? <div className="gateway-workspace-empty"><p>Este gateway no tiene nodos vinculados.</p><button type="button" onClick={() => setGatewayView("detected")}>Vincular un nodo</button></div> : <>
                <div className="gateway-assignment-list">
                  {assignmentsOnPage.map((item) => {
                    const node = nodes.find((entry) => Number(entry.id) === Number(item.nodo_id));
                    const replacing = replacingAssignment && Number(replacingAssignment.nodo_id) === Number(item.nodo_id);
                    return <article className="gateway-assignment-row is-active" key={item.asignacion_id}>
                      <div className="gateway-assignment-main">
                        <strong>{item.nombre || `Nodo ${item.nodo_id}`}</strong>
                        <span>{ubicaciones.find((location) => Number(location.id) === Number(node?.ubicacion_id))?.nombre || "Ubicación pendiente"} · {node?.zona || "Sin zona"}</span>
                        <span className="gateway-assignment-identity">ID de placa {item.firmware_node_id} · <code>{item.mac_address}</code></span>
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
                      <div className="gateway-assignment-status">
                        {!item.config_sync && <span>{gatewayManifestStatusText(item.gateway_sync_status)}</span>}
                        <small>Vinculado desde {formatDate(item.vigente_desde)}</small>
                      </div>
                      <div className="gateway-assignment-actions">
                        <button type="button" className="gateway-secondary-action" disabled={busy} onClick={() => setReplacingAssignment(replacing ? null : { nodo_id: item.nodo_id, nombre: item.nombre, firmware_node_id: String(item.firmware_node_id), mac_address: item.mac_address, antes: item })}>{replacing ? "Cancelar" : "Reemplazar placa"}</button>
                        <button type="button" className="gateway-revoke" disabled={busy} onClick={() => setPendingConfirmation({
                          title: "Desvincular nodo",
                          message: `“${item.nombre || `Nodo ${item.nodo_id}`}” dejará de estar vinculado a este gateway.`,
                          detail: "El historial se conserva. Podrá vincularlo de nuevo aquí o en otro gateway.",
                          confirmLabel: "Desvincular",
                          onConfirm: () => revokeAssignment(item),
                        })}>Desvincular</button>
                      </div>
                      {item.config_sync && <div className="gateway-assignment-sync"><ConfigSyncStatus sync={item.config_sync} titulo={`Configuración de ${item.nombre || "este nodo"}`} /></div>}
                      {replacing && <form className="gateway-replace-form" onSubmit={replaceAssignedBoard}>
                        <p>Escriba los datos de la placa nueva. Se cierra el vínculo con la placa {item.firmware_node_id} · {item.mac_address}, se actualiza la ficha del nodo y se vincula la nueva. Sensores e historial se conservan.</p>
                        <label htmlFor={`replace-id-${item.nodo_id}`}>ID de placa nueva</label>
                        <input id={`replace-id-${item.nodo_id}`} inputMode="numeric" pattern="[0-9]+" value={replacingAssignment.firmware_node_id} onChange={(event) => setReplacingAssignment((current) => ({ ...current, firmware_node_id: event.target.value }))} required />
                        <label htmlFor={`replace-mac-${item.nodo_id}`}>MAC de radio nueva</label>
                        <input id={`replace-mac-${item.nodo_id}`} maxLength={17} value={replacingAssignment.mac_address} onChange={(event) => setReplacingAssignment((current) => ({ ...current, mac_address: event.target.value.toUpperCase() }))} placeholder="38:3E:51:70:78:2C" autoComplete="off" spellCheck="false" required />
                        <button type="submit" disabled={busy || (String(replacingAssignment.firmware_node_id) === String(item.firmware_node_id) && normalizeMac(replacingAssignment.mac_address) === normalizeMac(item.mac_address))}>Reemplazar placa</button>
                      </form>}
                    </article>;
                  })}
                </div>
                <GatewayPagination page={assignmentPage} pageCount={assignmentPageCount} total={activeAssignments.length} onChange={setAssignmentPage} label="Páginas de nodos vinculados" />
                <button type="button" className="gateway-link-another" onClick={() => setGatewayView("detected")}>Vincular otro nodo</button>
              </>}
              {assignmentHistory.length > 0 && <details className="gateway-history">
                <summary>Historial de vínculos <span>{assignmentHistory.length}</span></summary>
                <ul>
                  {assignmentHistory.map((item) => <li key={item.asignacion_id}>
                    <strong>{item.nombre || `Nodo ${item.nodo_id}`}</strong>
                    <span>ID de placa {item.firmware_node_id} · <code>{item.mac_address}</code></span>
                    <small>{formatDate(item.vigente_desde)} – {formatDate(item.vigente_hasta)}</small>
                  </li>)}
                </ul>
              </details>}
            </section>}

            {gatewayView === "detected" && <section className="gateway-workspace-panel" aria-label="Nodos detectados">
              <p className="gateway-panel-help">Placas que el gateway escucha y que aún no están vinculadas tal cual. Revise su identidad antes de vincular.</p>
              {moveOffer && <div className="gateway-move-offer" role="status">
                <span>{moveOffer.nombre || "El nodo"} está vinculado a “{moveOffer.gatewayNombre}”.</span>
                <button type="button" disabled={busy} onClick={() => linkNode({ ...moveOffer, mover: true })}>Mover a este gateway</button>
              </div>}
              {!candidates.length ? <p className="gateway-empty">Aún no se detectan placas. Compruebe que el gateway y el nodo estén encendidos. Si la placa usa un ID de placa ya vinculado, el gateway no la anuncia: use “Reemplazar placa” en Nodos vinculados o “Vincular con los datos de la placa”.</p> : <>
                <div className="gateway-candidate-list">
                  {candidatesOnPage.map((candidate) => {
                    const key = `${candidate.firmware_node_id}:${candidate.mac_address}`;
                    const selected = key === selectedCandidateKey;
                    const tag = candidateTag(candidate);
                    const suggested = candidate.nodo_misma_mac?.nodo_id || candidate.nodo_mismo_id?.nodo_id || "";
                    return <article className={`gateway-candidate${selected ? " selected" : ""}`} key={key}>
                      <div className="gateway-candidate-details"><span className={`gateway-identity-tag is-${tag.tone}`}>{tag.text}</span><strong>ID de placa {candidate.firmware_node_id}</strong><code>{candidate.mac_address}</code><details className="gateway-technical-details"><summary>Más datos del equipo</summary><span>Firmware: {candidate.firmware_version || "No reportado"} · Protocolo: {candidate.wire_version || "No reportado"}</span><span>Componentes reportados: {capabilitiesText(candidate.capabilities)}</span><span>Última detección: {formatDate(candidate.last_seen_at)}</span></details></div>
                      <button type="button" className="gateway-select-candidate" onClick={() => { setSelectedCandidateKey(selected ? "" : key); setSqlNodeId(selected ? "" : String(suggested)); setReplaceBoard(false); setMoveOffer(null); }}>{selected ? "Cancelar selección" : "Seleccionar para vincular"}</button>
                    </article>;
                  })}
                </div>
                <GatewayPagination page={candidatePage} pageCount={candidatePageCount} total={candidates.length} onChange={setCandidatePage} label="Páginas de nodos detectados" />
              </>}

              {selectedCandidate && <form className="gateway-assignment-form" onSubmit={assignCandidate}>
                <h4>Vincular placa detectada</h4>
                <p>Placa detectada: ID {selectedCandidate.firmware_node_id} · {selectedCandidate.mac_address}</p>
                <label htmlFor="gateway-sql-node">Nodo al que pertenece</label>
                <select id="gateway-sql-node" value={sqlNodeId} onChange={(event) => { setSqlNodeId(event.target.value); setReplaceBoard(false); }} required disabled={!nodesWithLocation.length}>
                  <option value="">{nodesWithLocation.length ? "Seleccione un nodo" : "No hay nodos con ubicación asignada"}</option>
                  {nodesWithLocation.map((node) => {
                    const locationName = ubicaciones.find((location) => Number(location.id) === Number(node.ubicacion_id))?.nombre;
                    return <option key={node.id} value={node.id}>{`${node.nombre} · ${locationName || "Ubicación"} · ${node.zona || "Sin zona"}`}</option>;
                  })}
                </select>
                <p className="gateway-assignment-location-help">Solo aparecen nodos con ubicación asignada. Para crear uno nuevo, regístrelo en Nodos y vuelva aquí.</p>
                {sqlNodeId && <div className="gateway-registered-identity" aria-live="polite">
                  {identityLoading ? <span>Consultando la ficha…</span> : identityError ? <span role="alert">{identityError}</span> : registeredIdentity ? (candidateIdentityMatches
                    ? <span>La ficha ya tiene este ID de placa y esta MAC.</span>
                    : <>
                      <strong>La ficha tiene otra placa</strong>
                      <span>Ficha: ID {registeredIdentity.firmware_node_id || "sin registrar"} · {registeredIdentity.mac_address || "MAC sin registrar"}</span>
                      <span>Detectada: ID {selectedCandidate.firmware_node_id} · {selectedCandidate.mac_address}</span>
                      <label className="gateway-confirm-check"><input type="checkbox" checked={replaceBoard} onChange={(event) => setReplaceBoard(event.target.checked)} /> Reemplazar la placa de este nodo por la detectada. Se cierra el vínculo anterior y se conservan sensores e historial.</label>
                    </>) : null}
                </div>}
                <button type="submit" disabled={busy || !sqlNodeId || identityLoading || Boolean(identityError) || (!candidateIdentityMatches && !replaceBoard)}>{candidateIdentityMatches || !registeredIdentity ? "Vincular" : "Reemplazar placa y vincular"}</button>
              </form>}

              <details className="gateway-manual-assignment-card">
                <summary>Vincular con los datos de la placa</summary>
                <p className="gateway-panel-help">Use esta opción si la placa no aparece entre las detectadas, por ejemplo una placa de reemplazo con un ID ya usado.</p>
                <form className="gateway-assignment-form" onSubmit={assignKnownNode}>
                  <label htmlFor="gateway-manual-node">Nodo</label>
                  <select id="gateway-manual-node" value={manualSqlNodeId} onChange={(event) => { setManualSqlNodeId(event.target.value); setReplaceBoard(false); }} required disabled={!nodesWithLocation.length}>
                    <option value="">{nodesWithLocation.length ? "Seleccione un nodo" : "Primero asigne ubicación al nodo"}</option>
                    {nodesWithLocation.map((node) => {
                      const locationName = ubicaciones.find((location) => Number(location.id) === Number(node.ubicacion_id))?.nombre;
                      return <option key={node.id} value={node.id}>{`${node.nombre} · ${locationName || "Ubicación"} · ${node.zona || "Sin zona"}`}</option>;
                    })}
                  </select>
                  {manualSqlNodeId && (identityLoading ? <span className="gateway-help">Consultando la ficha…</span> : identityError ? <span role="alert">{identityError}</span> : <>
                    <label htmlFor="gateway-manual-firmware-id">ID de placa</label>
                    <input id="gateway-manual-firmware-id" inputMode="numeric" pattern="[0-9]+" value={manualFirmwareId} onChange={(event) => setManualFirmwareId(event.target.value)} required />
                    <label htmlFor="gateway-manual-mac">MAC de radio</label>
                    <input id="gateway-manual-mac" maxLength={17} value={manualMac} onChange={(event) => setManualMac(event.target.value.toUpperCase())} placeholder="24:6F:28:AB:CD:EF" autoComplete="off" spellCheck="false" required />
                    {manualIdentityDiffers && <label className="gateway-confirm-check"><input type="checkbox" checked={replaceBoard} onChange={(event) => setReplaceBoard(event.target.checked)} /> Estos datos son distintos a la ficha (ID {registeredIdentity?.firmware_node_id || "sin registrar"} · {registeredIdentity?.mac_address || "sin MAC"}). Reemplazar la placa del nodo.</label>}
                  </>)}
                  <button type="submit" disabled={busy || !manualSqlNodeId || identityLoading || Boolean(identityError) || !String(manualFirmwareId).trim() || !manualMac.trim() || (manualIdentityDiffers && !replaceBoard)}>{manualIdentityDiffers ? "Reemplazar placa y vincular" : "Vincular nodo"}</button>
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
