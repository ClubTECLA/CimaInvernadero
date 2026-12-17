import { createHash } from "node:crypto";
import { buildGatewayManifestSnapshot } from "./gatewayRevisions.js";

// Cuántas copias del manifiesto se conservan por gateway además de las que siguen en uso.
export const MANIFEST_SNAPSHOTS_TO_KEEP = 30;

const ESTADO_TEXTO = {
  OPERATIVO: "Operativo",
  ACTIVO: "Operativo",
  INACTIVO: "Inactivo",
  "EN MANTENIMIENTO": "En mantenimiento",
  RETIRADO: "Retirado",
  FALLANDO: "Sin respuesta reciente",
};

function textoEstado(valor) {
  return ESTADO_TEXTO[String(valor || "").toUpperCase()] || (valor ? String(valor) : "sin estado");
}

function textoAlimentacion(valor) {
  return valor === "CORRIENTE_DIRECTA" ? "corriente directa" : valor === "BATERIA" ? "batería" : "sin definir";
}

function textoSegundos(valor) {
  return valor === null || valor === undefined ? "sin dato" : `${Number(valor)} s`;
}

function etiquetaSensor(sensor) {
  return sensor?.sensor_firmware_id ? `${sensor.sensor_firmware_id}` : `#${sensor?.sensor_id}`;
}

