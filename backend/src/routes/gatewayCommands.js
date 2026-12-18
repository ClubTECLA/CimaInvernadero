import { Router } from "express";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { pool } from "../db.js";
import { verificarToken } from "../middleware/auth.js";
import { verificarGateway } from "../middleware/gatewayAuth.js";
import { parseHeartbeatGraceSeconds } from "../utils/heartbeat.js";
import { validateGatewayCommandAck } from "../utils/gatewayCommandAck.js";
import { validateSensorMeasurementConfig } from "../utils/sensorMeasurementValidation.js";
import { validarIdFirmwareSensor } from "../utils/sensorFirmwareIds.js";
import { calculateGatewayAssignmentRevision, calculateGatewayManifestRevision } from "../utils/gatewayRevisions.js";
import { computeGatewayConfigSync, rememberManifestSnapshot } from "../utils/gatewayConfigSync.js";
import { describeSampleIntervalRange, isAllowedSampleInterval } from "../utils/sampleInterval.js";
import { normalizarMacGateway } from "../utils/gatewayIdentity.js";
import { siguienteFirmwareNodeId } from "../utils/firmwareNodeId.js";

const router = Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const GATEWAY_MAX_NODE_ASSIGNMENTS = 10;
const COMMAND_DELIVERY_MARGIN_SECONDS = Math.max(60, Math.min(7200, Number(process.env.COMMAND_DELIVERY_MARGIN_SECONDS) || 180));
const COMMAND_LATE_ACK_WINDOW_SECONDS = Math.max(86400, Math.min(31536000, Number(process.env.COMMAND_LATE_ACK_WINDOW_SECONDS) || 2592000));

function configuredApiBaseUrl() {
  const raw = process.env.GATEWAY_API_BASE_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null;
    return url.toString().replace(/\/$/, '');
  } catch { return null; }
}
function leerMac(value) {
  return normalizarMacGateway(value);
}

// Explica por qué una MAC no se aceptó, sin términos técnicos.
function mensajeMacInvalida(valor, quien) {
  const texto = String(valor ?? "").trim();
  if (!texto) return `Escriba la MAC de radio de ${quien}.`;
  const formatoValido = /^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/i.test(texto);
  if (formatoValido && /^(?:00:){5}00$/.test(texto)) return "La MAC 00:00:00:00:00:00 no corresponde a ningún equipo.";
  if (formatoValido) return `La MAC ${texto.toUpperCase()} es de grupo (el primer par es impar) y no puede ser de ${quien}.`;
  return `“${texto}” no es una MAC válida. Debe tener 6 pares de 0-9 o A-F separados por dos puntos, por ejemplo 38:3E:51:70:78:2C.`;
}

function comandoPublico(fila) {
  const configRevisionTarget = fila.config_revision_target_u32 === null || fila.config_revision_target_u32 === undefined
    ? null
    : Number(fila.config_revision_target_u32);
  const resultUnknownFinal = fila.estado === "SIN_CONFIRMACION" && fila.late_ack_seconds_remaining !== undefined &&
    fila.late_ack_seconds_remaining !== null && Number(fila.late_ack_seconds_remaining) <= 0;
  const gatewayQueueTerminal = ["APLICADO_NODO", "RECHAZADO_NODO", "CANCELADO"].includes(fila.estado) || (fila.estado === "SIN_CONFIRMACION" && (fila.ack_stage === "UNKNOWN_CONFIRMED" || resultUnknownFinal));
  return {
    id: fila.id,
    command_id: fila.id,
    idempotency_key: fila.idempotency_key,
    nodo_id: fila.dispositivo_id,
    gateway_id: fila.gateway_id,
    firmware_node_id: fila.firmware_node_id,
    assignment_active: fila.assignment_active === undefined ? undefined : Boolean(Number(fila.assignment_active)),
    config_revision: configRevisionTarget,
    command_config_revision: configRevisionTarget,
    command_config_revision_expected: fila.config_revision_expected_u32 === null ? null : Number(fila.config_revision_expected_u32),
    command_config_revision_target: configRevisionTarget,
    config_revision_expected: fila.config_revision_expected_u32 === null ? null : Number(fila.config_revision_expected_u32),
    config_revision_target: configRevisionTarget,
    config_revision_legacy: fila.config_revision || null,
    tipo: fila.tipo,
    payload: typeof fila.payload === "string" ? JSON.parse(fila.payload) : fila.payload,
    estado: fila.estado,
    ack_stage: fila.ack_stage || "NONE",
    vence_at: fila.vence_at,
    ttl_remaining_seconds: fila.ttl_remaining_seconds === undefined ? undefined : Number(fila.ttl_remaining_seconds),
    gateway_received_at: fila.gateway_received_at || fila.entregado_at,
    node_received_at: fila.node_received_at,
    node_completed_at: fila.node_completed_at || fila.respondido_at,
    expired_at: fila.expired_at,
    attempts_gateway: fila.attempts_gateway || 0,
    attempts_radio: fila.attempts_radio || 0,
    last_attempt_at: fila.last_attempt_at,
    last_boot_id: fila.last_boot_id,
    last_seq: fila.last_seq,
    applied_config_revision: fila.applied_config_revision_u32 === null ? null : Number(fila.applied_config_revision_u32),
    command_config_revision_applied: fila.applied_config_revision_u32 === null ? null : Number(fila.applied_config_revision_u32),
    applied_config_revision_legacy: fila.applied_config_revision || null,
    gateway_unknown_ack_at: fila.gateway_unknown_ack_at,
    late_ack_expires_at: fila.late_ack_expires_at,
    late_ack_seconds_remaining: fila.late_ack_seconds_remaining === undefined ? undefined : Number(fila.late_ack_seconds_remaining),
    result_unknown_final: resultUnknownFinal,
    delivery_lease_id: fila.delivery_lease_id,
    delivery_lease_expires_at: fila.delivery_lease_expires_at,
    delivery_lease_consumed_at: fila.delivery_lease_consumed_at,
    lease_remaining_seconds: fila.lease_remaining_seconds === undefined ? undefined : Number(fila.lease_remaining_seconds),
    delivery_attempts: Number(fila.delivery_attempts || 0),
    result_status: fila.estado === "APLICADO_NODO" ? "APPLIED" : fila.estado === "RECHAZADO_NODO" ? "REJECTED" : fila.estado === "CANCELADO" ? "CANCELLED" : fila.estado === "SIN_CONFIRMACION" ? "UNKNOWN" : "PENDING",
    gateway_queue_terminal: gatewayQueueTerminal,
    remove_reported: gatewayQueueTerminal,
    respuesta: fila.respuesta,
    creado_at: fila.creado_at,
    respondido_at: fila.respondido_at,
  };
}

// Registro operativo autenticado: la API key se entrega una sola vez.
router.post("/v1/gateways", verificarToken, async (req, res) => {
  const nombre = typeof req.body.nombre === "string" ? req.body.nombre.trim() : "";
  const macAddress = req.body.mac_address == null || req.body.mac_address === "" ? null : leerMac(req.body.mac_address);
  if (!nombre || nombre.length > 120) return res.status(400).json({ campo: "nombre", error: "Escriba el nombre del gateway (máximo 120 caracteres)." });
  if (req.body.mac_address != null && req.body.mac_address !== "" && !macAddress) return res.status(400).json({ campo: "mac_address", error: mensajeMacInvalida(req.body.mac_address, "un gateway") });
  const apiBaseUrl = configuredApiBaseUrl();
  if (!apiBaseUrl) return res.status(503).json({ error: "No se puede registrar el gateway hasta configurar GATEWAY_API_BASE_URL con la URL pública de la API." });
  const locationValue = req.body.ubicacion_id;
  const locationId = locationValue === undefined || locationValue === null || locationValue === "" ? null : Number(locationValue);
  const physicalReference = req.body.referencia_fisica == null ? null : String(req.body.referencia_fisica).trim();
  if (locationId !== null && (!Number.isInteger(locationId) || locationId < 1)) return res.status(400).json({ campo: "ubicacion_id", error: "La ubicación elegida no es válida. Elija otra de la lista." });
  if (physicalReference !== null && physicalReference.length > 255) return res.status(400).json({ campo: "referencia_fisica", error: "La referencia de montaje no puede pasar de 255 caracteres." });
  const apiKey = randomBytes(32).toString("base64url");
  try {
    if (locationId !== null) {
      const [location] = await pool.query("SELECT id FROM ubicacion WHERE id=?", [locationId]);
      if (!location.length) return res.status(404).json({ error: "No existe la ubicación física indicada" });
    }
    const [result] = await pool.query("INSERT INTO gateway (nombre, mac_address, ubicacion_id, referencia_fisica, credential_hash) VALUES (?, ?, ?, ?, ?)", [nombre, macAddress, locationId, physicalReference || null, createHash("sha256").update(apiKey).digest("hex")]);
    return res.status(201).json({ schema_version: 1, gateway_id: result.insertId, mac_address: macAddress, api_key: apiKey, api_base_url: apiBaseUrl });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "Ya existe un gateway registrado con esa dirección MAC." });
    console.error("No fue posible registrar el gateway:", error.message);
    return res.status(500).json({ error: "No fue posible registrar el gateway" });
  }
});

// Administrative inventory; bearer tokens are global in the current auth model (no tenant ownership claims exist).
router.get("/v1/gateways", verificarToken, async (_req, res) => {
  try {
    const [rows] = await pool.query(`SELECT g.id AS gateway_id,g.nombre,g.mac_address,g.ubicacion_id,u.nombre AS ubicacion_nombre,
      g.referencia_fisica,g.activo,g.creado_at,
      (SELECT COUNT(*) FROM gateway_node_assignment a WHERE a.gateway_id=g.id AND a.activo=1) AS nodos_asignados
      FROM gateway g LEFT JOIN ubicacion u ON u.id=g.ubicacion_id ORDER BY g.id`);
    return res.json({ schema_version: 1, gateways: rows });
  } catch (error) {
    console.error("No fue posible listar gateways:", error.message);
    return res.status(500).json({ error: "No fue posible consultar gateways" });
  }
});

router.delete("/v1/gateways/:gateway_id", verificarToken, async (req, res) => {
  const gatewayId = Number(req.params.gateway_id);
  if (!Number.isInteger(gatewayId) || gatewayId < 1) return res.status(400).json({ error: "gateway_id inválido" });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [gateway] = await connection.query("SELECT id FROM gateway WHERE id=? FOR UPDATE", [gatewayId]);
    if (!gateway.length) {
      await connection.rollback();
      return res.status(404).json({ error: "No existe el gateway indicado" });
    }
    const [references] = await connection.query(`
      SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name
      FROM information_schema.KEY_COLUMN_USAGE
      WHERE REFERENCED_TABLE_SCHEMA = DATABASE()
        AND REFERENCED_TABLE_NAME = 'gateway'
    `);
    for (const reference of references) {
      // Las copias del manifiesto son solo caché de diagnóstico; se borran en cascada con el gateway.
      if (String(reference.table_name) === "gateway_manifest_snapshot") continue;
      const table = `\`${String(reference.table_name).replace(/`/g, "``")}\``;
      const column = `\`${String(reference.column_name).replace(/`/g, "``")}\``;
      const [rows] = await connection.query(`SELECT 1 FROM ${table} WHERE ${column} = ? LIMIT 1`, [gatewayId]);
      if (rows.length) {
        await connection.rollback();
        return res.status(409).json({
          error: "No se puede eliminar este gateway porque tiene vínculos, actividad o historial asociado. El historial se conserva.",
        });
      }
    }
    await connection.query("DELETE FROM gateway WHERE id=?", [gatewayId]);
    await connection.commit();
    return res.json({ schema_version: 1, gateway_id: gatewayId, deleted: true });
  } catch (error) {
    await connection.rollback();
    console.error("No fue posible eliminar el gateway:", error.message);
    return res.status(500).json({ error: "No fue posible eliminar el gateway" });
  } finally {
    connection.release();
  }
});

