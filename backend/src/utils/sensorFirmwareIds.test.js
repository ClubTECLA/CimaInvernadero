import test from "node:test";
import assert from "node:assert/strict";
import { validarIdFirmwareSensor } from "./sensorFirmwareIds.js";

test("el ID en el firmware respeta el prefijo del modelo y el rango de números", () => {
  assert.deepEqual(validarIdFirmwareSensor(" DHT22-1 ", "DHT22"), { valid: true, id: "dht22-1" });
  assert.equal(validarIdFirmwareSensor("dht22-2", "DHT22").valid, false);
  assert.equal(validarIdFirmwareSensor("DHT-4", "DHT22").valid, false);
  assert.equal(validarIdFirmwareSensor("sen0193-4", "SEN0193").valid, true);
  assert.equal(validarIdFirmwareSensor("sen0193-5", "SEN0193").valid, false);
  assert.equal(validarIdFirmwareSensor("sen-5", "Sensor de humedad", "SEN0193").valid, false);
  assert.equal(validarIdFirmwareSensor("veml7700-1", "VEML7700").valid, true);
  assert.equal(validarIdFirmwareSensor("bme280-1", "BME280").valid, true, "modelos sin regla conservan el formato libre");
  assert.equal(validarIdFirmwareSensor("dht 1", "DHT22").valid, false);
});
