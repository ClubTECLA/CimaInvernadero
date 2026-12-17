import test from "node:test";
import assert from "node:assert/strict";
import { describeManifestChanges } from "./gatewayConfigSync.js";

const base = [{
  nodo_id: 4, firmware_node_id: 4, mac_address: "AA:BB:CC:DD:EE:04", estado_administrativo: "OPERATIVO",
  intervalo_lectura_segundos: 30, sample_interval_s: 30, management_poll_interval_seconds: 600,
  sensores: [
    { sensor_id: 5, sensor_firmware_id: "sen0193-1", estado_administrativo: "OPERATIVO", estado: "OPERATIVO", tipo_dato_ids: [3], mediciones: [] },
    { sensor_id: 6, sensor_firmware_id: "sen0193-2", estado_administrativo: "OPERATIVO", estado: "OPERATIVO", tipo_dato_ids: [3], mediciones: [] },
  ],
}, {
  nodo_id: 2, firmware_node_id: 2, mac_address: "AA:BB:CC:DD:EE:02", estado_administrativo: "OPERATIVO",
  intervalo_lectura_segundos: 600, sample_interval_s: 600, management_poll_interval_seconds: 600, sensores: [],
}];

const clone = (value) => JSON.parse(JSON.stringify(value));

test("sin diferencias no hay pendientes", () => {
  assert.deepEqual(describeManifestChanges(base, clone(base)), []);
});

test("describe el estado del sensor y del nodo que siguen pendientes", () => {
  const next = clone(base);
  next[0].sensores[1].estado_administrativo = "EN MANTENIMIENTO";
  next[0].estado_administrativo = "INACTIVO";
  next[0].intervalo_lectura_segundos = 60;
  const changes = describeManifestChanges(base, next);
  assert.deepEqual(changes.map((change) => change.campo).sort(), ["estado_nodo", "estado_sensor", "intervalo_lectura"]);
  assert.match(changes.find((change) => change.campo === "estado_sensor").texto, /sen0193-2: Operativo → En mantenimiento/);
  assert.match(changes.find((change) => change.campo === "estado_nodo").texto, /Operativo → Inactivo/);
  assert.ok(changes.every((change) => change.nodo_id === 4), "solo marca el nodo que cambió");
});

test("detecta sensores asignados, retirados y nodos nuevos", () => {
  const next = clone(base);
  next[0].sensores.splice(0, 1);
  next[1].sensores.push({ sensor_id: 9, sensor_firmware_id: "veml7700-1", estado_administrativo: "OPERATIVO", mediciones: [] });
  next.push({ ...clone(base[1]), nodo_id: 7, firmware_node_id: 7 });
  const changes = describeManifestChanges(base, next);
  assert.ok(changes.some((change) => change.campo === "sensor_retirado" && change.sensor_id === 5));
  assert.ok(changes.some((change) => change.campo === "sensor_asignado" && change.sensor_id === 9 && change.nodo_id === 2));
  assert.ok(changes.some((change) => change.campo === "vinculo" && change.nodo_id === 7));
});