router.patch("/v1/gateways/:gateway_id", verificarToken, async (req, res) => {
  const gatewayId = Number(req.params.gateway_id);
  const nombre = typeof req.body.nombre === "string" ? req.body.nombre.trim() : "";
  const locationValue = req.body.ubicacion_id;
  const locationId = locationValue === undefined || locationValue === null || locationValue === "" ? null : Number(locationValue);
  const physicalReference = req.body.referencia_fisica == null ? null : String(req.body.referencia_fisica).trim();
  const macAddress = req.body.mac_address == null || req.body.mac_address === "" ? null : leerMac(req.body.mac_address);
  if (!Number.isInteger(gatewayId) || gatewayId < 1) return res.status(400).json({ error: "gateway_id inválido" });
  if (!nombre || nombre.length > 120) return res.status(400).json({ campo: "nombre", error: "Escriba el nombre del gateway (máximo 120 caracteres)." });
  if (locationId !== null && (!Number.isInteger(locationId) || locationId < 1)) return res.status(400).json({ campo: "ubicacion_id", error: "La ubicación elegida no es válida. Elija otra de la lista." });
  if (physicalReference !== null && physicalReference.length > 255) return res.status(400).json({ campo: "referencia_fisica", error: "La referencia de montaje no puede pasar de 255 caracteres." });
  if (Object.prototype.hasOwnProperty.call(req.body, "mac_address") && req.body.mac_address != null && req.body.mac_address !== "" && !macAddress) return res.status(400).json({ campo: "mac_address", error: mensajeMacInvalida(req.body.mac_address, "un gateway") });
  try {
    const [gateway] = await pool.query("SELECT id FROM gateway WHERE id=?", [gatewayId]);
    if (!gateway.length) return res.status(404).json({ error: "No existe el gateway indicado" });
    if (locationId !== null) {
      const [location] = await pool.query("SELECT id FROM ubicacion WHERE id=?", [locationId]);
      if (!location.length) return res.status(404).json({ error: "No existe la ubicación física indicada" });
    }
    await pool.query("UPDATE gateway SET nombre=?, mac_address=IF(?, ?, mac_address), ubicacion_id=?, referencia_fisica=? WHERE id=?", [nombre, Object.prototype.hasOwnProperty.call(req.body, "mac_address") ? 1 : 0, macAddress, locationId, physicalReference || null, gatewayId]);
    return res.json({ schema_version: 1, gateway_id: gatewayId, nombre, mac_address: Object.prototype.hasOwnProperty.call(req.body, "mac_address") ? macAddress : undefined, ubicacion_id: locationId, referencia_fisica: physicalReference || null });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "Ya existe otro gateway con esa dirección MAC." });
    console.error("No fue posible actualizar los datos físicos del gateway:", error.message);
    return res.status(500).json({ error: "No fue posible actualizar los datos del gateway" });
  }
});

router.get("/v1/gateways/:gateway_id/nodes", verificarToken, async (req, res) => {
  const gatewayId = Number(req.params.gateway_id);
  if (!Number.isInteger(gatewayId) || gatewayId < 1) return res.status(400).json({ error: "gateway_id inválido" });
  try {
    const [rows] = await pool.query(`SELECT a.id AS asignacion_id,a.gateway_id,a.dispositivo_id AS nodo_id,
      a.firmware_node_id,a.mac_address,a.vigente_desde,a.vigente_hasta,a.activo,d.nombre,d.estado,d.intervalo_lectura_segundos,d.management_poll_interval_seconds,
      p.manifest_revision_applied,p.assignment_revision_applied,
      r.manifest_revision_received,r.assignment_revision_received,r.recibido_at AS gateway_recibio_at
      FROM gateway_node_assignment a JOIN dispositivo d ON d.id=a.dispositivo_id
      LEFT JOIN gateway_node_presence p ON p.gateway_id=a.gateway_id AND p.firmware_node_id=a.firmware_node_id
      LEFT JOIN gateway_manifest_receipt r ON r.gateway_id=a.gateway_id
      WHERE a.gateway_id=? ORDER BY a.vigente_desde DESC,a.id DESC`, [gatewayId]);
    const [desiredAssignmentRevision,desiredManifestRevision] = await Promise.all([
      calculateGatewayAssignmentRevision(pool,gatewayId),calculateGatewayManifestRevision(pool,gatewayId),
    ]);
    const configSync = await computeGatewayConfigSync(pool, gatewayId);
    const assignments = rows.map((row) => {
      const active = Boolean(Number(row.activo));
      const hasApplied = Boolean(row.manifest_revision_applied && row.assignment_revision_applied);
      const hasGatewayReceipt = Boolean(row.manifest_revision_received && row.assignment_revision_received);
      const gatewaySyncStatus = !active ? "REVOKED" : !hasGatewayReceipt ? "UNKNOWN"
        : row.manifest_revision_received === desiredManifestRevision && row.assignment_revision_received === desiredAssignmentRevision ? "CURRENT" : "OUT_OF_DATE";
      return { ...row,
        manifest_revision_desired: active ? desiredManifestRevision : null,
        assignment_revision_desired: active ? desiredAssignmentRevision : null,
        gateway_sync_status: gatewaySyncStatus,
        config_sync: active ? configSync.nodes.get(Number(row.nodo_id)) || null : null,
        manifest_sync_status: !active ? "REVOKED" : !hasApplied ? "UNKNOWN"
          : row.manifest_revision_applied === desiredManifestRevision && row.assignment_revision_applied === desiredAssignmentRevision ? "CURRENT" : "OUT_OF_DATE",
      };
    });
    return res.json({ schema_version: 1,gateway_id: gatewayId,
      manifest_revision_desired: desiredManifestRevision,assignment_revision_desired: desiredAssignmentRevision,assignments });
  } catch (error) {
    console.error("No fue posible listar asignaciones:", error.message);
    return res.status(500).json({ error: "No fue posible consultar asignaciones" });
  }
});

async function configSyncForNodes(nodoId = null) {
  const params = [];
  let filter = "";
  if (nodoId !== null) { filter = " AND a.dispositivo_id=?"; params.push(nodoId); }
  const [assignments] = await pool.query(`SELECT a.gateway_id,a.dispositivo_id AS nodo_id,g.nombre AS gateway_nombre
    FROM gateway_node_assignment a JOIN gateway g ON g.id=a.gateway_id
    WHERE a.activo=1 AND g.activo=1${filter} ORDER BY a.gateway_id,a.dispositivo_id`, params);
  const byGateway = new Map();
  for (const row of assignments) {
    if (!byGateway.has(row.gateway_id)) byGateway.set(row.gateway_id, []);
    byGateway.get(row.gateway_id).push(row);
  }
  const nodos = [];
  for (const [gatewayId, rows] of byGateway) {
    const sync = await computeGatewayConfigSync(pool, gatewayId);
    for (const row of rows) {
      const entry = sync.nodes.get(Number(row.nodo_id));
      if (entry) nodos.push({ ...entry, gateway_nombre: row.gateway_nombre });
    }
  }
  return nodos;
}

// Estado de confirmación de la configuración de todos los nodos vinculados (solo administración).
router.get("/v1/config-sync", verificarToken, async (_req, res) => {
  try {
    return res.json({ schema_version: 1, generated_at: new Date().toISOString(), nodos: await configSyncForNodes() });
  } catch (error) {
    console.error("No fue posible calcular la sincronización de configuración:", error.message);
    return res.status(500).json({ error: "No fue posible consultar qué configuración está pendiente" });
  }
});

router.get("/v1/nodes/:nodo_id/config-sync", verificarToken, async (req, res) => {
  const nodoId = Number(req.params.nodo_id);
  if (!Number.isInteger(nodoId) || nodoId < 1) return res.status(400).json({ error: "nodo_id inválido" });
  try {
    return res.json({ schema_version: 1, generated_at: new Date().toISOString(), nodo_id: nodoId, nodos: await configSyncForNodes(nodoId) });
  } catch (error) {
    console.error("No fue posible calcular la sincronización del nodo:", error.message);
    return res.status(500).json({ error: "No fue posible consultar qué configuración está pendiente" });
  }
});

router.get("/v1/gateways/:gateway_id/commands", verificarToken, async (req, res) => {
  const gatewayId = Number(req.params.gateway_id);
  const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
  if (!Number.isInteger(gatewayId) || gatewayId < 1) return res.status(400).json({ error: "gateway_id inválido" });
  try {
    await pool.query(`UPDATE gateway_command SET estado='SIN_CONFIRMACION', expired_at=COALESCE(expired_at,NOW()),
      late_ack_expires_at=COALESCE(late_ack_expires_at,DATE_ADD(vence_at,INTERVAL ${COMMAND_LATE_ACK_WINDOW_SECONDS} SECOND))
      WHERE gateway_id=? AND estado IN ('EN_COLA','ENTREGADO','RECIBIDO_GATEWAY','RECIBIDO_NODO') AND vence_at<=NOW()`, [gatewayId]);
    const [rows] = await pool.query(`SELECT c.*,d.nombre AS nombre_nodo,
      GREATEST(0,TIMESTAMPDIFF(SECOND,NOW(),c.late_ack_expires_at)) AS late_ack_seconds_remaining
      FROM gateway_command c JOIN dispositivo d ON d.id=c.dispositivo_id
      WHERE c.gateway_id=? ORDER BY c.creado_at DESC LIMIT ?`, [gatewayId, limit]);
    return res.json({ schema_version: 1, gateway_id: gatewayId,
      commands: rows.map((row) => ({ ...comandoPublico(row), nombre_nodo: row.nombre_nodo })) });
  } catch (error) {
    console.error("No fue posible listar confirmaciones del gateway:", error.message);
    return res.status(500).json({ error: "No fue posible consultar el historial de órdenes" });
  }
});

// Discovery only records candidates observed by the authenticated gateway. Assignment always remains explicit.
router.post("/v1/discovery/candidates", verificarGateway, async (req, res) => {
  const candidates = req.body?.nodes;
  if (!Array.isArray(candidates) || candidates.length > 64) return res.status(400).json({ error: "nodes debe ser un arreglo de hasta 64 candidatos" });
  const normalized = [];
  for (const item of candidates) {
    const firmwareNodeId = Number(item?.firmware_node_id);
    const mac = leerMac(item?.mac_address);
    if (!Number.isInteger(firmwareNodeId) || firmwareNodeId < 1 || firmwareNodeId > 4294967295 || !mac ||
        (item.boot_id != null && !UUID_PATTERN.test(item.boot_id)) ||
        (item.wire_version != null && (typeof item.wire_version !== "string" || item.wire_version.length > 32)) ||
        (item.firmware_version != null && (typeof item.firmware_version !== "string" || item.firmware_version.length > 64)) ||
        (item.capabilities != null && !Array.isArray(item.capabilities))) {
      return res.status(400).json({ error: "Candidato inválido: requiere firmware_node_id uint32 y mac_address; campos opcionales inválidos" });
    }
    normalized.push([req.gateway.id,firmwareNodeId,mac,item.boot_id || null,item.wire_version || null,item.firmware_version || null,JSON.stringify(item.capabilities ?? null)]);
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (const row of normalized) await connection.query(`INSERT INTO gateway_discovery_candidate
      (gateway_id,firmware_node_id,mac_address,boot_id,wire_version,firmware_version,capabilities)
      VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE boot_id=VALUES(boot_id),wire_version=VALUES(wire_version),
      firmware_version=VALUES(firmware_version),capabilities=VALUES(capabilities),last_seen_at=NOW()`, row);
    await connection.commit();
    return res.status(202).json({ schema_version: 1, observed: normalized.length, assigned_automatically: false });
  } catch (error) {
    await connection.rollback();
    console.error("No fue posible registrar candidatos:", error.message);
    return res.status(500).json({ error: "No fue posible registrar candidatos" });
  } finally { connection.release(); }
});

