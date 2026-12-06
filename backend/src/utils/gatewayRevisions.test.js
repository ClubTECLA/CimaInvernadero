import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  calculateGatewayAssignmentRevision,
  calculateGatewayManifestRevision,
} from "./gatewayRevisions.js";

test("assignment revision hashes the active node and sensor mapping in manifest shape", async () => {
  const calls = [];
  const connection = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes("FROM gateway_node_assignment")) {
        return [[{ nodo_id: 42, firmware_node_id: 70001, mac_address: "24:6F:28:AA:BB:CC" }]];
      }
      return [[{ sensor_id: 81, sensor_firmware_id: "dht22-1", canal: "gpio4" }]];
    },
  };
  const snapshot = [{
    nodo_id: 42,
    firmware_node_id: 70001,
    mac_address: "24:6F:28:AA:BB:CC",
    sensores: [{ sensor_id: 81, sensor_firmware_id: "dht22-1", canal: "gpio4" }],
  }];
  const expected = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");

  assert.equal(await calculateGatewayAssignmentRevision(connection, 12), expected);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].params, [12]);
  assert.deepEqual(calls[1].params, [42]);
});

test("an empty gateway assignment has a stable empty snapshot revision", async () => {
  const connection = { async query() { return [[]]; } };
  const expected = createHash("sha256").update("[]").digest("hex");
  assert.equal(await calculateGatewayAssignmentRevision(connection, 12), expected);
});

test("manifest revision matches the hash published by GET /v1/manifest", async () => {
  const node = {
    nodo_id: 42,
    firmware_node_id: 70001,
    mac_address: "24:6F:28:AA:BB:CC",
    estado_administrativo: "OPERATIVO",
    intervalo_lectura_segundos: 600,
    management_poll_interval_seconds: 600,
  };
  const sensor = {
    sensor_id: 81,
    sensor_firmware_id: "dht22-1",
    canal: "gpio4",
    estado_administrativo: "OPERATIVO",
    tipo_dispositivo_id: 9,
  };
  const measurement = {
    tipo_dato_id: 4,
    tipo_dato: "Temperatura",
    unidad: "°C",
    installation_min: null,
    installation_max: null,
    manufacturer_min: null,
    manufacturer_max: null,
    manufacturer_reference: null,
    calibration_status: "NOT_RECORDED",
    calibration_reference: null,
    calibrated_at: null,
  };
  const connection = {
    async query(sql) {
      if (sql.includes("FROM gateway_node_assignment a JOIN dispositivo d")) return [[node]];
      if (sql.includes("FROM nodo_sensor ns JOIN sensor s")) return [[sensor]];
      if (sql.includes("FROM tipo_dispositivo_tipo_dato m JOIN tipo_dato td")) return [[measurement]];
      throw new Error(`Unexpected SQL in manifest revision test: ${sql}`);
    },
  };
  const manifestSensor = {
    sensor_id: sensor.sensor_id,
    sensor_firmware_id: sensor.sensor_firmware_id,
    canal: sensor.canal,
    estado_administrativo: sensor.estado_administrativo,
    estado: sensor.estado_administrativo,
    tipo_dato_ids: [measurement.tipo_dato_id],
    mediciones: [{
      tipo_dato_id: measurement.tipo_dato_id,
      tipo_dato: measurement.tipo_dato,
      unidad: measurement.unidad,
      installation_limits: {
        minimum: null,
        maximum: null,
        semantics: "configured installation acceptance range; nullable and not a manufacturer specification",
      },
      manufacturer_limits: {
        minimum: null,
        maximum: null,
        reference: null,
        semantics: "unconfigured; do not infer hardware limits",
      },
      calibration_status: measurement.calibration_status,
      calibration_reference: null,
      calibrated_at: null,
    }],
  };
  const publishedSnapshot = [{
    nodo_id: node.nodo_id,
    firmware_node_id: node.firmware_node_id,
    mac_address: node.mac_address,
    estado_administrativo: node.estado_administrativo,
    intervalo_lectura_segundos: node.intervalo_lectura_segundos,
    sample_interval_s: Number(node.intervalo_lectura_segundos),
    management_poll_interval_seconds: node.management_poll_interval_seconds,
    sensores: [manifestSensor],
  }];
  const publishedRevision = createHash("sha256")
    .update(JSON.stringify(publishedSnapshot))
    .digest("hex");

  assert.equal(await calculateGatewayManifestRevision(connection, 12), publishedRevision);
});
