import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Modal from "react-bootstrap/Modal";
import { API_URL, fetchJson } from "../../utils/api";
import { fetchAuth } from "../../utils/fetchAuth";
import { useLocation } from "../../context/LocationContext";
import GatewaySensorManager from "./GatewaySensorManager";
import { gatewayApi, gatewayJson } from "./gatewayApi";
import "../../styles/gateway-admin.css";
import FeedbackState from "../ui/FeedbackState";
import PaginationControls from "../ui/PaginationControls";

const REGISTROS_POR_PAGINA = 5;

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
  const [sampleIntervals, setSampleIntervals] = useState({});
  const [gatewayName, setGatewayName] = useState("");
  const [registerOpen, setRegisterOpen] = useState(false);
  const [newGatewayLocationId, setNewGatewayLocationId] = useState("");
  const [newGatewayPhysicalReference, setNewGatewayPhysicalReference] = useState("");
  const [gatewayLocationId, setGatewayLocationId] = useState("");
  const [gatewayPhysicalReference, setGatewayPhysicalReference] = useState("");
  const [manualSqlNodeId, setManualSqlNodeId] = useState("");
  const [newSampleInterval, setNewSampleInterval] = useState("600");
  const [manualLinkOpen, setManualLinkOpen] = useState(false);
  const [registeredIdentity, setRegisteredIdentity] = useState(null);
  const [identityLoading, setIdentityLoading] = useState(false);
  const [identityError, setIdentityError] = useState("");
  const [gatewayCredential, setGatewayCredential] = useState(null);
  const [credentialCopyStatus, setCredentialCopyStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [inventoryUnavailable, setInventoryUnavailable] = useState(false);
  const [gatewayDetailsUnavailable, setGatewayDetailsUnavailable] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingConfirmation, setPendingConfirmation] = useState(null);
  const gatewayIdRef = useRef(gatewayId);
  const registerRef = useRef(null);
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
    setGatewayCredential(null);
    setCredentialCopyStatus("");
    setGatewayView("nodes");
    setGatewayDetailsUnavailable(false);
    setAssignments([]);
    setAssignmentPage(1);
    setManualSqlNodeId("");
    setManualLinkOpen(false);
  }

  function openGatewayRegistration() {
    setRegisterOpen(true);
    const focusName = () => {
      registerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      registerRef.current?.querySelector("#gateway-new-name")?.focus({ preventScroll: true });
    };
    if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(focusName);
    else window.setTimeout(focusName, 0);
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
      setSampleIntervals(Object.fromEntries(assignmentResponse.assignments.map((item) => [
        String(item.nodo_id), item.sample_interval_s == null ? "" : String(item.sample_interval_s),
      ])));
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
  useEffect(() => {
    setGatewayCredential(null);
    setCredentialCopyStatus("");
  }, [gatewayId]);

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
      setGatewayName("");
      setNewGatewayLocationId("");
      setNewGatewayPhysicalReference("");
      const selected = await refreshInventory(String(created.gateway_id));
      await refreshGateway(selected || String(created.gateway_id));
      setGatewayCredential(null);
      setCredentialCopyStatus("");
      setNotice("Gateway registrado. Selecciónelo y use “Mostrar clave” para consultarla.");
    } catch (err) {
      setError(err.message || "No fue posible registrar el gateway.");
    } finally {
      setBusy(false);
    }
  }

  async function copyGatewayCredential() {
    if (!gatewayCredential?.api_key) return;
    try {
      await navigator.clipboard.writeText(gatewayCredential.api_key);
      setCredentialCopyStatus("Clave copiada. Configúrela en el gateway y guárdela de forma segura.");
    } catch {
      setCredentialCopyStatus("No se pudo copiar automáticamente. Seleccione y copie la clave manualmente.");
    }
  }

  async function showGatewayCredential() {
    if (!selectedGateway) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const credential = await gatewayJson(`${gatewayApi}/gateways/${gatewayId}/credential`);
      setGatewayCredential(credential);
      setCredentialCopyStatus("");
    } catch (err) {
      setGatewayCredential(null);
      setError(err.message || "No fue posible consultar la clave del gateway.");
    } finally {
      setBusy(false);
    }
  }

  async function rotateGatewayCredential() {
    if (!selectedGateway || !window.confirm("La clave anterior dejará de funcionar de inmediato. El gateway deberá configurarse con la nueva clave. ¿Desea continuar?")) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const credential = await gatewayJson(`${gatewayApi}/gateways/${gatewayId}/credential/rotate`, { method: "POST" });
      setGatewayCredential(credential);
      setCredentialCopyStatus("");
      setNotice("Clave renovada. Actualice la configuración del gateway antes de volver a conectarlo.");
    } catch (err) {
      setError(err.message || "No fue posible renovar la clave del gateway.");
    } finally {
      setBusy(false);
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
      if (String(gatewayCredential?.gateway_id) === deletedId) setGatewayCredential(null);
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
    const sampleInterval = Number(newSampleInterval);
    if (!Number.isInteger(sampleInterval) || sampleInterval < 30 || sampleInterval > 65535) {
      setError("El intervalo debe ser un número entero entre 30 y 65535 segundos.");
      return;
    }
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
          sample_interval_s: sampleInterval,
        }),
      });
      setNotice("Vínculo guardado en la plataforma. Queda pendiente hasta que el nodo reporte esta configuración.");
      setManualSqlNodeId("");
      setManualLinkOpen(false);
      setNewSampleInterval("600");
      await refreshGateway();
      await refreshInventory(gatewayId);
      setGatewayView("nodes");
    } catch (err) {
      setError(err.message || "No fue posible vincular el nodo.");
    } finally {
      setBusy(false);
    }
  }

  async function saveNodeSampleInterval(event, item) {
    event.preventDefault();
    const sampleInterval = Number(sampleIntervals[String(item.nodo_id)]);
    if (!Number.isInteger(sampleInterval) || sampleInterval < 30 || sampleInterval > 65535) {
      setError("El intervalo debe ser un número entero entre 30 y 65535 segundos.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await gatewayJson(`${gatewayApi}/gateways/${gatewayId}/nodes`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nodo_id: Number(item.nodo_id),
          firmware_node_id: Number(item.firmware_node_id),
          mac_address: item.mac_address,
          management_poll_interval_seconds: Number(item.management_poll_interval_seconds) || 600,
          sample_interval_s: sampleInterval,
        }),
      });
      setNotice(`Intervalo guardado: ${sampleInterval} segundos. El gateway lo aplicará al sincronizar el manifiesto.`);
      await refreshGateway();
    } catch (err) {
      setError(err.message || "No fue posible guardar el intervalo de lectura.");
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
        <strong>Vínculo de nodos</strong>
        <p>La vinculación es manual. El nodo debe reportar su configuración para confirmarla y solo puede tener un vínculo vigente.</p>
      </div>

      {inventoryUnavailable ? <div className="gateway-offline-state" role="alert">
        <strong>{error.startsWith("No fue posible conectar") ? "No hay conexión con el servidor" : "No fue posible cargar la información"}</strong>
        <p>{error}</p>
        <button type="button" onClick={refreshAll} disabled={loading || busy}>{loading ? "Conectando…" : "Reintentar conexión"}</button>
      </div> : error && !gatewayDetailsUnavailable && <p className="gateway-feedback gateway-feedback-error" role="alert">{error}</p>}
      {notice && <p className="gateway-feedback gateway-feedback-success" role="status">{notice}</p>}
      {gatewayCredential && <div className="gateway-secret" role="region" aria-labelledby="gateway-secret-title">
        <strong id="gateway-secret-title">Clave de acceso del gateway</strong>
        <code>{gatewayCredential.api_key}</code>
        <span>Gateway #{gatewayCredential.gateway_id} · Servidor: {gatewayCredential.api_base_url || "configurado en el gateway"}</span>
        <details className="gateway-secret-help">
          <summary>¿Cómo se protege?</summary>
          <p>La clave no es de una sola vez: se conserva cifrada y un administrador puede consultarla cuando la necesite. Al renovarla, la clave anterior deja de funcionar y hay que actualizar el gateway.</p>
        </details>
        {credentialCopyStatus && <span role="status">{credentialCopyStatus}</span>}
        <div className="gateway-secret-actions">
          <button type="button" onClick={copyGatewayCredential}>Copiar clave</button>
          <button type="button" className="gateway-secret-dismiss" onClick={() => { setGatewayCredential(null); setCredentialCopyStatus(""); }}>Ocultar clave</button>
        </div>
      </div>}

      {!inventoryUnavailable && <details ref={registerRef} className="gateway-admin-card gateway-register-card" open={registerOpen} onToggle={(event) => setRegisterOpen(event.currentTarget.open)}>
        <summary className="gateway-details-summary"><span><strong>Registrar un gateway</strong><small>Solo necesita hacerlo una vez por equipo.</small></span></summary>
        <form onSubmit={createGateway} className="gateway-inline-form gateway-register-form">
          <div className="gateway-register-field">
            <label htmlFor="gateway-new-name">Nombre descriptivo</label>
            <input id="gateway-new-name" value={gatewayName} maxLength={120} onChange={(event) => setGatewayName(event.target.value)} placeholder="Ej. Gateway principal" required />
          </div>
          <div className="gateway-register-field">
            <label htmlFor="gateway-new-location">Ubicación física (opcional)</label>
            <select id="gateway-new-location" value={newGatewayLocationId} onChange={(event) => setNewGatewayLocationId(event.target.value)}>
              <option value="">Sin ubicación física asignada</option>
              {ubicaciones.map((location) => <option key={location.id} value={location.id}>{location.nombre}</option>)}
            </select>
          </div>
          <div className="gateway-register-field gateway-register-reference">
            <label htmlFor="gateway-new-reference">Referencia de montaje (opcional)</label>
            <input id="gateway-new-reference" value={newGatewayPhysicalReference} maxLength={255} onChange={(event) => setNewGatewayPhysicalReference(event.target.value)} placeholder="Ej. pared norte, cerca de la entrada" />
          </div>
          <div className="gateway-register-actions">
            <button type="submit" disabled={busy || !gatewayName.trim()}>Registrar</button>
            <p className="gateway-help">La clave se conserva cifrada y puede consultarse aquí cuando la necesite. No tiene que copiarla al registrar el equipo.</p>
          </div>
        </form>
      </details>}

      {!inventoryUnavailable && (!loading && activeGateways.length === 0 ? <section className="gateway-no-inventory" aria-labelledby="gateway-empty-title">
        <div><h3 id="gateway-empty-title">{gateways.length ? "No hay gateways habilitados" : "Aún no hay gateways registrados"}</h3><p>{gateways.length ? "No hay equipos disponibles para vincular nodos." : "Registre el primer equipo para después vincular los nodos del inventario."}</p></div>
        <button type="button" onClick={openGatewayRegistration}>Registrar gateway</button>
      </section> : <div className="gateway-management-layout">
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
          {loading && !activeGateways.length ? <FeedbackState compact variant="loading" title="Cargando gateways" className="gateway-admin-feedback" /> : error && !activeGateways.length ? <FeedbackState compact variant="error" title="No se pudo cargar la lista" message="Use “Actualizar” para volver a intentarlo." className="gateway-admin-feedback" /> : !activeGateways.length ? <FeedbackState compact variant="empty" title="No hay gateways habilitados disponibles." className="gateway-admin-feedback" /> : !filteredGateways.length ? <p className="gateway-empty">No hay equipos que coincidan con estos filtros.</p> : <>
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

            <section className="gateway-credential-manager" aria-label="Clave del gateway">
              <div><strong>Clave de acceso</strong><p>Solo administradores pueden consultarla cuantas veces necesiten. Consultarla no cambia la clave; renovarla invalida la anterior.</p></div>
              <div className="gateway-secret-actions">
                <button type="button" onClick={showGatewayCredential} disabled={busy}>Mostrar clave</button>
                <button type="button" className="gateway-secret-dismiss" onClick={rotateGatewayCredential} disabled={busy}>Renovar clave</button>
              </div>
            </section>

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
                      <details className="gateway-technical-details"><summary>Datos del nodo y tiempos</summary><span>Registro web #{item.nodo_id} · ID de placa {item.firmware_node_id}</span><code>{item.mac_address || "Dirección MAC no disponible"}</code><span>Consulta de gestión cada {item.management_poll_interval_seconds || 600} segundos</span>
                        {Number(item.activo) === 1 && <form className="gateway-sample-interval-form" onSubmit={(event) => saveNodeSampleInterval(event, item)}>
                          <label htmlFor={`gateway-sample-interval-${item.nodo_id}`}>Lectura ambiental cada (segundos)</label>
                          <div><input id={`gateway-sample-interval-${item.nodo_id}`} type="number" min="30" max="65535" step="1" required value={sampleIntervals[String(item.nodo_id)] ?? ""} onChange={(event) => setSampleIntervals((current) => ({ ...current, [String(item.nodo_id)]: event.target.value }))} /><button type="submit" disabled={busy}>Guardar</button></div>
                          <small>Pruebas: 30 s. El intervalo debe coincidir con el firmware del nodo.</small>
                        </form>}
                      </details>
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
                <label htmlFor="gateway-manual-sample-interval">Lectura ambiental cada (segundos)</label>
                <input id="gateway-manual-sample-interval" type="number" min="30" max="65535" step="1" required value={newSampleInterval} onChange={(event) => setNewSampleInterval(event.target.value)} />
                <p className="gateway-sample-interval-help">El valor debe coincidir con el firmware. Para las pruebas actuales, use 30 segundos.</p>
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
      </div>)}

    </section>
  );
}

function GatewayPagination({ page, pageCount, total, onChange, label }) {
  const start = total ? (page - 1) * REGISTROS_POR_PAGINA + 1 : 0;
  const end = Math.min(page * REGISTROS_POR_PAGINA, total);
  return (
    <div className="gateway-pagination">
      {pageCount > 1 && <span aria-live="polite">Mostrando {start}–{end} de {total}</span>}
      {pageCount > 1 && <PaginationControls ariaLabel={label} page={page} pageCount={pageCount} onChange={onChange} previousLabel="Anterior" nextLabel="Siguiente" previousText="Anterior" nextText="Siguiente" pageText={`Página ${page} de ${pageCount}`} />}
    </div>
  );
}