// Placas detectadas por el gateway cuya MAC no está vinculada. La placa se identifica
// por su MAC; el ID que reporta es solo el que tiene guardado (o uno provisional) y
// no se usa para decidir. Si la MAC ya está en la ficha de un nodo, se indica cuál.
router.get("/v1/gateways/:gateway_id/candidates", verificarToken, async (req, res) => {
  const gatewayId = Number(req.params.gateway_id);
  if (!Number.isInteger(gatewayId) || gatewayId < 1) return res.status(400).json({ error: "gateway_id inválido" });
  try {
    const [rows] = await pool.query(`SELECT c.* FROM gateway_discovery_candidate c
      LEFT JOIN gateway_node_assignment a ON a.mac_address=c.mac_address AND a.activo=1
      WHERE c.gateway_id=? AND a.id IS NULL ORDER BY c.last_seen_at DESC`, [gatewayId]);
    const [fichas] = await pool.query(`SELECT d.id,d.nombre,d.mac_address,a.gateway_id AS vinculo_gateway_id,g.nombre AS vinculo_gateway_nombre
      FROM dispositivo d
      LEFT JOIN gateway_node_assignment a ON a.dispositivo_id=d.id AND a.activo=1
      LEFT JOIN gateway g ON g.id=a.gateway_id
      WHERE d.mac_address IS NOT NULL`);
    const vistas = new Set();
    const candidates = [];
    const rejected = [];
    for (const row of rows) {
      if (vistas.has(row.mac_address)) continue; // una placa por MAC, la más reciente
      vistas.add(row.mac_address);
      const ficha = fichas.find((f) => f.mac_address === row.mac_address) || null;
      const item = { ...row, estado_identidad: ficha ? "COINCIDE_CON_FICHA" : "NUEVA",
        nodo_misma_mac: ficha && { nodo_id: Number(ficha.id), nombre: ficha.nombre, mac_address: ficha.mac_address,
          vinculo_gateway_id: ficha.vinculo_gateway_id == null ? null : Number(ficha.vinculo_gateway_id),
          vinculo_gateway_nombre: ficha.vinculo_gateway_nombre || null } };
      // Una MAC rechazada se queda rechazada mientras alguna de sus filas lo esté.
      if (rows.some((other) => other.mac_address === row.mac_address && other.rechazado_en)) rejected.push(item);
      else candidates.push(item);
    }
    return res.json({ schema_version: 1, candidates, rejected });
  } catch (error) {
    console.error("No fue posible consultar candidatos:", error.message);
    return res.status(500).json({ error: "No fue posible consultar candidatos" });
  }
});

// Rechazar una placa detectada solo la oculta de la lista: no toca vínculos, nodos ni lecturas.
// "Volver a mostrar" deshace el rechazo.
async function marcarCandidato(req, res, rechazar) {
  const gatewayId = Number(req.params.gateway_id);
  if (!Number.isInteger(gatewayId) || gatewayId < 1) return res.status(400).json({ error: "gateway_id inválido" });
  const mac = leerMac(req.body?.mac_address);
  if (!mac) return res.status(400).json({ campo: "mac_address", error: mensajeMacInvalida(req.body?.mac_address, "la placa") });
  try {
    const [result] = await pool.query(`UPDATE gateway_discovery_candidate SET rechazado_en=${rechazar ? "NOW()" : "NULL"}
      WHERE gateway_id=? AND mac_address=?`, [gatewayId, mac]);
    if (!result.affectedRows) return res.status(404).json({ error: "El gateway no ha detectado esa placa" });
    return res.json({ schema_version: 1, mac_address: mac, rechazado: rechazar });
  } catch (error) {
    console.error("No fue posible actualizar la placa detectada:", error.message);
    return res.status(500).json({ error: "No fue posible actualizar la placa detectada" });
  }
}

router.post("/v1/gateways/:gateway_id/candidates/reject", verificarToken, (req, res) => marcarCandidato(req, res, true));
router.post("/v1/gateways/:gateway_id/candidates/restore", verificarToken, (req, res) => marcarCandidato(req, res, false));

function conflictoVinculo(res, codigo, error, extra = {}) {
  return res.status(409).json({ codigo, error, ...extra });
}

// Vincula un nodo a un gateway. Por defecto exige que la ficha ya tenga el ID de placa y la MAC
// indicados y que el nodo no esté vinculado a otro gateway. Dos opciones explícitas permiten
// resolverlo en un solo paso, conservando el historial:
//   reemplazar_placa: actualiza el ID de placa y la MAC de la ficha y cierra el vínculo anterior.
//   mover_gateway: cierra el vínculo vigente en otro gateway antes de vincularlo a este.
router.put("/v1/gateways/:gateway_id/nodes", verificarToken, async (req, res) => {
  const gatewayId = Number(req.params.gateway_id);
  const nodeId = Number(req.body.nodo_id);
  // Identidad por MAC: el ID de placa es opcional. Si no se envía, se usa el de la
  // ficha (o se reserva uno nuevo) y el gateway se lo entrega a la placa.
  const firmwareNodeIdEnviado = req.body.firmware_node_id != null && req.body.firmware_node_id !== "";
  let firmwareNodeId = firmwareNodeIdEnviado ? Number(req.body.firmware_node_id) : null;
  const mac = leerMac(req.body.mac_address);
  const pollInterval = Number(req.body.management_poll_interval_seconds ?? 600);
  const requestedSampleInterval = req.body.sample_interval_s ?? req.body.intervalo_lectura_segundos;
  const parsedSampleInterval = requestedSampleInterval == null ? null : Number(requestedSampleInterval);
  const reemplazarPlaca = req.body.reemplazar_placa === true;
  const moverGateway = req.body.mover_gateway === true;
  // Un mensaje por campo, en palabras de quien usa la pantalla.
  const errorCampo = (campo, error) => res.status(400).json({ campo, error });
  if (!Number.isInteger(gatewayId) || gatewayId < 1) return errorCampo("gateway_id", "El gateway indicado no es válido. Actualice la página e inténtelo de nuevo.");
  if (!Number.isInteger(nodeId) || nodeId < 1) return errorCampo("nodo_id", "Elija el nodo que quiere vincular.");
  if (!mac) return errorCampo("mac_address", mensajeMacInvalida(req.body.mac_address, "la placa"));
  if (firmwareNodeIdEnviado && (!Number.isInteger(firmwareNodeId) || firmwareNodeId < 1 || firmwareNodeId > 4294967295)) {
    return errorCampo("firmware_node_id", "El ID de placa debe ser un número entero entre 1 y 4294967295.");
  }
  if (!Number.isInteger(pollInterval) || pollInterval < 60 || pollInterval > 86400) {
    return errorCampo("management_poll_interval_seconds", "El intervalo de consulta debe ser un número entero entre 60 y 86400 segundos.");
  }
  if (parsedSampleInterval !== null && !isAllowedSampleInterval(parsedSampleInterval)) {
    return errorCampo("sample_interval_s", `El intervalo entre lecturas debe estar entre ${describeSampleIntervalRange()}.`);
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [gateway] = await connection.query("SELECT id FROM gateway WHERE id=? AND activo=1 FOR UPDATE", [gatewayId]);
    const [node] = await connection.query("SELECT id,nombre,firmware_node_id,mac_address,intervalo_lectura_segundos FROM dispositivo WHERE id=? FOR UPDATE", [nodeId]);
    if (!gateway.length || !node.length) { await connection.rollback(); return res.status(404).json({ error: "No se encontró el gateway o nodo indicado" }); }
    const storedSampleInterval = Number(node[0].intervalo_lectura_segundos);
    const sampleInterval = parsedSampleInterval ?? (isAllowedSampleInterval(storedSampleInterval) ? storedSampleInterval : 600);
    if (!firmwareNodeIdEnviado) firmwareNodeId = node[0].firmware_node_id == null
      ? await siguienteFirmwareNodeId(connection) : Number(node[0].firmware_node_id);
    const fichaAnterior = { firmware_node_id: node[0].firmware_node_id == null ? null : Number(node[0].firmware_node_id), mac_address: node[0].mac_address || null };
    const identidadDistinta = fichaAnterior.firmware_node_id !== firmwareNodeId || fichaAnterior.mac_address !== mac;
    if (identidadDistinta && !reemplazarPlaca) {
      await connection.rollback();
      return conflictoVinculo(res, "IDENTIDAD_DISTINTA",
        "El ID de placa y la MAC deben coincidir con los datos guardados en la ficha del nodo. Revise esa ficha antes de vincular, o use Reemplazar placa.",
        { ficha: fichaAnterior });
    }
    const [currentNodeAssignment] = await connection.query(`SELECT a.id,a.gateway_id,a.firmware_node_id,a.mac_address,g.nombre AS gateway_nombre
      FROM gateway_node_assignment a JOIN gateway g ON g.id=a.gateway_id
      WHERE a.dispositivo_id=? AND a.activo=1 LIMIT 1 FOR UPDATE`, [nodeId]);
    const current = currentNodeAssignment[0] || null;
    if (current && Number(current.gateway_id) !== gatewayId && !moverGateway) {
      await connection.rollback();
      return conflictoVinculo(res, "VINCULADO_A_OTRO_GATEWAY",
        `El nodo ya está vinculado al gateway "${current.gateway_nombre}". Desvincúlelo ahí o use Mover a este gateway.`,
        { gateway_id: Number(current.gateway_id), gateway_nombre: current.gateway_nombre });
    }
    const vinculoIgual = current && Number(current.gateway_id) === gatewayId &&
      Number(current.firmware_node_id) === firmwareNodeId && current.mac_address === mac;
    if (current && Number(current.gateway_id) === gatewayId && !vinculoIgual && !reemplazarPlaca) {
      await connection.rollback();
      return conflictoVinculo(res, "IDENTIDAD_ACTIVA_DISTINTA",
        "El nodo ya tiene otro ID de placa y MAC activos en este gateway. Use Reemplazar placa para cambiarlos sin perder el historial.");
    }
    if (vinculoIgual && !identidadDistinta) {
      await connection.query("UPDATE dispositivo SET intervalo_lectura_segundos=?,management_poll_interval_seconds=? WHERE id=?", [sampleInterval, pollInterval, nodeId]);
      await connection.commit();
      return res.status(200).json({ schema_version: 1, asignacion_id: current.id, gateway_id: gatewayId,
        nodo_id: nodeId, firmware_node_id: firmwareNodeId, mac_address: mac, sample_interval_s: sampleInterval, unchanged_identity: true });
    }
    // La placa nueva no puede pertenecer a otro nodo (ni en su ficha ni en un vínculo activo).
    const [fichaDuena] = await connection.query(`SELECT id,nombre,firmware_node_id,mac_address FROM dispositivo
      WHERE id<>? AND (firmware_node_id=? OR mac_address=?) LIMIT 1 FOR UPDATE`, [nodeId, firmwareNodeId, mac]);
    if (fichaDuena.length) {
      await connection.rollback();
      const porId = Number(fichaDuena[0].firmware_node_id) === firmwareNodeId;
      return conflictoVinculo(res, porId ? "ID_PLACA_EN_USO" : "MAC_EN_USO",
        `${porId ? `El ID de placa ${firmwareNodeId}` : `La MAC ${mac}`} ya está registrado en el nodo "${fichaDuena[0].nombre}". Cámbielo en esa ficha o elija otro.`,
        { nodo_id: Number(fichaDuena[0].id), nodo_nombre: fichaDuena[0].nombre });
    }
    const [firmwareOwner] = await connection.query(`SELECT a.dispositivo_id,a.gateway_id,d.nombre FROM gateway_node_assignment a
      JOIN dispositivo d ON d.id=a.dispositivo_id
      WHERE (a.firmware_node_id=? OR a.mac_address=?) AND a.activo=1 AND a.dispositivo_id<>? LIMIT 1 FOR UPDATE`, [firmwareNodeId, mac, nodeId]);
    if (firmwareOwner.length) {
      await connection.rollback();
      return conflictoVinculo(res, "PLACA_VINCULADA_A_OTRO_NODO",
        `Esa placa sigue vinculada al nodo "${firmwareOwner[0].nombre}". Desvincúlelo primero.`,
        { gateway_id: firmwareOwner[0].gateway_id, nodo_id: firmwareOwner[0].dispositivo_id, nodo_nombre: firmwareOwner[0].nombre });
    }
    const [activeAssignments] = await connection.query(`SELECT id FROM gateway_node_assignment
      WHERE gateway_id=? AND activo=1 AND dispositivo_id<>? FOR UPDATE`, [gatewayId, nodeId]);
    if (activeAssignments.length >= GATEWAY_MAX_NODE_ASSIGNMENTS) {
      await connection.rollback();
      return conflictoVinculo(res, "GATEWAY_LLENO", `El gateway admite como máximo ${GATEWAY_MAX_NODE_ASSIGNMENTS} nodos con el firmware actual`, { max_nodos: GATEWAY_MAX_NODE_ASSIGNMENTS });
    }
    await connection.query("UPDATE gateway_node_assignment SET activo=0, vigente_hasta=NOW() WHERE dispositivo_id=? AND activo=1", [nodeId]);
    if (identidadDistinta) {
      await connection.query("UPDATE dispositivo SET firmware_node_id=?,mac_address=? WHERE id=?", [firmwareNodeId, mac, nodeId]);
    }
    await connection.query("UPDATE dispositivo SET intervalo_lectura_segundos=?,management_poll_interval_seconds=? WHERE id=?", [sampleInterval, pollInterval, nodeId]);
    const [result] = await connection.query(`INSERT INTO gateway_node_assignment
      (gateway_id, dispositivo_id, firmware_node_id, mac_address) VALUES (?, ?, ?, ?)` , [gatewayId, nodeId, firmwareNodeId, mac]);
    await connection.commit();
    return res.status(201).json({ schema_version: 1, asignacion_id: result.insertId, gateway_id: gatewayId, nodo_id: nodeId,
      firmware_node_id: firmwareNodeId, mac_address: mac, sample_interval_s: sampleInterval,
      placa_reemplazada: identidadDistinta, ficha_anterior: identidadDistinta ? fichaAnterior : null,
      movido_desde_gateway_id: current && Number(current.gateway_id) !== gatewayId ? Number(current.gateway_id) : null,
      vinculo_anterior_id: current ? current.id : null });
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") return conflictoVinculo(res, "DUPLICADO", "La MAC o el ID de placa ya tienen una asignación vigente");
    console.error("No fue posible asignar el nodo al gateway:", error.message);
    return res.status(500).json({ error: "No fue posible asignar el nodo al gateway" });
  } finally { connection.release(); }
});

