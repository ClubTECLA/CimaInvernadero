export const ALERT_EVENT_TYPES = Object.freeze({
  NO_COMMUNICATION: "SIN_COMUNICACION",
  LOW_BATTERY: "BATERIA_BAJA",
});

export function communicationDeadlineSeconds(node, graceSeconds = 120) {
  const pollSeconds = Number(node.management_poll_interval_seconds);
  const expectedPoll = Number.isFinite(pollSeconds) && pollSeconds > 0 ? pollSeconds : 600;
  const grace = Number(graceSeconds);
  const graceValue = Number.isFinite(grace) ? Math.max(30, Math.min(3600, grace)) : 120;
  return Math.ceil(expectedPoll + graceValue);
}

export function evaluateNodeAlerts(node, { graceSeconds = 120, batteryThreshold = 20 } = {}) {
  if (String(node.estado || "").toUpperCase() !== "OPERATIVO") return [];

  const alerts = [];
  const communicationDeadline = communicationDeadlineSeconds(node, graceSeconds);
  const communicationAge = Number(node.seconds_since_contact);
  if (Number.isFinite(communicationAge) && communicationAge > communicationDeadline) {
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