export function hashSnapshot(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

// Debe coincidir con calculateGatewayAssignmentRevision y GET /v1/manifest.
export function assignmentSnapshotFromManifest(snapshot) {
  return snapshot.map((node) => ({
    nodo_id: node.nodo_id,
    firmware_node_id: node.firmware_node_id,
    mac_address: node.mac_address,
    sensores: (node.sensores || []).map((sensor) => ({
      sensor_id: sensor.sensor_id,
      sensor_firmware_id: sensor.sensor_firmware_id,
    })),
  }));
}

/**
 * Compara dos copias del manifiesto y describe, por nodo, lo que cambió.
 * `before` es lo que ya confirmó el gateway o el nodo; `after` es lo deseado.
 */
export function describeManifestChanges(before, after) {
  const changes = [];
  const beforeNodes = new Map((before || []).map((node) => [Number(node.nodo_id), node]));
  const afterNodes = new Map((after || []).map((node) => [Number(node.nodo_id), node]));

  for (const [nodoId, next] of afterNodes) {
    const prev = beforeNodes.get(nodoId);
    if (!prev) {
      changes.push({ nodo_id: nodoId, sensor_id: null, campo: "vinculo", antes: null, despues: "vinculado",
        texto: "Vincular este nodo al gateway" });
      continue;
    }
    if (Number(prev.firmware_node_id) !== Number(next.firmware_node_id) || (prev.mac_address || null) !== (next.mac_address || null)) {
      changes.push({ nodo_id: nodoId, sensor_id: null, campo: "identidad", antes: null, despues: null,
        texto: "Identidad del nodo (ID de firmware o MAC)" });
    }
    if (prev.estado_administrativo !== next.estado_administrativo) {
      changes.push({ nodo_id: nodoId, sensor_id: null, campo: "estado_nodo",
        antes: prev.estado_administrativo, despues: next.estado_administrativo,
        texto: `Estado del nodo: ${textoEstado(prev.estado_administrativo)} → ${textoEstado(next.estado_administrativo)}` });
    }
    if (Number(prev.intervalo_lectura_segundos) !== Number(next.intervalo_lectura_segundos)) {
      changes.push({ nodo_id: nodoId, sensor_id: null, campo: "intervalo_lectura",
        antes: prev.intervalo_lectura_segundos, despues: next.intervalo_lectura_segundos,
        texto: `Intervalo de lectura: ${textoSegundos(prev.intervalo_lectura_segundos)} → ${textoSegundos(next.intervalo_lectura_segundos)}` });
    }
    // Las copias guardadas antes de enviar la alimentación no la traen: sin dato no hay cambio que mostrar.
    if (prev.tipo_alimentacion !== undefined && prev.tipo_alimentacion !== next.tipo_alimentacion) {
      changes.push({ nodo_id: nodoId, sensor_id: null, campo: "alimentacion",
        antes: prev.tipo_alimentacion, despues: next.tipo_alimentacion,
        texto: `Alimentación: ${textoAlimentacion(prev.tipo_alimentacion)} → ${textoAlimentacion(next.tipo_alimentacion)}` });
    }
    if (Number(prev.management_poll_interval_seconds) !== Number(next.management_poll_interval_seconds)) {
      changes.push({ nodo_id: nodoId, sensor_id: null, campo: "consulta_gestion",
        antes: prev.management_poll_interval_seconds, despues: next.management_poll_interval_seconds,
        texto: `Consulta de gestión: ${textoSegundos(prev.management_poll_interval_seconds)} → ${textoSegundos(next.management_poll_interval_seconds)}` });
    }

    const prevSensors = new Map((prev.sensores || []).map((sensor) => [Number(sensor.sensor_id), sensor]));
    const nextSensors = new Map((next.sensores || []).map((sensor) => [Number(sensor.sensor_id), sensor]));
    for (const [sensorId, sensor] of nextSensors) {
      const old = prevSensors.get(sensorId);
      if (!old) {
        changes.push({ nodo_id: nodoId, sensor_id: sensorId, campo: "sensor_asignado", antes: null, despues: sensor.estado_administrativo,
          texto: `Asignar sensor ${etiquetaSensor(sensor)} (${textoEstado(sensor.estado_administrativo)})` });
        continue;
      }
      if (old.sensor_firmware_id !== sensor.sensor_firmware_id) {
        changes.push({ nodo_id: nodoId, sensor_id: sensorId, campo: "sensor_id_firmware",
          antes: old.sensor_firmware_id, despues: sensor.sensor_firmware_id,
          texto: `Sensor ${etiquetaSensor(old)}: ID de firmware → ${sensor.sensor_firmware_id}` });
      }
      if (old.estado_administrativo !== sensor.estado_administrativo) {
        changes.push({ nodo_id: nodoId, sensor_id: sensorId, campo: "estado_sensor",
          antes: old.estado_administrativo, despues: sensor.estado_administrativo,
          texto: `Sensor ${etiquetaSensor(sensor)}: ${textoEstado(old.estado_administrativo)} → ${textoEstado(sensor.estado_administrativo)}` });
      }
      if (JSON.stringify(old.mediciones || []) !== JSON.stringify(sensor.mediciones || [])) {
        changes.push({ nodo_id: nodoId, sensor_id: sensorId, campo: "mediciones", antes: null, despues: null,
          texto: `Sensor ${etiquetaSensor(sensor)}: mediciones, límites o calibración` });
      }
    }
    for (const [sensorId, sensor] of prevSensors) {
      if (!nextSensors.has(sensorId)) {
        changes.push({ nodo_id: nodoId, sensor_id: sensorId, campo: "sensor_retirado", antes: sensor.estado_administrativo, despues: null,
          texto: `Quitar sensor ${etiquetaSensor(sensor)} del nodo` });
      }
    }
  }
  return changes;
}

async function storeSnapshot(connection, gatewayId, manifestRevision, assignmentRevision, snapshot) {
  const [result] = await connection.query(`INSERT IGNORE INTO gateway_manifest_snapshot
    (gateway_id,manifest_revision,assignment_revision,snapshot_json,created_at) VALUES (?,?,?,?,NOW())`,
  [gatewayId, manifestRevision, assignmentRevision, JSON.stringify(snapshot)]);
  return Number(result?.affectedRows || 0) > 0;
}

async function pruneSnapshots(connection, gatewayId) {
  await connection.query(`DELETE s FROM gateway_manifest_snapshot s
    LEFT JOIN (SELECT manifest_revision FROM (
      SELECT manifest_revision FROM gateway_manifest_snapshot WHERE gateway_id=? ORDER BY created_at DESC LIMIT ?
    ) recientes) keep_recent ON keep_recent.manifest_revision=s.manifest_revision
    LEFT JOIN gateway_manifest_receipt r ON r.gateway_id=s.gateway_id AND r.manifest_revision_received=s.manifest_revision
    LEFT JOIN (SELECT DISTINCT gateway_id, manifest_revision_applied FROM gateway_node_presence WHERE gateway_id=?) p
      ON p.gateway_id=s.gateway_id AND p.manifest_revision_applied=s.manifest_revision
    WHERE s.gateway_id=? AND keep_recent.manifest_revision IS NULL AND r.gateway_id IS NULL AND p.gateway_id IS NULL`,
  [gatewayId, MANIFEST_SNAPSHOTS_TO_KEEP, gatewayId, gatewayId]);
}

// Guarda la copia exacta del manifiesto que se publica o que se desea, para poder explicar
// después qué cambió respecto de lo que confirmó el gateway o el nodo.
export async function rememberManifestSnapshot(connection, gatewayId, snapshot, revisions = {}) {
  const manifestRevision = revisions.manifestRevision || hashSnapshot(snapshot);
  const assignmentRevision = revisions.assignmentRevision || hashSnapshot(assignmentSnapshotFromManifest(snapshot));
  const inserted = await storeSnapshot(connection, gatewayId, manifestRevision, assignmentRevision, snapshot);
  if (inserted) await pruneSnapshots(connection, gatewayId);
  return { manifestRevision, assignmentRevision };
}

function parseSnapshot(text) {
  try { return JSON.parse(text); } catch { return null; }
}

function addSeconds(date, seconds) {
  if (!date || seconds === null || seconds === undefined) return null;
  const base = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(base.getTime())) return null;
  return new Date(base.getTime() + Number(seconds) * 1000);
}