// El ID lógico de firmware de cada sensor pertenece al nodo, no al gateway: se edita en la ficha
// del nodo (PUT /v1/nodes/:nodo_id/sensors). La ruta por gateway se conserva por compatibilidad.
async function asignarSensorFirmware(req, res, gatewayId) {
  const nodeId = Number(req.params.nodo_id);
  const sensorId = Number(req.body.sensor_id);
  // Siempre en minúsculas: el gateway compara el ID exacto.
  let firmwareId = typeof req.body.sensor_firmware_id === "string" ? req.body.sensor_firmware_id.trim().toLowerCase() : "";
  if (![nodeId, sensorId, ...(gatewayId === null ? [] : [gatewayId])].every((value) => Number.isInteger(value) && value > 0) || !/^[A-Za-z0-9._:-]{1,100}$/.test(firmwareId)) {
    return res.status(400).json({ error: "nodo_id, sensor_id y sensor_firmware_id son obligatorios" });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [node] = await connection.query("SELECT id FROM dispositivo WHERE id=? FOR UPDATE", [nodeId]);
    const [assignment] = gatewayId === null ? [[{ id: null }]]
      : await connection.query(`SELECT id FROM gateway_node_assignment WHERE gateway_id=? AND dispositivo_id=? AND activo=1 FOR UPDATE`, [gatewayId, nodeId]);
    const [sensor] = await connection.query(`SELECT s.id,s.estado,s.dispositivo_id,s.nombre,t.nombre AS modelo
      FROM sensor s LEFT JOIN tipo_dispositivo t ON t.id=s.tipo_dispositivo_id WHERE s.id=? FOR UPDATE`, [sensorId]);
    if (!node.length || !assignment.length || !sensor.length) { await connection.rollback(); return res.status(404).json({ error: "Nodo no asignado a ese gateway o sensor inexistente" }); }
    if (gatewayId === null && Number(sensor[0].dispositivo_id) !== nodeId) { await connection.rollback(); return res.status(409).json({ error: "Ese sensor no está instalado en este nodo" }); }
    if (sensor[0].estado === "RETIRADO") { await connection.rollback(); return res.status(409).json({ error: "Un sensor retirado no se puede vincular; registre o reactive la instancia física primero" }); }
    const idValidado = validarIdFirmwareSensor(firmwareId, sensor[0].modelo, sensor[0].nombre);
    if (!idValidado.valid) { await connection.rollback(); return res.status(400).json({ error: idValidado.error }); }
    firmwareId = idValidado.id;

    // A physical sensor can belong to one active node mapping, and each firmware slot/channel
    // pair must resolve to exactly one SQL sensor within a node. Locking the node and sensor
    // rows serializes concurrent mapping requests without changing historical assignments.
    const [physicalMappings] = await connection.query(`SELECT id,dispositivo_id,sensor_id,sensor_firmware_id
      FROM nodo_sensor WHERE sensor_id=? AND activo=1 FOR UPDATE`, [sensorId]);
    const otherNodeMapping = physicalMappings.find((row) => Number(row.dispositivo_id) !== nodeId);
    if (otherNodeMapping) {
      await connection.rollback();
      return res.status(409).json({ error: "Ese sensor físico ya está vinculado a otro nodo. Retire primero la asignación anterior." });
    }
    const [nodeMappings] = await connection.query(`SELECT id,dispositivo_id,sensor_id,sensor_firmware_id
      FROM nodo_sensor WHERE dispositivo_id=? AND activo=1 FOR UPDATE`, [nodeId]);
    // Se compara sin distinguir mayúsculas: "DHT22-1" y "dht22-1" serían el mismo sensor para quien lo lee.
    const slotConflict = nodeMappings.find((row) => Number(row.sensor_id) !== sensorId &&
      String(row.sensor_firmware_id || "").toLowerCase() === firmwareId);
    if (slotConflict) {
      await connection.rollback();
      return res.status(409).json({ error: `El ID de firmware ${firmwareId} ya lo usa otro sensor de este nodo (sensor ${slotConflict.sensor_id}). Cada sensor del nodo necesita un ID distinto.`, sensor_id_en_conflicto: slotConflict.sensor_id });
    }
    const sameSensorMappings = nodeMappings.filter((row) => Number(row.sensor_id) === sensorId);
    const exactMapping = sameSensorMappings.find((row) => row.sensor_firmware_id === firmwareId);
    if (exactMapping && sameSensorMappings.length === 1) {
      await connection.commit();
      return res.status(200).json({ schema_version: 1, asignacion_sensor_id: exactMapping.id, gateway_id: gatewayId,
        nodo_id: nodeId, sensor_id: sensorId, sensor_firmware_id: firmwareId, unchanged: true });
    }
    await connection.query(`UPDATE nodo_sensor SET activo=0, retirado_en=NOW() WHERE dispositivo_id=? AND sensor_id=? AND activo=1`, [nodeId, sensorId]);
    const [result] = await connection.query(`INSERT INTO nodo_sensor (dispositivo_id,sensor_id,sensor_firmware_id) VALUES (?,?,?)`, [nodeId,sensorId,firmwareId]);
    await connection.commit();
    return res.status(201).json({ schema_version: 1, asignacion_sensor_id: result.insertId, nodo_id: nodeId, sensor_id: sensorId, sensor_firmware_id: firmwareId });
  } catch (error) {
    await connection.rollback();
    console.error("No fue posible asignar el sensor:", error.message);
    return res.status(500).json({ error: "No fue posible asignar el sensor" });
  } finally { connection.release(); }
}

router.put("/v1/gateways/:gateway_id/nodes/:nodo_id/sensors", verificarToken, (req, res) => asignarSensorFirmware(req, res, Number(req.params.gateway_id)));
router.put("/v1/nodes/:nodo_id/sensors", verificarToken, (req, res) => asignarSensorFirmware(req, res, null));

router.get("/v1/nodes/:nodo_id/sensors", verificarToken, async (req, res) => {
  const nodeId = Number(req.params.nodo_id);
  if (!Number.isInteger(nodeId) || nodeId < 1) return res.status(400).json({ error: "nodo_id inválido" });
  try {
    const [rows] = await pool.query(`SELECT ns.id AS asignacion_sensor_id,ns.sensor_id,ns.sensor_firmware_id
      FROM nodo_sensor ns WHERE ns.dispositivo_id=? AND ns.activo=1 ORDER BY ns.sensor_firmware_id,ns.sensor_id`, [nodeId]);
    return res.json({ schema_version: 1, nodo_id: nodeId, sensores: rows });
  } catch (error) {
    console.error("No fue posible consultar mapeos de sensores:", error.message);
    return res.status(500).json({ error: "No fue posible consultar mapeos de sensores" });
  }
});

router.get("/v1/gateways/:gateway_id/nodes/:nodo_id/sensors", verificarToken, async (req, res) => {
  const gatewayId = Number(req.params.gateway_id);
  const nodeId = Number(req.params.nodo_id);
  if (![gatewayId,nodeId].every((value) => Number.isInteger(value) && value > 0)) {
    return res.status(400).json({ error: "gateway_id y nodo_id deben ser enteros positivos" });
  }
  try {
    const [assignment] = await pool.query(`SELECT id FROM gateway_node_assignment
      WHERE gateway_id=? AND dispositivo_id=? AND activo=1 LIMIT 1`, [gatewayId,nodeId]);
    if (!assignment.length) return res.status(404).json({ error: "El nodo no tiene una asignación activa en ese gateway" });
    const [rows] = await pool.query(`SELECT ns.id AS asignacion_sensor_id,ns.sensor_id,s.nombre,
      t.nombre AS tipo_sensor,ns.sensor_firmware_id,
      CASE WHEN s.estado='ACTIVO' THEN 'OPERATIVO' ELSE s.estado END AS estado_administrativo,
      ns.instalado_en,ns.notas
      FROM nodo_sensor ns JOIN sensor s ON s.id=ns.sensor_id
      JOIN tipo_dispositivo t ON t.id=s.tipo_dispositivo_id
      WHERE ns.dispositivo_id=? AND ns.activo=1 ORDER BY ns.sensor_firmware_id,s.id`, [nodeId]);
    return res.json({ schema_version: 1,gateway_id: gatewayId,nodo_id: nodeId,sensores: rows });
  } catch (error) {
    console.error("No fue posible consultar mapeos de sensores:", error.message);
    return res.status(500).json({ error: "No fue posible consultar mapeos de sensores" });
  }
});

router.get("/v1/sensors/:sensor_id/measurements/:tipo_dato_id/validation", verificarToken, async (req, res) => {
  const sensorId = Number(req.params.sensor_id);
  const typeId = Number(req.params.tipo_dato_id);
  if (![sensorId, typeId].every((value) => Number.isInteger(value) && value > 0)) return res.status(400).json({ error: "sensor_id y tipo_dato_id deben ser enteros positivos" });
  try {
    const [rows] = await pool.query(`SELECT td.id AS tipo_dato_id, td.unidad,
      c.installation_min, c.installation_max, c.manufacturer_min, c.manufacturer_max,
      c.manufacturer_reference, COALESCE(c.calibration_status,'NOT_RECORDED') AS calibration_status,
      c.calibration_reference, c.calibrated_at, c.updated_at
      FROM sensor s JOIN tipo_dispositivo_tipo_dato m ON m.tipo_dispositivo_id=s.tipo_dispositivo_id
      JOIN tipo_dato td ON td.id=m.tipo_dato_id
      LEFT JOIN sensor_measurement_config c ON c.sensor_id=s.id AND c.tipo_dato_id=td.id
      WHERE s.id=? AND td.id=?`, [sensorId, typeId]);
    if (!rows.length) return res.status(404).json({ error: "Sensor o tipo de dato compatible no encontrado" });
    return res.json({ schema_version: 1, sensor_id: sensorId, ...rows[0], range_semantics: { installation: "configured acceptance range; optional", manufacturer: "physical specification; null until supported by a reference" } });
  } catch (error) {
    console.error("No fue posible consultar validación de medida:", error.message);
    return res.status(500).json({ error: "No fue posible consultar los límites del sensor" });
  }
});

