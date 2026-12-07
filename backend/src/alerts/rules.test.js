import test from "node:test";
import assert from "node:assert/strict";
import { communicationDeadlineSeconds, evaluateNodeAlerts } from "./rules.js";

const baseNode = {
  estado: "OPERATIVO",
  management_poll_interval_seconds: 600,
  seconds_since_contact: 719,
  tipo_alimentacion: "BATERIA",
  bateria_porcentaje: 70,
  battery_age_seconds: 100,
};

test("comunicación usa un intervalo de administración más la gracia", () => {
  assert.equal(communicationDeadlineSeconds(baseNode, 120), 720);
  assert.deepEqual(evaluateNodeAlerts({ ...baseNode, seconds_since_contact: 719 }).map((item) => item.event_type), []);
  assert.deepEqual(evaluateNodeAlerts({ ...baseNode, seconds_since_contact: 720 }).map((item) => item.event_type), []);
  assert.deepEqual(evaluateNodeAlerts({ ...baseNode, seconds_since_contact: 721 }).map((item) => item.event_type), ["SIN_COMUNICACION"]);
});

test("nodos inactivos o en mantenimiento no generan alertas", () => {
  for (const estado of ["INACTIVO", "EN MANTENIMIENTO", "FALLANDO", "SIN INICIALIZAR"]) {
    assert.deepEqual(evaluateNodeAlerts({ ...baseNode, estado, seconds_since_contact: 900 }), []);
  }
});

test("la batería solo alerta si pertenece a nodo a batería y su dato es reciente y válido", () => {
  assert.deepEqual(evaluateNodeAlerts({ ...baseNode, tipo_alimentacion: "CORRIENTE_DIRECTA" }), []);
  assert.deepEqual(evaluateNodeAlerts({ ...baseNode, bateria_porcentaje: 101 }), []);
  assert.deepEqual(evaluateNodeAlerts({ ...baseNode, bateria_porcentaje: null }), []);
  assert.deepEqual(evaluateNodeAlerts({ ...baseNode, battery_age_seconds: 721 }), []);
  assert.deepEqual(evaluateNodeAlerts({ ...baseNode, bateria_porcentaje: 21 }), []);
});

test("una primera comunicación pendiente recibe el mismo periodo de gracia", () => {
  assert.deepEqual(evaluateNodeAlerts({ ...baseNode, seconds_since_contact: null, battery_age_seconds: null }), []);
  assert.deepEqual(evaluateNodeAlerts({ ...baseNode, bateria_porcentaje: 20, seconds_since_contact: 721, battery_age_seconds: null }), [{ event_type: "SIN_COMUNICACION", observed_value: null }]);
});
