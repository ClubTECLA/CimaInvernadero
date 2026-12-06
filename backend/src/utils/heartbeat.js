export function parseHeartbeatGraceSeconds(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(30, Math.min(3600, parsed)) : 120;
}

export function heartbeatThresholdSeconds(intervalSeconds, graceSeconds = 120) {
  const interval = Number(intervalSeconds);
  const expectedInterval = Number.isFinite(interval) && interval > 0 ? interval : 600;
  return Math.ceil(expectedInterval * 2 + parseHeartbeatGraceSeconds(graceSeconds));
}

function parseCommunicationTimestamp(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  if (typeof value !== "string" || !value.trim()) return NaN;
  const valueTrimmed = value.trim();
  const isoValue = valueTrimmed.includes("T") ? valueTrimmed : valueTrimmed.replace(" ", "T");
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(isoValue);
  return Date.parse(hasTimezone ? isoValue : `${isoValue}Z`);
}

export function deriveCommunicationStatus({ lastHeartbeatAt, legacyLastCommunication, now = Date.now(), intervalSeconds, graceSeconds = 120 }) {
  const heartbeat = parseCommunicationTimestamp(lastHeartbeatAt);
  const legacy = parseCommunicationTimestamp(legacyLastCommunication);
  const timestamp = Number.isFinite(heartbeat) ? heartbeat : legacy;
  const source = Number.isFinite(heartbeat) ? "HEARTBEAT" : Number.isFinite(legacy) ? "LEGACY_TELEMETRY_COMPAT" : "NONE";
  if (!Number.isFinite(timestamp)) return { status: "SIN_COMUNICACION", source, threshold_seconds: heartbeatThresholdSeconds(intervalSeconds, graceSeconds) };
  const ageSeconds = Math.max(0, (Number(now) - timestamp) / 1000);
  return {
    status: ageSeconds >= heartbeatThresholdSeconds(intervalSeconds, graceSeconds) ? "ATRASADO" : "RECIBIENDO",
    source,
    threshold_seconds: heartbeatThresholdSeconds(intervalSeconds, graceSeconds),
  };
}

export function deriveNodeCommunicationState({
  administrativeState,
  lastCommunicationAt,
  source,
  managementIntervalSeconds,
  sampleIntervalSeconds,
  graceSeconds = 120,
  now = Date.now(),
}) {
  const administrative = String(administrativeState || "").trim().toUpperCase();
  const expectedInterval = source === "HEARTBEAT"
    ? managementIntervalSeconds
    : sampleIntervalSeconds || managementIntervalSeconds;
  const communication = deriveCommunicationStatus({
    lastHeartbeatAt: lastCommunicationAt,
    intervalSeconds: expectedInterval,
    graceSeconds,
    now,
  });

  return {
    estado: ["INACTIVO", "EN MANTENIMIENTO"].includes(administrative)
      ? administrative
      : communication.status === "SIN_COMUNICACION"
        ? "SIN INICIALIZAR"
        : communication.status === "ATRASADO"
          ? "FALLANDO"
          : "OPERATIVO",
    estado_comunicacion: communication.status,
  };
}