router.put("/v1/sensors/:sensor_id/measurements/:tipo_dato_id/validation", verificarToken, async (req, res) => {
  const sensorId = Number(req.params.sensor_id);
  const typeId = Number(req.params.tipo_dato_id);
  if (![sensorId, typeId].every((value) => Number.isInteger(value) && value > 0)) return res.status(400).json({ error: "sensor_id y tipo_dato_id deben ser enteros positivos" });
  try {
    const [types] = await pool.query(`SELECT td.unidad FROM sensor s
      JOIN tipo_dispositivo_tipo_dato m ON m.tipo_dispositivo_id=s.tipo_dispositivo_id
      JOIN tipo_dato td ON td.id=m.tipo_dato_id WHERE s.id=? AND td.id=?`, [sensorId, typeId]);
    if (!types.length) return res.status(404).json({ error: "Sensor o tipo de dato compatible no encontrado" });
    const validation = validateSensorMeasurementConfig(req.body, types[0].unidad);
    if (!validation.valid) return res.status(validation.conflict ? 409 : 400).json({ error: validation.error, unidad_catalogo: types[0].unidad });
    const value = validation.values;
    await pool.query(`INSERT INTO sensor_measurement_config
      (sensor_id,tipo_dato_id,installation_min,installation_max,manufacturer_min,manufacturer_max,manufacturer_reference,calibration_status,calibration_reference,calibrated_at)
      VALUES (?,?,?,?,?,?,?,?,?,IF(?='CALIBRATED',NOW(),NULL))
      ON DUPLICATE KEY UPDATE installation_min=VALUES(installation_min), installation_max=VALUES(installation_max),
        manufacturer_min=VALUES(manufacturer_min), manufacturer_max=VALUES(manufacturer_max), manufacturer_reference=VALUES(manufacturer_reference),
        calibration_status=VALUES(calibration_status), calibration_reference=VALUES(calibration_reference), calibrated_at=VALUES(calibrated_at)`,
    [sensorId,typeId,value.installationMin,value.installationMax,value.manufacturerMin,value.manufacturerMax,value.manufacturerReference,value.calibrationStatus,value.calibrationReference,value.calibrationStatus]);
    return res.status(200).json({ schema_version: 1, sensor_id: sensorId, tipo_dato_id: typeId, unidad: types[0].unidad,
      installation_min: value.installationMin, installation_max: value.installationMax,
      manufacturer_min: value.manufacturerMin, manufacturer_max: value.manufacturerMax, manufacturer_reference: value.manufacturerReference,
      calibration_status: value.calibrationStatus, calibration_reference: value.calibrationReference,
      manufacturer_limits_verified_by_reference: value.manufacturerMin !== null || value.manufacturerMax !== null });
  } catch (error) {
    console.error("No fue posible guardar validación de medida:", error.message);
    return res.status(500).json({ error: "No fue posible guardar la configuración de validación" });
  }
});

router.delete("/v1/gateways/:gateway_id/nodes/:nodo_id", verificarToken, async (req, res) => {
  const gatewayId = Number(req.params.gateway_id);
  const nodeId = Number(req.params.nodo_id);
  if (![gatewayId, nodeId].every((value) => Number.isInteger(value) && value > 0)) return res.status(400).json({ error: "gateway_id y nodo_id deben ser enteros positivos" });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [assignments] = await connection.query(`SELECT id FROM gateway_node_assignment
      WHERE gateway_id=? AND dispositivo_id=? AND activo=1 FOR UPDATE`, [gatewayId, nodeId]);
    if (!assignments.length) { await connection.rollback(); return res.status(404).json({ error: "No existe asignación activa para ese nodo y gateway" }); }
    await connection.query(`UPDATE gateway_node_assignment SET activo=0, vigente_hasta=NOW() WHERE gateway_id=? AND dispositivo_id=? AND activo=1`, [gatewayId,nodeId]);
    await connection.commit();
    return res.json({ schema_version: 1, revoked: true, gateway_id: gatewayId, nodo_id: nodeId,
      assignment_id: assignments[0].id, historical_assignment_preserved: true });
  } catch (error) {
    await connection.rollback();
    console.error("No fue posible revocar asignación de nodo:", error.message);
    return res.status(500).json({ error: "No fue posible revocar la asignación" });
  } finally { connection.release(); }
});

router.get("/v1/manifest", verificarGateway, async (req, res) => {
  try {
    const [nodes] = await pool.query(`SELECT a.dispositivo_id AS nodo_id, a.firmware_node_id, a.mac_address,
      d.estado AS estado_administrativo, d.intervalo_lectura_segundos, d.management_poll_interval_seconds,
      d.config_revision, d.tipo_alimentacion, p.recibido_at AS ultimo_heartbeat_at,
      p.manifest_revision_applied, p.assignment_revision_applied,
      DATE_ADD(p.recibido_at, INTERVAL d.management_poll_interval_seconds SECOND) AS next_expected_management_window,
      DATE_ADD(p.recibido_at, INTERVAL (d.management_poll_interval_seconds + ?) SECOND) AS management_deadline_at,
      ? AS management_poll_margin_seconds
      FROM gateway_node_assignment a JOIN dispositivo d ON d.id=a.dispositivo_id
      LEFT JOIN gateway_node_presence p ON p.gateway_id=a.gateway_id AND p.firmware_node_id=a.firmware_node_id
      WHERE a.gateway_id=? AND a.activo=1 ORDER BY a.firmware_node_id`, [parseHeartbeatGraceSeconds(process.env.HEARTBEAT_GRACE_SECONDS), COMMAND_DELIVERY_MARGIN_SECONDS, req.gateway.id]);
    if (nodes.length > GATEWAY_MAX_NODE_ASSIGNMENTS) {
      return res.status(409).json({ error: "El gateway tiene más asignaciones activas de las que admite el firmware actual; reduzca a 10 y vuelva a sincronizar", max_nodos: GATEWAY_MAX_NODE_ASSIGNMENTS });
    }
    for (const node of nodes) {
      const sampleInterval = node.intervalo_lectura_segundos == null ? 600 : Number(node.intervalo_lectura_segundos);
      if (!isAllowedSampleInterval(sampleInterval)) {
        return res.status(409).json({ error: `El intervalo del nodo debe estar entre ${describeSampleIntervalRange()}`, nodo_id: Number(node.nodo_id), sample_interval_s: node.intervalo_lectura_segundos });
      }
      node.intervalo_lectura_segundos = sampleInterval;
      node.sample_interval_s = sampleInterval;
      const [sensors] = await pool.query(`SELECT s.id AS sensor_id, ns.sensor_firmware_id,
        CASE WHEN s.estado='ACTIVO' THEN 'OPERATIVO' ELSE s.estado END AS estado_administrativo,
        s.tipo_dispositivo_id
        FROM nodo_sensor ns JOIN sensor s ON s.id=ns.sensor_id
        WHERE ns.dispositivo_id=? AND ns.activo=1 ORDER BY ns.sensor_firmware_id, s.id`, [node.nodo_id]);
      node.sensores = [];
      const slotKeys = new Set();
      const sensorIds = new Set();
      for (const sensor of sensors) {
        if (typeof sensor.sensor_firmware_id !== "string" || !/^[A-Za-z0-9._:-]{1,100}$/.test(sensor.sensor_firmware_id)) {
          return res.status(409).json({ error: "El manifiesto contiene un sensor activo sin ID lógico de firmware válido; corrija su mapeo antes de sincronizar", nodo_id: node.nodo_id, sensor_id: sensor.sensor_id });
        }
        const slotKey = sensor.sensor_firmware_id;
        if (slotKeys.has(slotKey) || sensorIds.has(Number(sensor.sensor_id))) {
          return res.status(409).json({ error: "El manifiesto contiene mapeos ambiguos; cada sensor físico y cada ID lógico deben aparecer una sola vez por nodo", nodo_id: node.nodo_id, sensor_id: sensor.sensor_id });
        }
        slotKeys.add(slotKey);
        sensorIds.add(Number(sensor.sensor_id));
        const [measurements] = await pool.query(`SELECT td.id AS tipo_dato_id, td.nombre AS tipo_dato, td.unidad,
          c.installation_min, c.installation_max, c.manufacturer_min, c.manufacturer_max,
          c.manufacturer_reference, COALESCE(c.calibration_status,'NOT_RECORDED') AS calibration_status,
          c.calibration_reference, c.calibrated_at
          FROM tipo_dispositivo_tipo_dato m JOIN tipo_dato td ON td.id=m.tipo_dato_id
          LEFT JOIN sensor_measurement_config c ON c.sensor_id=? AND c.tipo_dato_id=td.id
          WHERE m.tipo_dispositivo_id=? ORDER BY td.id`, [sensor.sensor_id, sensor.tipo_dispositivo_id]);
        node.sensores.push({
          sensor_id: sensor.sensor_id,
          sensor_firmware_id: sensor.sensor_firmware_id,
          estado_administrativo: sensor.estado_administrativo,
          estado: sensor.estado_administrativo,
          tipo_dato_ids: measurements.map((measurement) => Number(measurement.tipo_dato_id)),
          mediciones: measurements.map((measurement) => ({
            tipo_dato_id: Number(measurement.tipo_dato_id),
            tipo_dato: measurement.tipo_dato,
            unidad: measurement.unidad,
            installation_limits: {
              minimum: measurement.installation_min === null ? null : Number(measurement.installation_min),
              maximum: measurement.installation_max === null ? null : Number(measurement.installation_max),
              semantics: "configured installation acceptance range; nullable and not a manufacturer specification",
            },
            manufacturer_limits: {
              minimum: measurement.manufacturer_min === null ? null : Number(measurement.manufacturer_min),
              maximum: measurement.manufacturer_max === null ? null : Number(measurement.manufacturer_max),
              reference: measurement.manufacturer_reference,
              semantics: measurement.manufacturer_reference ? "manufacturer specification with recorded reference" : "unconfigured; do not infer hardware limits",
            },
            calibration_status: measurement.calibration_status,
            calibration_reference: measurement.calibration_reference,
            calibrated_at: measurement.calibrated_at,
          })),
        });
      }
    }
    const assignmentSnapshot = nodes.map((node) => ({
      nodo_id: node.nodo_id,
      firmware_node_id: node.firmware_node_id,
      mac_address: node.mac_address,
      sensores: node.sensores.map((sensor) => ({
        sensor_id: sensor.sensor_id,
        sensor_firmware_id: sensor.sensor_firmware_id,
      })),
    }));
    const assignmentRevision = createHash("sha256").update(JSON.stringify(assignmentSnapshot)).digest("hex");
    const manifestSnapshot = nodes.map((node) => ({
      nodo_id: node.nodo_id, firmware_node_id: node.firmware_node_id, mac_address: node.mac_address,
      estado_administrativo: node.estado_administrativo, intervalo_lectura_segundos: node.intervalo_lectura_segundos,
      sample_interval_s: node.sample_interval_s,
      management_poll_interval_seconds: node.management_poll_interval_seconds,
      // Con CORRIENTE_DIRECTA el gateway no alarga la cadencia por batería.
      tipo_alimentacion: node.tipo_alimentacion,
      sensores: node.sensores,
    }));
    const manifestRevision = createHash("sha256").update(JSON.stringify(manifestSnapshot)).digest("hex");
    for (const node of nodes) {
      node.command_config_revision = Number(node.config_revision);
      const hasAppliedRevisions = Boolean(node.manifest_revision_applied && node.assignment_revision_applied);
      node.manifest_sync_status = !hasAppliedRevisions ? "UNKNOWN"
        : node.manifest_revision_applied === manifestRevision && node.assignment_revision_applied === assignmentRevision ? "CURRENT" : "OUT_OF_DATE";
    }
    try {
      await rememberManifestSnapshot(pool, req.gateway.id, manifestSnapshot, { manifestRevision, assignmentRevision });
    } catch (snapshotError) {
      console.error("No fue posible guardar la copia del manifiesto publicado:", snapshotError.message);
    }
    res.set("ETag", `"${manifestRevision}"`);
    return res.json({ schema_version: 1, gateway_id: req.gateway.id, generated_at: new Date().toISOString(), assignment_revision: assignmentRevision, manifest_revision: manifestRevision, nodes });
  } catch (error) {
    console.error("No fue posible generar el manifiesto del gateway:", error.message);
    return res.status(500).json({ error: "No fue posible consultar el manifiesto" });
  }
});

