export const ALERT_EVENT_TYPES = Object.freeze({
  NO_COMMUNICATION: "SIN_COMUNICACION",
  LOW_BATTERY: "BATERIA_BAJA",
});

export function communicationDeadlineSeconds(node) {
  const configuredInterval = Number(node.intervalo_lectura_segundos);
  const interval = Number.isFinite(configuredInterval) && configuredInterval > 0 ? configuredInterval : 600;
  return Math.ceil(interval * 2);
}

export function evaluateNodeAlerts(node, { batteryThreshold = 20 } = {}) {
  if (String(node.estado || "").toUpperCase() !== "OPERATIVO") return [];

  const alerts = [];
  const communicationDeadline = communicationDeadlineSeconds(node);
  const communicationAge = Number(node.seconds_since_contact);
  if (Number.isFinite(communicationAge) && communicationAge >= communicationDeadline) {
    alerts.push({ event_type: ALERT_EVENT_TYPES.NO_COMMUNICATION, observed_value: null });
  }

  const battery = Number(node.bateria_porcentaje);
  const batteryAgePresent = node.battery_age_seconds !== null && node.battery_age_seconds !== undefined && node.battery_age_seconds !== "";
  const batteryAge = Number(node.battery_age_seconds);
  const batteryValuePresent = node.bateria_porcentaje !== null && node.bateria_porcentaje !== undefined && node.bateria_porcentaje !== "";
  const batteryFresh = batteryAgePresent && Number.isFinite(batteryAge) && batteryAge >= 0 && batteryAge <= communicationDeadline;
  const threshold = Number(batteryThreshold);
  if (
    node.tipo_alimentacion === "BATERIA" && batteryValuePresent && Number.isFinite(battery) &&
    battery >= 0 && battery <= 100 && batteryFresh && Number.isFinite(threshold) && battery <= threshold
  ) {
    alerts.push({ event_type: ALERT_EVENT_TYPES.LOW_BATTERY, observed_value: battery });
  }

  return alerts;
}
