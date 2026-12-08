import test from "node:test";
import assert from "node:assert/strict";
import { communicationDeadlineSeconds, evaluateNodeAlerts } from "./rules.js";

const baseNode = {
  estado: "OPERATIVO",
  intervalo_lectura_segundos: 1800,
  management_poll_interval_seconds: 600,
  seconds_since_contact: 3599,
  tipo_alimentacion: "BATERIA",
  bateria_porcentaje: 70,
  battery_age_seconds: 100,
};

test("comunicación vence al completar dos intervalos de lectura del nodo", () => {
  assert.equal(communicationDeadlineSeconds(baseNode), 3600);
  assert.deepEqual(evaluateNodeAlerts({ ...baseNode, seconds_since_contact: 3599 }).map((item) => item.event_type), []);
  assert.deepEqual(evaluateNodeAlerts({ ...baseNode, seconds_since_contact: 3600 }).map((item) => item.event_type), ["SIN_COMUNICACION"]);
});

test("nodos inactivos o en mantenimiento no generan alertas", () => {
  for (const estado of ["INACTIVO", "EN MANTENIMIENTO", "FALLANDO", "SIN INICIALIZAR"]) {
    assert.deepEqual(evaluateNodeAlerts({ ...baseNode, estado, seconds_since_contact: 4000 }), []);
  }
});

test("la batería solo alerta si pertenece a nodo a batería y su dato es reciente y válido", () => {
  assert.deepEqual(evaluateNodeAlerts({ ...baseNode, tipo_alimentacion: "CORRIENTE_DIRECTA" }), []);
  assert.deepEqual(evaluateNodeAlerts({ ...baseNode, bateria_porcentaje: 101 }), []);
  assert.deepEqual(evaluateNodeAlerts({ ...baseNode, bateria_porcentaje: null }), []);
  assert.deepEqual(evaluateNodeAlerts({ ...baseNode, battery_age_seconds: 3601 }), []);
  assert.deepEqual(evaluateNodeAlerts({ ...baseNode, bateria_porcentaje: 21 }), []);
});

test("una primera comunicación pendiente usa los dos ciclos desde el registro", () => {
  assert.deepEqual(evaluateNodeAlerts({ ...baseNode, seconds_since_contact: null, battery_age_seconds: null }), []);
  assert.deepEqual(evaluateNodeAlerts({ ...baseNode, bateria_porcentaje: 20, seconds_since_contact: 3600, battery_age_seconds: null }), [{ event_type: "SIN_COMUNICACION", observed_value: null }]);
});