// El gateway confirma solo después de validar y guardar la revisión activa del manifiesto.
// La aplicación de esa configuración por cada nodo se confirma por separado en su heartbeat.
router.post("/v1/manifest/ack", verificarGateway, async (req, res) => {
  const manifestRevision = typeof req.body?.manifest_revision === "string" ? req.body.manifest_revision.toLowerCase() : "";
  const assignmentRevision = typeof req.body?.assignment_revision === "string" ? req.body.assignment_revision.toLowerCase() : "";
  if (!/^[0-9a-f]{64}$/.test(manifestRevision) || !/^[0-9a-f]{64}$/.test(assignmentRevision)) {
    return res.status(400).json({ error: "manifest_revision y assignment_revision deben ser hashes SHA-256" });
  }
  try {
    const [desiredAssignmentRevision, desiredManifestRevision] = await Promise.all([
      calculateGatewayAssignmentRevision(pool, req.gateway.id),
      calculateGatewayManifestRevision(pool, req.gateway.id),
    ]);
    if (manifestRevision !== desiredManifestRevision || assignmentRevision !== desiredAssignmentRevision) {
      return res.status(409).json({ accepted: false, stale: true, error: "El manifiesto ya cambió; vuelva a descargar la versión vigente" });
    }
    await pool.query(`INSERT INTO gateway_manifest_receipt
      (gateway_id,manifest_revision_received,assignment_revision_received,recibido_at)
      VALUES (?,?,?,NOW()) ON DUPLICATE KEY UPDATE
        manifest_revision_received=VALUES(manifest_revision_received),
        assignment_revision_received=VALUES(assignment_revision_received),recibido_at=VALUES(recibido_at)`,
    [req.gateway.id, manifestRevision, assignmentRevision]);
    return res.json({ schema_version: 1, accepted: true, gateway_received: true, received_at: new Date().toISOString() });
  } catch (error) {
    console.error("No fue posible registrar la confirmación del manifiesto del gateway:", error.message);
    return res.status(500).json({ error: "No fue posible registrar la confirmación del gateway" });
  }
});

router.post("/v1/heartbeat", verificarGateway, async (req, res) => {
  const reportsGatewayMac = Object.prototype.hasOwnProperty.call(req.body, "gateway_mac");
  const reportedGatewayMac = reportsGatewayMac ? leerMac(req.body.gateway_mac) : null;
  if (reportsGatewayMac && !reportedGatewayMac) return res.status(400).json({ error: "gateway_mac debe ser una MAC unicast válida (formato 24:6F:28:AB:CD:EF)" });
  const rawNodes = Array.isArray(req.body.nodes) ? req.body.nodes : [];
  const revisionAliasConflict = rawNodes.some((node) => Object.prototype.hasOwnProperty.call(node, "command_config_revision_applied") &&
    Object.prototype.hasOwnProperty.call(node, "config_revision_applied") && node.command_config_revision_applied !== node.config_revision_applied);
  const nodes = rawNodes.map((node) => ({ ...node,
    config_revision_applied: Object.prototype.hasOwnProperty.call(node, "command_config_revision_applied")
      ? node.command_config_revision_applied : node.config_revision_applied,
  }));
  const batteryFieldsAreValid = (node) => {
    const hasMillivolts = Object.prototype.hasOwnProperty.call(node, "battery_millivolts");
    const hasPercent = Object.prototype.hasOwnProperty.call(node, "battery_percent");
    if (hasMillivolts !== hasPercent) return false;
    if (!hasMillivolts) return true;
    const millivoltsValid = node.battery_millivolts === null ||
      (Number.isInteger(node.battery_millivolts) && node.battery_millivolts >= 0 && node.battery_millivolts < 65535);
    const percentValid = node.battery_percent === null ||
      (Number.isInteger(node.battery_percent) && node.battery_percent >= 0 && node.battery_percent <= 100);
    return millivoltsValid && percentValid &&
      (node.battery_millivolts !== null || node.battery_percent === null);
  };
  const appliedRevisionPairIsValid = (node) => {
    const hasManifestRevision = Object.prototype.hasOwnProperty.call(node, "manifest_revision_applied");
    const hasAssignmentRevision = Object.prototype.hasOwnProperty.call(node, "assignment_revision_applied");
    if (hasManifestRevision !== hasAssignmentRevision) return false;
    if (!hasManifestRevision) return true;
    if (node.manifest_revision_applied === null && node.assignment_revision_applied === null) return true;
    return typeof node.manifest_revision_applied === "string" && /^[0-9a-f]{64}$/i.test(node.manifest_revision_applied) &&
      typeof node.assignment_revision_applied === "string" && /^[0-9a-f]{64}$/i.test(node.assignment_revision_applied);
  };
  if (revisionAliasConflict || nodes.length > 64 || nodes.some((node) => !Number.isInteger(Number(node.firmware_node_id)) || Number(node.firmware_node_id) < 1 || Number(node.firmware_node_id) > 4294967295 ||
      typeof node.boot_id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(node.boot_id) ||
      !Number.isInteger(Number(node.seq)) || Number(node.seq) < 0 || Number(node.seq) > 4294967295 ||
      !Number.isInteger(node.config_revision_applied) || node.config_revision_applied < 0 || node.config_revision_applied > 4294967295 ||
      !["OPERATIVO", "INACTIVO", "EN MANTENIMIENTO"].includes(node.effective_mode) ||
      !appliedRevisionPairIsValid(node) ||
      !batteryFieldsAreValid(node) ||
      (node.last_applied_command_id !== undefined && !UUID_PATTERN.test(String(node.last_applied_command_id))) ||
      (node.firmware_version !== undefined && (typeof node.firmware_version !== "string" || node.firmware_version.length > 64)))) {
    return res.status(400).json({ error: "nodes requiere firmware_node_id uint32, boot_id UUID, seq uint32, command_config_revision_applied uint32 (o el alias legacy config_revision_applied) y effective_mode válidos; firmware_version es opcional; batería requiere battery_millivolts y battery_percent juntos, y pueden ser null si no hay lectura válida" });
  }
  try {
    const [assignments] = await pool.query(`SELECT dispositivo_id, firmware_node_id FROM gateway_node_assignment WHERE gateway_id=? AND activo=1`, [req.gateway.id]);
    const assigned = new Map(assignments.map((row) => [Number(row.firmware_node_id), Number(row.dispositivo_id)]));
    if (nodes.some((node) => !assigned.has(Number(node.firmware_node_id)))) return res.status(403).json({ error: "El heartbeat incluye un nodo no asignado a este gateway" });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      if (reportsGatewayMac) {
        const [[gateway]] = await connection.query("SELECT mac_address FROM gateway WHERE id=? FOR UPDATE", [req.gateway.id]);
        if (!gateway) { await connection.rollback(); return res.status(404).json({ error: "El gateway autenticado ya no existe." }); }
        if (gateway.mac_address && gateway.mac_address !== reportedGatewayMac) {
          await connection.rollback();
          return res.status(409).json({ error: "La MAC reportada no coincide con la registrada. Revise la identidad física del gateway." });
        }
        const [duplicates] = await connection.query("SELECT id FROM gateway WHERE mac_address=? AND id<>? LIMIT 1", [reportedGatewayMac, req.gateway.id]);
        if (duplicates.length) { await connection.rollback(); return res.status(409).json({ error: "La MAC reportada ya está registrada en otro gateway." }); }
        await connection.query("UPDATE gateway SET mac_address=? WHERE id=?", [reportedGatewayMac, req.gateway.id]);
      }
      for (const node of nodes) {
        const firmwareNodeId = Number(node.firmware_node_id);
        const deviceId = assigned.get(firmwareNodeId);
        const [previous] = await connection.query(`SELECT boot_id,seq FROM gateway_node_presence WHERE gateway_id=? AND firmware_node_id=? FOR UPDATE`, [req.gateway.id, firmwareNodeId]);
        if (previous.length && previous[0].boot_id === node.boot_id && Number(node.seq) <= Number(previous[0].seq)) {
          await connection.rollback();
          return res.status(409).json({ error: "Heartbeat repetido o atrasado para este boot_id/seq; no se actualizó last_seen" });
        }
        if (Object.prototype.hasOwnProperty.call(node, "battery_millivolts")) {
          await connection.query(`UPDATE dispositivo
            SET ultimo_heartbeat_at=NOW(), ultima_comunicacion=NOW(), bateria_millivolts=?,
                bateria_porcentaje=?, bateria_actualizada_at=CASE
                  WHEN ? IS NULL AND ? IS NULL THEN NULL ELSE NOW() END
            WHERE id=?`, [node.battery_millivolts, node.battery_percent,
            node.battery_millivolts, node.battery_percent, deviceId]);
        } else {
          await connection.query("UPDATE dispositivo SET ultimo_heartbeat_at=NOW(), ultima_comunicacion=NOW() WHERE id=?", [deviceId]);
        }
        const hasAppliedRevisions = Object.prototype.hasOwnProperty.call(node, "manifest_revision_applied");
        const manifestRevisionApplied = typeof node.manifest_revision_applied === "string" ? node.manifest_revision_applied.toLowerCase() : null;
        const assignmentRevisionApplied = typeof node.assignment_revision_applied === "string" ? node.assignment_revision_applied.toLowerCase() : null;
        await connection.query(`INSERT INTO gateway_node_presence (gateway_id,firmware_node_id,dispositivo_id,boot_id,seq,firmware_version,config_revision_applied_u32,effective_mode,last_applied_command_id,manifest_revision_applied,assignment_revision_applied,recibido_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,NOW()) ON DUPLICATE KEY UPDATE dispositivo_id=VALUES(dispositivo_id),
          seq=IF(boot_id<>VALUES(boot_id),VALUES(seq),GREATEST(seq,VALUES(seq))), boot_id=VALUES(boot_id),
          firmware_version=COALESCE(VALUES(firmware_version),firmware_version),
          config_revision_applied_u32=VALUES(config_revision_applied_u32), effective_mode=VALUES(effective_mode),
          last_applied_command_id=COALESCE(VALUES(last_applied_command_id),last_applied_command_id),
          manifest_revision_applied=IF(?,VALUES(manifest_revision_applied),manifest_revision_applied),
          assignment_revision_applied=IF(?,VALUES(assignment_revision_applied),assignment_revision_applied), recibido_at=NOW()`,
        [req.gateway.id, firmwareNodeId, deviceId, node.boot_id, Number(node.seq), node.firmware_version || null,
          node.config_revision_applied, node.effective_mode, node.last_applied_command_id || null,
          manifestRevisionApplied, assignmentRevisionApplied, hasAppliedRevisions ? 1 : 0, hasAppliedRevisions ? 1 : 0]);
      }
      await connection.query(`INSERT INTO gateway_heartbeat (gateway_id, recibido_at) VALUES (?, NOW())
        ON DUPLICATE KEY UPDATE recibido_at=VALUES(recibido_at)`, [req.gateway.id]);
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
    return res.json({ schema_version: 1, accepted: true, received_at: new Date().toISOString() });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "La MAC reportada ya está registrada en otro gateway." });
    console.error("No fue posible registrar heartbeat:", error.message);
    return res.status(500).json({ error: "No fue posible registrar heartbeat" });
  }
});

// El intervalo se administra desde la interfaz de la red, fuera de Monitorin.
router.post(["/commands", "/v1/commands"], verificarToken, async (req, res) => {
  if (req.body.tipo === "CONFIGURAR_NODO") {
    return res.status(410).json({ error: "El intervalo de lectura se configura desde la interfaz de la red; Monitorin solo registra el valor reportado por el nodo." });
  }
  return res.status(400).json({ error: "Monitorin no admite comandos de configuración." });
});
// Consulta de compatibilidad para órdenes históricas.
router.get(["/commands/:id([0-9a-f-]{36})", "/v1/commands/:id([0-9a-f-]{36})"], verificarToken, async (req, res) => {
  try {
    await pool.query(`UPDATE gateway_command SET estado = 'SIN_CONFIRMACION', expired_at=NOW(), late_ack_expires_at=COALESCE(late_ack_expires_at,DATE_ADD(vence_at,INTERVAL ${COMMAND_LATE_ACK_WINDOW_SECONDS} SECOND))
      WHERE id = ? AND estado IN ('EN_COLA','ENTREGADO','RECIBIDO_GATEWAY','RECIBIDO_NODO') AND vence_at <= NOW()`, [req.params.id]);
    const [rows] = await pool.query("SELECT * FROM gateway_command WHERE id = ?", [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: "No se encontró el comando" });
    res.json(comandoPublico(rows[0]));
  } catch (error) {
    console.error("No fue posible consultar el comando:", error.message);
    res.status(500).json({ error: "No fue posible consultar la confirmación" });
  }
});