/**
 * Estado de sincronización de cada nodo vinculado a un gateway:
 * cambio guardado en la web → recibido por el gateway → aplicado por el nodo.
 */
export async function computeGatewayConfigSync(connection, gatewayId) {
  const desiredSnapshot = await buildGatewayManifestSnapshot(connection, gatewayId);
  const { manifestRevision, assignmentRevision } = await rememberManifestSnapshot(connection, gatewayId, desiredSnapshot);

  const [[desiredRow]] = await connection.query(`SELECT created_at FROM gateway_manifest_snapshot
    WHERE gateway_id=? AND manifest_revision=?`, [gatewayId, manifestRevision]);
  const [[receipt]] = await connection.query(`SELECT manifest_revision_received,assignment_revision_received,recibido_at
    FROM gateway_manifest_receipt WHERE gateway_id=?`, [gatewayId]);
  const [[heartbeat]] = await connection.query("SELECT recibido_at FROM gateway_heartbeat WHERE gateway_id=?", [gatewayId]);
  const [presence] = await connection.query(`SELECT a.dispositivo_id AS nodo_id,
      p.manifest_revision_applied,p.assignment_revision_applied,p.recibido_at
    FROM gateway_node_assignment a
    LEFT JOIN gateway_node_presence p ON p.gateway_id=a.gateway_id AND p.firmware_node_id=a.firmware_node_id
    WHERE a.gateway_id=? AND a.activo=1`, [gatewayId]);

  const wanted = new Set();
  if (receipt?.manifest_revision_received) wanted.add(receipt.manifest_revision_received);
  for (const row of presence) if (row.manifest_revision_applied) wanted.add(row.manifest_revision_applied);
  const snapshots = new Map();
  if (wanted.size) {
    const [rows] = await connection.query(`SELECT manifest_revision,snapshot_json FROM gateway_manifest_snapshot
      WHERE gateway_id=? AND manifest_revision IN (?)`, [gatewayId, [...wanted]]);
    for (const row of rows) snapshots.set(row.manifest_revision, parseSnapshot(row.snapshot_json));
  }
  const diffCache = new Map();
  const changesFrom = (revision) => {
    if (!revision) return null;
    if (revision === manifestRevision) return [];
    if (!diffCache.has(revision)) {
      const previous = snapshots.get(revision);
      diffCache.set(revision, previous ? describeManifestChanges(previous, desiredSnapshot) : null);
    }
    return diffCache.get(revision);
  };

  const gatewayCurrent = Boolean(receipt) && receipt.manifest_revision_received === manifestRevision &&
    receipt.assignment_revision_received === assignmentRevision;
  const gatewayStatus = !receipt ? "UNKNOWN" : gatewayCurrent ? "CURRENT" : "OUT_OF_DATE";
  const gatewayChanges = gatewayCurrent ? [] : changesFrom(receipt?.manifest_revision_received);

  const nodes = new Map();
  for (const node of desiredSnapshot) {
    const nodoId = Number(node.nodo_id);
    const row = presence.find((item) => Number(item.nodo_id) === nodoId) || {};
    const hasApplied = Boolean(row.manifest_revision_applied && row.assignment_revision_applied);
    const nodeCurrent = hasApplied && row.manifest_revision_applied === manifestRevision &&
      row.assignment_revision_applied === assignmentRevision;
    const nodeStatus = !hasApplied ? "UNKNOWN" : nodeCurrent ? "CURRENT" : "OUT_OF_DATE";
    const allNodeChanges = nodeCurrent ? [] : changesFrom(row.manifest_revision_applied);
    const nodeChanges = allNodeChanges === null ? null : allNodeChanges.filter((change) => change.nodo_id === nodoId);
    const ownGatewayChanges = gatewayChanges === null || gatewayChanges === undefined ? gatewayChanges
      : gatewayChanges.filter((change) => change.nodo_id === nodoId);
    // Los sensores y el estado del nodo los aplica el gateway (decide qué pedir y qué publicar);
    // el nodo solo ejecuta lo que se le pide. Por eso la confirmación que cuenta es la del gateway.
    // Si el gateway tiene una versión anterior pero sin cambios para este nodo, este nodo ya está al día.
    const gatewayCurrentForNode = gatewayStatus === "CURRENT" ||
      (Boolean(receipt) && Array.isArray(ownGatewayChanges) && ownGatewayChanges.length === 0);
    const resumen = gatewayCurrentForNode ? "AL_DIA" : "PENDIENTE_GATEWAY";
    nodes.set(nodoId, {
      nodo_id: nodoId,
      gateway_id: Number(gatewayId),
      resumen,
      manifest_revision_desired: manifestRevision,
      assignment_revision_desired: assignmentRevision,
      cambio_detectado_at: desiredRow?.created_at || null,
      // Hoy no hay actuadores en el manifiesto: ningún cambio necesita confirmación del nodo.
      confirmacion_nodo_requerida: false,
      gateway: {
        estado: gatewayCurrentForNode ? "CURRENT" : gatewayStatus,
        version_gateway: gatewayStatus,
        confirmado_at: receipt?.recibido_at || null,
        ultimo_contacto_at: heartbeat?.recibido_at || null,
        pendientes: gatewayCurrentForNode ? [] : ownGatewayChanges ?? null,
      },
      nodo: {
        estado: nodeStatus,
        ultimo_reporte_at: row.recibido_at || null,
        proxima_consulta_estimada_at: addSeconds(row.recibido_at, node.management_poll_interval_seconds),
        consulta_gestion_segundos: node.management_poll_interval_seconds === null ? null : Number(node.management_poll_interval_seconds),
        pendientes: nodeStatus === "CURRENT" ? [] : nodeChanges,
        // El hash es del gateway completo: un cambio en otro nodo también deja a este como desactualizado.
        solo_otros_nodos: nodeStatus === "OUT_OF_DATE" && Array.isArray(nodeChanges) && nodeChanges.length === 0,
      },
    });
  }
  return { gateway_id: Number(gatewayId), manifest_revision_desired: manifestRevision,
    assignment_revision_desired: assignmentRevision, gateway_status: gatewayStatus,
    gateway_confirmado_at: receipt?.recibido_at || null, gateway_ultimo_contacto_at: heartbeat?.recibido_at || null, nodes };
}
