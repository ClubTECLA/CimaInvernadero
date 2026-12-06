import test from "node:test";
import assert from "node:assert/strict";
import { deriveCommunicationStatus, deriveNodeCommunicationState, heartbeatThresholdSeconds } from "./heartbeat.js";

test("communication remains recent just before rendezvous threshold and becomes late at threshold", () => {
  const now = Date.parse("2026-01-01T00:00:00Z");
  const threshold = heartbeatThresholdSeconds(600, 120);
  assert.equal(threshold, 1320);
  assert.equal(deriveCommunicationStatus({ lastHeartbeatAt: now - (threshold - 1) * 1000, now, intervalSeconds: 600 }).status, "RECIBIENDO");
  assert.equal(deriveCommunicationStatus({ lastHeartbeatAt: now - threshold * 1000, now, intervalSeconds: 600 }).status, "ATRASADO");
});

test("legacy timestamps are explicitly marked as compatibility presence, never as a heartbeat", () => {
  const status = deriveCommunicationStatus({ legacyLastCommunication: "2026-01-01T00:00:00Z", now: Date.parse("2026-01-01T00:01:00Z"), intervalSeconds: 600 });
  assert.equal(status.status, "RECIBIENDO");
  assert.equal(status.source, "LEGACY_TELEMETRY_COMPAT");
});

test("a missing report is distinct from administrative node state", () => {
  assert.equal(deriveCommunicationStatus({ now: Date.now(), intervalSeconds: 600 }).status, "SIN_COMUNICACION");
});

test("SQL datetime without timezone is evaluated as UTC", () => {
  const now = Date.parse("2026-12-06T20:44:00Z");
  const status = deriveCommunicationStatus({
    legacyLastCommunication: "2026-12-06 19:28:54",
    now,
    intervalSeconds: 31,
  });
  assert.equal(status.status, "ATRASADO");
});

test("telemetry freshness follows the effective sampling cadence", () => {
  const now = Date.parse("2026-12-06T20:44:00Z");
  const state = deriveNodeCommunicationState({
    administrativeState: "OPERATIVO",
    lastCommunicationAt: "2026-12-06 19:28:54",
    source: "LECTURA_RECIBIDA",
    managementIntervalSeconds: 600,
    sampleIntervalSeconds: 31,
    graceSeconds: 120,
    now,
  });
  assert.deepEqual(state, { estado: "FALLANDO", estado_comunicacion: "ATRASADO" });
});

test("administrative inactive status is preserved when communication is missing", () => {
  const state = deriveNodeCommunicationState({ administrativeState: "INACTIVO" });
  assert.deepEqual(state, { estado: "INACTIVO", estado_comunicacion: "SIN_COMUNICACION" });
});