// Consulta de compatibilidad para órdenes históricas.
router.get("/v1/commands/:id([0-9a-f-]{36})/status", verificarGateway, async (req, res) => {
  try {
    await pool.query(`UPDATE gateway_command SET estado='SIN_CONFIRMACION', expired_at=COALESCE(expired_at,NOW()), late_ack_expires_at=COALESCE(late_ack_expires_at,DATE_ADD(vence_at,INTERVAL ${COMMAND_LATE_ACK_WINDOW_SECONDS} SECOND))
      WHERE id=? AND gateway_id=? AND estado IN ('EN_COLA','ENTREGADO','RECIBIDO_GATEWAY','RECIBIDO_NODO') AND vence_at<=NOW()`, [req.params.id, req.gateway.id]);
    const [rows] = await pool.query(`SELECT *, GREATEST(0,TIMESTAMPDIFF(SECOND,NOW(),vence_at)) AS ttl_remaining_seconds,
      GREATEST(0,TIMESTAMPDIFF(SECOND,NOW(),late_ack_expires_at)) AS late_ack_seconds_remaining,
      EXISTS (SELECT 1 FROM gateway_node_assignment a WHERE a.gateway_id=gateway_command.gateway_id
        AND a.dispositivo_id=gateway_command.dispositivo_id AND a.firmware_node_id=gateway_command.firmware_node_id AND a.activo=1) AS assignment_active
      FROM gateway_command WHERE id=? AND gateway_id=?`, [req.params.id, req.gateway.id]);
    if (!rows.length) return res.status(404).json({ error: "No se encontró el comando para este gateway" });
    return res.json(comandoPublico(rows[0]));
  } catch (error) {
    console.error("No fue posible revalidar el comando:", error.message);
    return res.status(500).json({ error: "No fue posible consultar el estado del comando" });
  }
});

// Cada lease autoriza como máximo una transmisión radio y expira en 30 s o antes del TTL.
router.post("/v1/commands/:id([0-9a-f-]{36})/lease", verificarGateway, async (req, res) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query(`UPDATE gateway_command SET estado='SIN_CONFIRMACION', expired_at=COALESCE(expired_at,NOW()), late_ack_expires_at=COALESCE(late_ack_expires_at,DATE_ADD(vence_at,INTERVAL ${COMMAND_LATE_ACK_WINDOW_SECONDS} SECOND))
      WHERE id=? AND gateway_id=? AND estado IN ('EN_COLA','ENTREGADO','RECIBIDO_GATEWAY','RECIBIDO_NODO') AND vence_at<=NOW()`, [req.params.id, req.gateway.id]);
    const [rows] = await connection.query(`SELECT *, GREATEST(0,TIMESTAMPDIFF(SECOND,NOW(),vence_at)) AS ttl_remaining_seconds,
      GREATEST(0,TIMESTAMPDIFF(SECOND,NOW(),delivery_lease_expires_at)) AS lease_remaining_seconds
      FROM gateway_command WHERE id=? AND gateway_id=? FOR UPDATE`, [req.params.id, req.gateway.id]);
    if (!rows.length) { await connection.rollback(); return res.status(404).json({ error: "No se encontró el comando para este gateway" }); }
    const command = rows[0];
    const [assignment] = await connection.query(`SELECT id FROM gateway_node_assignment WHERE gateway_id=? AND dispositivo_id=? AND firmware_node_id=? AND activo=1 FOR UPDATE`,
      [req.gateway.id, command.dispositivo_id, command.firmware_node_id]);
    if (!assignment.length) { await connection.rollback(); return res.status(409).json({ error: "La asignación nodo↔gateway fue revocada; no se autoriza transmisión", code: "assignment_revoked", delivery_authorized: false }); }
    if (!["RECIBIDO_GATEWAY", "RECIBIDO_NODO"].includes(command.estado) || Number(command.ttl_remaining_seconds) <= 0) {
      await connection.rollback(); return res.status(409).json({ error: "El comando no está activo para transmisión; consulta su estado antes de quitarlo de la cola", result_status: command.estado === "SIN_CONFIRMACION" ? "UNKNOWN" : command.estado });
    }
    if (command.delivery_lease_id && !command.delivery_lease_consumed_at && Number(command.lease_remaining_seconds) > 0) {
      await connection.commit();
      return res.json({ ...comandoPublico(command), delivery_authorized: false, lease_reused: true, lease_seconds_remaining: Number(command.lease_remaining_seconds) });
    }
    const leaseId = randomUUID();
    const leaseSeconds = Math.max(1, Math.min(30, Number(command.ttl_remaining_seconds)));
    await connection.query(`UPDATE gateway_command SET delivery_lease_id=?, delivery_lease_expires_at=DATE_ADD(NOW(),INTERVAL ? SECOND),
      delivery_lease_consumed_at=NULL WHERE id=? AND gateway_id=?`, [leaseId, leaseSeconds, req.params.id, req.gateway.id]);
    const [updated] = await connection.query(`SELECT *, GREATEST(0,TIMESTAMPDIFF(SECOND,NOW(),vence_at)) AS ttl_remaining_seconds,
      GREATEST(0,TIMESTAMPDIFF(SECOND,NOW(),delivery_lease_expires_at)) AS lease_remaining_seconds
      FROM gateway_command WHERE id=? AND gateway_id=?`, [req.params.id, req.gateway.id]);
    await connection.commit();
    return res.json({ ...comandoPublico(updated[0]), delivery_authorized: false, lease_seconds_remaining: Number(updated[0].lease_remaining_seconds) });
  } catch (error) {
    await connection.rollback();
    console.error("No fue posible crear lease de entrega:", error.message);
    return res.status(500).json({ error: "No fue posible autorizar un intento de entrega" });
  } finally { connection.release(); }
});

// Consumir el lease antes de radio; un token consumido no autoriza segundo envío.
router.post("/v1/commands/:id([0-9a-f-]{36})/dispatch", verificarGateway, async (req, res) => {
  const leaseId = typeof req.body.delivery_lease_id === "string" ? req.body.delivery_lease_id : "";
  if (!UUID_PATTERN.test(leaseId)) return res.status(400).json({ error: "delivery_lease_id UUID es obligatorio" });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query(`UPDATE gateway_command SET estado='SIN_CONFIRMACION', expired_at=COALESCE(expired_at,NOW()), late_ack_expires_at=COALESCE(late_ack_expires_at,DATE_ADD(vence_at,INTERVAL ${COMMAND_LATE_ACK_WINDOW_SECONDS} SECOND))
      WHERE id=? AND gateway_id=? AND estado IN ('EN_COLA','ENTREGADO','RECIBIDO_GATEWAY','RECIBIDO_NODO') AND vence_at<=NOW()`, [req.params.id, req.gateway.id]);
    const [rows] = await connection.query(`SELECT *, GREATEST(0,TIMESTAMPDIFF(SECOND,NOW(),vence_at)) AS ttl_remaining_seconds
      FROM gateway_command WHERE id=? AND gateway_id=? FOR UPDATE`, [req.params.id, req.gateway.id]);
    if (!rows.length) { await connection.rollback(); return res.status(404).json({ error: "No se encontró el comando para este gateway" }); }
    const command = rows[0];
    const [assignment] = await connection.query(`SELECT id FROM gateway_node_assignment WHERE gateway_id=? AND dispositivo_id=? AND firmware_node_id=? AND activo=1 FOR UPDATE`,
      [req.gateway.id, command.dispositivo_id, command.firmware_node_id]);
    if (!assignment.length) { await connection.rollback(); return res.status(409).json({ error: "La asignación nodo↔gateway fue revocada; no se autoriza transmisión", code: "assignment_revoked", delivery_authorized: false }); }
    if (!["RECIBIDO_GATEWAY", "RECIBIDO_NODO"].includes(command.estado) || Number(command.ttl_remaining_seconds) <= 0 ||
        command.delivery_lease_id !== leaseId || command.delivery_lease_consumed_at || new Date(command.delivery_lease_expires_at).getTime() <= Date.now()) {
      await connection.rollback(); return res.status(409).json({ error: "Lease expirado, consumido o comando ya no activo; revalida antes de retransmitir" });
    }
    await connection.query(`UPDATE gateway_command SET delivery_lease_consumed_at=NOW(), delivery_attempts=delivery_attempts+1,
      attempts_radio=attempts_radio+1, last_attempt_at=NOW() WHERE id=? AND gateway_id=?`, [req.params.id, req.gateway.id]);
    const [updated] = await connection.query(`SELECT *, GREATEST(0,TIMESTAMPDIFF(SECOND,NOW(),vence_at)) AS ttl_remaining_seconds,
      GREATEST(0,TIMESTAMPDIFF(SECOND,NOW(),delivery_lease_expires_at)) AS lease_remaining_seconds
      FROM gateway_command WHERE id=? AND gateway_id=?`, [req.params.id, req.gateway.id]);
    await connection.commit();
    return res.json({ ...comandoPublico(updated[0]), delivery_authorized: true, radio_send_budget: 1,
      lease_seconds_remaining: Number(updated[0].lease_remaining_seconds) });
  } catch (error) {
    await connection.rollback();
    console.error("No fue posible consumir lease de entrega:", error.message);
    return res.status(500).json({ error: "No fue posible consumir lease de entrega" });
  } finally { connection.release(); }
});

// La cola se puede consultar varias veces; attempts_gateway cuenta solo la primera recepción.
router.get(["/queue/pending", "/v1/commands/pending"], verificarGateway, async (req, res) => {
  const limit = Math.min(25, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query(`UPDATE gateway_command SET estado='CANCELADO', respondido_at=NOW(),
      respuesta='Cancelado: el intervalo se administra desde la interfaz de la red.'
      WHERE gateway_id=? AND tipo='CONFIGURAR_NODO' AND estado IN ('EN_COLA','ENTREGADO','RECIBIDO_GATEWAY','RECIBIDO_NODO')`, [req.gateway.id]);
    await connection.query(`UPDATE gateway_command SET estado='SIN_CONFIRMACION', expired_at=NOW(), late_ack_expires_at=COALESCE(late_ack_expires_at,DATE_ADD(vence_at,INTERVAL ${COMMAND_LATE_ACK_WINDOW_SECONDS} SECOND)) WHERE estado IN ('EN_COLA','ENTREGADO','RECIBIDO_GATEWAY','RECIBIDO_NODO') AND vence_at <= NOW()`);
    const [rows] = await connection.query(`SELECT c.*, GREATEST(0,TIMESTAMPDIFF(SECOND,NOW(),c.vence_at)) AS ttl_remaining_seconds FROM gateway_command c
      JOIN gateway_node_assignment a ON a.gateway_id=c.gateway_id AND a.dispositivo_id=c.dispositivo_id
        AND a.firmware_node_id=c.firmware_node_id AND a.activo=1
      WHERE c.gateway_id=? AND c.estado IN ('EN_COLA','ENTREGADO','RECIBIDO_GATEWAY','RECIBIDO_NODO') AND c.vence_at > NOW()
        AND c.config_revision_target_u32 IS NOT NULL ORDER BY c.creado_at LIMIT ? FOR UPDATE SKIP LOCKED`, [req.gateway.id, limit]);
    if (rows.length) {
      await connection.query(`UPDATE gateway_command SET
        attempts_gateway=attempts_gateway+IF(estado='EN_COLA',1,0), last_attempt_at=NOW(),
        entregado_at=COALESCE(entregado_at,NOW()), gateway_received_at=COALESCE(gateway_received_at,NOW()),
        estado=IF(estado='EN_COLA','RECIBIDO_GATEWAY',estado) WHERE id IN (?)`, [rows.map((row) => row.id)]);
    }
    const [updatedRows] = rows.length ? await connection.query("SELECT * FROM gateway_command WHERE id IN (?)", [rows.map((row) => row.id)]) : [[]];
    await connection.commit();
    res.json(updatedRows.map(comandoPublico));
  } catch (error) {
    await connection.rollback();
    console.error("No fue posible entregar comandos al gateway:", error.message);
    res.status(500).json({ error: "No fue posible consultar la cola" });
  } finally {
    connection.release();
  }
});

router.post(["/queue/:id/ack", "/v1/commands/:id/ack"], verificarGateway, async (req, res) => {
  const ackBody = { ...req.body,
    config_revision_expected: req.body.command_config_revision_expected ?? req.body.config_revision_expected,
    config_revision_applied: req.body.command_config_revision_applied ?? req.body.config_revision_applied,
  };
  const { firmware_node_id, boot_id, seq, message, config_revision_expected, config_revision_applied } = ackBody;
  const validation = validateGatewayCommandAck(req.body);
  const stage = validation.stage;
  if (!validation.valid) {
    return res.status(400).json({ error: validation.error });
  }
  const canonicalBootId = typeof boot_id === "string" ? boot_id.toLowerCase() : boot_id;
  try {
    const [command] = await pool.query(`SELECT *, GREATEST(0,TIMESTAMPDIFF(SECOND,NOW(),late_ack_expires_at)) AS late_ack_seconds_remaining
      FROM gateway_command WHERE id=? AND gateway_id=?`, [req.params.id, req.gateway.id]);
    if (!command.length) return res.status(404).json({ error: "No se encontró el comando para este gateway" });
    const expectedRevision = command[0].config_revision_expected_u32;
    if (Number(command[0].firmware_node_id) !== Number(firmware_node_id) || Number(expectedRevision) !== config_revision_expected ||
        (stage === "APPLIED" && Number(command[0].config_revision_target_u32) !== config_revision_applied)) {
      return res.status(409).json({ error: "El ACK corresponde a otro nodo o revisión de configuración" });
    }
    if (stage === "RECEIVED") {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const [locked] = await connection.query(`SELECT estado, ack_stage, vence_at, (vence_at > NOW()) AS not_expired FROM gateway_command
          WHERE id=? AND gateway_id=? AND firmware_node_id=? FOR UPDATE`,
        [req.params.id, req.gateway.id, Number(firmware_node_id)]);
        if (!locked.length) {
          await connection.rollback();
          return res.status(404).json({ error: "No se encontró el comando para este gateway" });
        }
        const [receipt] = await connection.query(`INSERT IGNORE INTO gateway_command_ack_dedupe
          (command_id, firmware_node_id, boot_id, seq, ack_stage) VALUES (?, ?, ?, ?, 'RECEIVED')`,
        [req.params.id, Number(firmware_node_id), canonicalBootId, Number(seq)]);
        if (!receipt.affectedRows) {
          await connection.commit();
          return res.json({ id: req.params.id, estado: locked[0].estado, ack_stage: locked[0].ack_stage, duplicada: true });
        }
        if (!["RECIBIDO_GATEWAY", "RECIBIDO_NODO", "ENTREGADO"].includes(locked[0].estado) || !Number(locked[0].not_expired)) {
          await connection.rollback();
          return res.status(409).json({ error: "El comando no está entregado o venció antes del ACK" });
        }
        await connection.query(`UPDATE gateway_command SET estado='RECIBIDO_NODO', ack_stage='RECEIVED',
          node_received_at=COALESCE(node_received_at,NOW()), last_boot_id=?, last_seq=?
          WHERE id=? AND gateway_id=? AND firmware_node_id=?`,
        [canonicalBootId, Number(seq), req.params.id, req.gateway.id, Number(firmware_node_id)]);
        await connection.commit();
        return res.json({ id: req.params.id, estado: "RECIBIDO_NODO", ack_stage: "RECEIVED" });
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    }
    if (stage === "NO_CONFIRMATION_UNKNOWN") {
      await pool.query(`UPDATE gateway_command SET estado='SIN_CONFIRMACION', expired_at=COALESCE(expired_at,NOW()), late_ack_expires_at=COALESCE(late_ack_expires_at,DATE_ADD(vence_at,INTERVAL ${COMMAND_LATE_ACK_WINDOW_SECONDS} SECOND))
        WHERE id=? AND gateway_id=? AND firmware_node_id=? AND estado IN ('EN_COLA','ENTREGADO','RECIBIDO_GATEWAY','RECIBIDO_NODO') AND vence_at<=NOW()`,
      [req.params.id, req.gateway.id, Number(firmware_node_id)]);
      const [current] = await pool.query("SELECT *, GREATEST(0,TIMESTAMPDIFF(SECOND,NOW(),late_ack_expires_at)) AS late_ack_seconds_remaining FROM gateway_command WHERE id=? AND gateway_id=? AND firmware_node_id=?", [req.params.id, req.gateway.id, Number(firmware_node_id)]);
      if (!current.length) return res.status(404).json({ error: "No se encontró el comando" });
      if (current[0].estado !== "SIN_CONFIRMACION") return res.status(409).json({ error: "El servidor todavía considera el comando activo; no retire su copia local", estado: current[0].estado });
      if (current[0].ack_stage === "UNKNOWN_CONFIRMED") return res.json(comandoPublico(current[0]));
      await pool.query(`UPDATE gateway_command SET ack_stage='UNKNOWN_CONFIRMED', gateway_unknown_ack_at=NOW(),
        last_boot_id=COALESCE(?,last_boot_id), last_seq=COALESCE(?,last_seq)
        WHERE id=? AND gateway_id=? AND firmware_node_id=? AND estado='SIN_CONFIRMACION'`,
        [canonicalBootId ?? null, seq === undefined || seq === null ? null : Number(seq), req.params.id, req.gateway.id, Number(firmware_node_id)]);
      const [confirmed] = await pool.query("SELECT * FROM gateway_command WHERE id=? AND gateway_id=?", [req.params.id, req.gateway.id]);
      return res.json(comandoPublico(confirmed[0]));
    }
    if (stage === "APPLIED" || stage === "REJECTED") {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        await connection.query(`UPDATE gateway_command SET estado='SIN_CONFIRMACION', expired_at=COALESCE(expired_at,NOW()),
          late_ack_expires_at=COALESCE(late_ack_expires_at,DATE_ADD(vence_at,INTERVAL ${COMMAND_LATE_ACK_WINDOW_SECONDS} SECOND))
          WHERE id=? AND gateway_id=? AND estado IN ('EN_COLA','ENTREGADO','RECIBIDO_GATEWAY','RECIBIDO_NODO') AND vence_at<=NOW()`,
        [req.params.id, req.gateway.id]);
        const [lockedRows] = await connection.query(`SELECT *, GREATEST(0,TIMESTAMPDIFF(SECOND,NOW(),vence_at)) AS ttl_remaining_seconds,
          GREATEST(0,TIMESTAMPDIFF(SECOND,NOW(),late_ack_expires_at)) AS late_ack_seconds_remaining
          FROM gateway_command WHERE id=? AND gateway_id=? FOR UPDATE`, [req.params.id, req.gateway.id]);
        if (!lockedRows.length) {
          await connection.rollback();
          return res.status(404).json({ error: "No se encontró el comando para este gateway" });
        }
        const locked = lockedRows[0];
        const terminalEstado = stage === "APPLIED" ? "APLICADO_NODO" : "RECHAZADO_NODO";
        if (Number(locked.firmware_node_id) !== Number(firmware_node_id) ||
            Number(locked.config_revision_expected_u32) !== config_revision_expected ||
            (stage === "APPLIED" && Number(locked.config_revision_target_u32) !== config_revision_applied)) {
          await connection.rollback();
          return res.status(409).json({ error: "El ACK corresponde a otro nodo o revisión de configuración" });
        }

        const [seenRows] = await connection.query(`SELECT ack_stage FROM gateway_command_ack_dedupe
          WHERE command_id=? AND firmware_node_id=? AND boot_id=? AND seq=? AND ack_stage=?`,
        [req.params.id, Number(firmware_node_id), canonicalBootId, Number(seq), stage]);
        const sameTerminalAck = locked.estado === terminalEstado && locked.ack_stage === stage &&
          String(locked.last_boot_id || "").toLowerCase() === String(canonicalBootId || "").toLowerCase() && Number(locked.last_seq) === Number(seq) &&
          (locked.respuesta || null) === (message?.trim() || null) &&
          (stage !== "APPLIED" || Number(locked.applied_config_revision_u32) === config_revision_applied);
        if (seenRows.length || ["APLICADO_NODO", "RECHAZADO_NODO"].includes(locked.estado)) {
          if (sameTerminalAck) {
            if (!seenRows.length) {
              await connection.query(`INSERT IGNORE INTO gateway_command_ack_dedupe
                (command_id, firmware_node_id, boot_id, seq, ack_stage) VALUES (?, ?, ?, ?, ?)`,
              [req.params.id, Number(firmware_node_id), canonicalBootId, Number(seq), stage]);
            }
            await connection.commit();
            return res.json({ id: req.params.id, estado: locked.estado, ack_stage: locked.ack_stage, duplicada: true,
              applied_config_revision: locked.applied_config_revision_u32 === null ? null : Number(locked.applied_config_revision_u32) });
          }
          await connection.rollback();
          return res.status(409).json({ error: "El comando ya tiene un ACK terminal distinto o la correlación no coincide", estado: locked.estado, ack_stage: locked.ack_stage });
        }

        const activeBeforeExpiry = ["RECIBIDO_NODO", "RECIBIDO_GATEWAY", "ENTREGADO"].includes(locked.estado) && Number(locked.ttl_remaining_seconds) > 0;
        const lateAckWindowOpen = locked.estado === "SIN_CONFIRMACION" && Number(locked.late_ack_seconds_remaining) > 0;
        const dispatchAuthorized = Number(locked.delivery_attempts) > 0 || Number(locked.attempts_radio) > 0 || Boolean(locked.delivery_lease_consumed_at);
        const receiptProof = locked.estado === "RECIBIDO_NODO";
        if (!(activeBeforeExpiry && (receiptProof || dispatchAuthorized)) && !(lateAckWindowOpen && dispatchAuthorized)) {
          await connection.rollback();
          if (locked.estado === "SIN_CONFIRMACION" && !Number(locked.late_ack_seconds_remaining)) {
            return res.status(410).json({ command_id: req.params.id, result_status: "UNKNOWN", estado: "SIN_CONFIRMACION",
              late_ack_window_expired: true, gateway_queue_terminal: true, remove_reported: true });
          }
          return res.status(409).json({ error: "ACK terminal requiere una recepción del nodo o un dispatch autorizado vigente; revise el estado y el TTL", estado: locked.estado, delivery_attempts: Number(locked.delivery_attempts || 0) });
        }

        const [insertedAck] = await connection.query(`INSERT IGNORE INTO gateway_command_ack_dedupe
          (command_id, firmware_node_id, boot_id, seq, ack_stage) VALUES (?, ?, ?, ?, ?)`,
        [req.params.id, Number(firmware_node_id), canonicalBootId, Number(seq), stage]);
        if (!insertedAck.affectedRows) {
          await connection.rollback();
          return res.status(409).json({ error: "La identidad de ACK ya existe con otro resultado" });
        }
        const [updated] = await connection.query(`UPDATE gateway_command SET estado=?, ack_stage=?, respuesta=?, respondido_at=NOW(),
          node_completed_at=NOW(), last_boot_id=?, last_seq=?, applied_config_revision_u32=?
          WHERE id=? AND gateway_id=? AND firmware_node_id=? AND estado=?`,
        [terminalEstado, stage, message?.trim() || null, canonicalBootId, Number(seq), config_revision_applied ?? null,
          req.params.id, req.gateway.id, Number(firmware_node_id), locked.estado]);
        if (!updated.affectedRows) {
          await connection.rollback();
          return res.status(409).json({ error: "El estado del comando cambió antes de confirmar el ACK terminal" });
        }
        await connection.commit();
        return res.json({ id: req.params.id, estado: terminalEstado, ack_stage: stage,
          applied_config_revision: config_revision_applied ?? null });
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    }
  } catch (error) {
    console.error("No fue posible guardar la confirmación del gateway:", error.message);
    res.status(500).json({ error: "No fue posible registrar la respuesta" });
  }
});

export default router;
