import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";

const enabled = process.env.GATEWAY_API_DB_TESTS === "1";

test("gateway assignment, telemetry validation/statistics and command lifecycle persist through API+DB", { skip: !enabled }, async (t) => {
  assert.match(process.env.DB_NAME || "", /^cima_gateway_it_[a-z0-9_]+$/i, "Use a disposable DB whose name starts with cima_gateway_it_");
  assert.ok(["127.0.0.1", "localhost", "::1"].includes(process.env.DB_HOST), "Integration DB host must be loopback");
  process.env.JWT_SECRET = process.env.JWT_SECRET || "isolated-gateway-integration-test-secret";
  process.env.GATEWAY_API_BASE_URL = "http://gateway-api.lan/api";

  const [{ pool }, { migrate }, { seed }, expressModule, jwtModule, gatewayModule, readingsModule, devicesModule] = await Promise.all([
    import("../db.js"), import("../database/migrate.js"), import("../database/seed.js"), import("express"),
    import("jsonwebtoken"), import("../routes/gatewayCommands.js"), import("../routes/lecturas.js"), import("../routes/dispositivos.js"),
  ]);
  const express = expressModule.default;
  const jwt = jwtModule.default;
  const [existingTables] = await pool.query(`SELECT COUNT(*) AS total FROM information_schema.TABLES
    WHERE TABLE_SCHEMA=DATABASE()`);
  assert.equal(Number(existingTables[0].total), 0, "Integration test requires an empty disposable database");
  const app = express();
  app.use(express.json());
  app.use("/api/gateway", gatewayModule.default);
  app.use("/api/lecturas", readingsModule.default);
  app.use("/api/dispositivos", devicesModule.default);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  });

  await migrate();
  await migrate();
  await seed();
  const [ackDedupeTable] = await pool.query("SHOW TABLES LIKE 'gateway_command_ack_dedupe'");
  assert.equal(ackDedupeTable.length, 1, "repeatable migration creates durable RECEIVED ACK dedupe table");
  const [ackDedupeStageColumn] = await pool.query(`SELECT COLUMN_TYPE FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='gateway_command_ack_dedupe' AND COLUMN_NAME='ack_stage'`);
  assert.match(ackDedupeStageColumn[0].COLUMN_TYPE, /APPLIED.*REJECTED/, "migration expands ACK dedupe stages for terminal outcomes");
  const [locationRows] = await pool.query("SELECT id,nombre FROM ubicacion ORDER BY id LIMIT 1");
  assert.ok(locationRows[0]?.id, "seed should create a physical location for gateway registry tests");
  const physicalLocationId = Number(locationRows[0].id);
  const adminToken = jwt.sign({ sub: "gateway-api-test" }, process.env.JWT_SECRET);
  const apiKey = `test-gateway-key-${randomUUID()}-long-enough`;
  const [gatewayInsert] = await pool.query("INSERT INTO gateway (nombre,credential_hash) VALUES (?,?)", ["isolated integration gateway", createHash("sha256").update(apiKey).digest("hex")]);
  const gatewayId = Number(gatewayInsert.insertId);
  const [nodeRows] = await pool.query("SELECT id FROM dispositivo WHERE nombre='Nodo 1' ORDER BY id LIMIT 1");
  const [node2Rows] = await pool.query("SELECT id FROM dispositivo WHERE nombre='Nodo 2' ORDER BY id LIMIT 1");
  const nodeId = Number(nodeRows[0]?.id);
  const node2Id = Number(node2Rows[0]?.id);
  assert.ok(nodeId && node2Id, "seed should create test nodes");
  await pool.query("UPDATE dispositivo SET firmware_node_id=70001,mac_address='24:6F:28:AA:BB:CC' WHERE id=?", [nodeId]);
  await pool.query("UPDATE dispositivo SET firmware_node_id=70004,mac_address='24:6F:28:AA:BB:D4' WHERE id=?", [node2Id]);
  const [sensorRows] = await pool.query(`SELECT s.id, s.tipo_dispositivo_id FROM sensor s
    JOIN tipo_dispositivo t ON t.id=s.tipo_dispositivo_id WHERE s.dispositivo_id=? AND t.nombre='DHT22' ORDER BY s.id LIMIT 1`, [nodeId]);
  const sensorId = Number(sensorRows[0]?.id);
  const [typeRows] = await pool.query("SELECT id FROM tipo_dato WHERE nombre='Temperatura' ORDER BY id LIMIT 1");
  const typeId = Number(typeRows[0]?.id);
  const [humidityTypeRows] = await pool.query("SELECT id FROM tipo_dato WHERE nombre='Humedad' ORDER BY id LIMIT 1");
  const humidityTypeId = Number(humidityTypeRows[0]?.id);
  assert.ok(sensorId && typeId && humidityTypeId, "seed should create test sensor/types");

  const serverOrigin = `http://127.0.0.1:${server.address().port}`;
  const adminHeaders = { authorization: `Bearer ${adminToken}`, "content-type": "application/json" };
  const gatewayHeaders = { "x-gateway-id": String(gatewayId), "x-gateway-key": apiKey, "content-type": "application/json" };
  async function request(path, { method = "GET", body, headers = {} } = {}) {
    const response = await fetch(`${serverOrigin}${path}`, { method, headers: { ...headers, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }

  const createdNode = await request("/api/dispositivos/nodos", { method: "POST", headers: adminHeaders, body: {
    nombre: "Nodo identidad integración", estado: "OPERATIVO", firmware_node_id: 73101,
    mac_address: "02:AA:BB:CC:DD:01", image_path: null,
    ubicacion: { ubicacion_id: physicalLocationId, largo: 1, ancho: 1, altura: 1 },
  } });
  assert.equal(createdNode.status, 201, "node registration automatically assigns its board ID and stores its radio MAC");
  assert.ok(Number.isInteger(Number(createdNode.body.firmware_node_id)) && Number(createdNode.body.firmware_node_id) > 0);
  assert.notEqual(Number(createdNode.body.firmware_node_id), 73101, "client-supplied board IDs are ignored during registration");
  const initialDeviceList = await request("/api/dispositivos");
  const newNodeInitialState = initialDeviceList.body.find((item) => Number(item.id) === Number(createdNode.body.id));
  assert.equal(newNodeInitialState.estado, "SIN INICIALIZAR", "a node within its first communication window is not reported as operational");
  await pool.query("UPDATE dispositivo SET created_at=DATE_SUB(NOW(),INTERVAL 6 HOUR) WHERE id=?", [createdNode.body.id]);
  const staleFirstContactList = await request("/api/dispositivos");
  const staleFirstContactNode = staleFirstContactList.body.find((item) => Number(item.id) === Number(createdNode.body.id));
  assert.equal(staleFirstContactNode.estado, "FALLANDO", "a node that has never reported becomes non-operational after its initial deadline");
  assert.equal(staleFirstContactNode.estado_comunicacion, "ATRASADO");
  const createdNodeIdentity = await request(`/api/dispositivos/nodos/${createdNode.body.id}/configuracion`, { headers: adminHeaders });
  assert.equal(Number(createdNodeIdentity.body.firmware_node_id), Number(createdNode.body.firmware_node_id));
  assert.equal(createdNodeIdentity.body.mac_address, "02:AA:BB:CC:DD:01");
  const deleteEmptyNode = await request(`/api/dispositivos/${createdNode.body.id}`, { method: "DELETE", headers: adminHeaders });
  assert.equal(deleteEmptyNode.status, 200, "an unused node with no related records can be deleted");
  const nextAutoIdNode = await request("/api/dispositivos/nodos", { method: "POST", headers: adminHeaders, body: {
    nombre: "Nodo con ID inválido", estado: "OPERATIVO", firmware_node_id: 4294967296,
    mac_address: null, image_path: null,
    ubicacion: { ubicacion_id: physicalLocationId, largo: 1, ancho: 1, altura: 1 },
  } });
  assert.equal(nextAutoIdNode.status, 201, "client-supplied out-of-range IDs are replaced by an automatic ID");
  assert.ok(Number(nextAutoIdNode.body.firmware_node_id) > Number(createdNode.body.firmware_node_id), "automatic board IDs increase monotonically");
  await pool.query("DELETE FROM dispositivo WHERE id=?", [nextAutoIdNode.body.id]);
  const concurrentNodeCreates = await Promise.all([1, 2].map((suffix) => request("/api/dispositivos/nodos", {
    method: "POST", headers: adminHeaders, body: {
      nombre: `Nodo auto concurrente ${suffix}`, estado: "OPERATIVO",
      mac_address: `02:AA:BB:CC:DD:0${suffix + 1}`, image_path: null,
      ubicacion: { ubicacion_id: physicalLocationId, largo: 1, ancho: 1, altura: 1 },
    },
  })));
  assert.ok(concurrentNodeCreates.every((response) => response.status === 201), "parallel registrations should both succeed");
  assert.notEqual(Number(concurrentNodeCreates[0].body.firmware_node_id), Number(concurrentNodeCreates[1].body.firmware_node_id), "parallel registrations must receive distinct board IDs");
  await pool.query("DELETE FROM dispositivo WHERE id IN (?, ?)", concurrentNodeCreates.map((response) => response.body.id));

  const privateIdentity = await request(`/api/dispositivos/nodos/${nodeId}/configuracion`, { headers: adminHeaders });
  assert.equal(privateIdentity.status, 200);
  assert.equal(Number(privateIdentity.body.firmware_node_id), 70001);
  assert.equal(privateIdentity.body.mac_address, "24:6F:28:AA:BB:CC");
  const hiddenIdentity = await request(`/api/dispositivos/nodos/${nodeId}/configuracion`);
  assert.equal(hiddenIdentity.status, 401, "node hardware identity remains private to an authenticated user");
  const duplicateBoardId = await request(`/api/dispositivos/nodos/${node2Id}`, { method: "PATCH", headers: adminHeaders, body: {
    firmware_node_id: 70001,
  } });
  assert.equal(duplicateBoardId.status, 409, "one board ID cannot be stored on two node profiles");

  const configuredApiBaseUrl = process.env.GATEWAY_API_BASE_URL;
  const [[gatewayCountBeforeMissingUrl]] = await pool.query("SELECT COUNT(*) AS total FROM gateway");
  let missingApiUrl;
  try {
    delete process.env.GATEWAY_API_BASE_URL;
    missingApiUrl = await request("/api/gateway/v1/gateways", { method: "POST", headers: adminHeaders, body: {
      nombre: "gateway must not be partially registered", ubicacion_id: physicalLocationId,
    } });
  } finally {
    process.env.GATEWAY_API_BASE_URL = configuredApiBaseUrl;
  }
  assert.equal(missingApiUrl.status, 503, "gateway registration requires a configured API URL before creating credentials");
  assert.match(missingApiUrl.body.error, /GATEWAY_API_BASE_URL/);
  const [[gatewayCountAfterMissingUrl]] = await pool.query("SELECT COUNT(*) AS total FROM gateway");
  assert.equal(Number(gatewayCountAfterMissingUrl.total), Number(gatewayCountBeforeMissingUrl.total), "failed gateway registration leaves no partial database record");

  const registeredGateway = await request("/api/gateway/v1/gateways", { method: "POST", headers: adminHeaders, body: {
    nombre: "provisioning URL check", mac_address: "02:AA:BB:CC:DD:11", ubicacion_id: physicalLocationId, referencia_fisica: "Montaje de prueba, pared norte",
  } });
  assert.equal(registeredGateway.status, 201);
  assert.equal(registeredGateway.body.api_base_url, "http://gateway-api.lan/api");
  assert.ok(registeredGateway.body.api_key, "gateway registration returns its one-time credential");
  assert.equal(registeredGateway.body.mac_address, "02:AA:BB:CC:DD:11");
  const duplicateGatewayMac = await request("/api/gateway/v1/gateways", { method: "POST", headers: adminHeaders, body: {
    nombre: "duplicated gateway identity", mac_address: "02:aa:bb:cc:dd:11",
  } });
  assert.equal(duplicateGatewayMac.status, 409, "one MAC cannot identify multiple gateways");
  const emptyGateway = await request("/api/gateway/v1/gateways", { method: "POST", headers: adminHeaders, body: {
    nombre: "gateway vacío para eliminar", ubicacion_id: physicalLocationId,
  } });
  assert.equal(emptyGateway.status, 201);
  const deletedEmptyGateway = await request(`/api/gateway/v1/gateways/${emptyGateway.body.gateway_id}`, { method: "DELETE", headers: adminHeaders });
  assert.equal(deletedEmptyGateway.status, 200, "an unused gateway can be removed completely");
  assert.equal(deletedEmptyGateway.body.deleted, true);
  const gatewaysAfterDelete = await request("/api/gateway/v1/gateways", { headers: adminHeaders });
  assert.ok(!gatewaysAfterDelete.body.gateways.some((item) => Number(item.gateway_id) === Number(emptyGateway.body.gateway_id)));
  const missingPhysicalLocation = await request("/api/gateway/v1/gateways", { method: "POST", headers: adminHeaders, body: {
    nombre: "gateway with invalid location", ubicacion_id: 4294967295,
  } });
  assert.equal(missingPhysicalLocation.status, 404, "gateway creation rejects a nonexistent physical location");

  const gatewayList = await request("/api/gateway/v1/gateways", { headers: adminHeaders });
  assert.equal(gatewayList.status, 200);
  const listedGateway = gatewayList.body.gateways.find((item) => Number(item.gateway_id) === Number(registeredGateway.body.gateway_id));
  assert.equal(Number(listedGateway.ubicacion_id), physicalLocationId);
  assert.equal(listedGateway.ubicacion_nombre, locationRows[0].nombre);
  assert.equal(listedGateway.referencia_fisica, "Montaje de prueba, pared norte");
  assert.equal(listedGateway.mac_address, "02:AA:BB:CC:DD:11");
  const updateGatewayLocation = await request(`/api/gateway/v1/gateways/${registeredGateway.body.gateway_id}`, {
    method: "PATCH", headers: adminHeaders, body: {
      nombre: "provisioning URL check", ubicacion_id: null, referencia_fisica: "Banco de pruebas móvil",
    },
  });
  assert.equal(updateGatewayLocation.status, 200);
  assert.equal(updateGatewayLocation.body.ubicacion_id, null);
  const gatewayListAfterLocationUpdate = await request("/api/gateway/v1/gateways", { headers: adminHeaders });
  const updatedGateway = gatewayListAfterLocationUpdate.body.gateways.find((item) => Number(item.gateway_id) === Number(registeredGateway.body.gateway_id));
  assert.equal(updatedGateway.mac_address, "02:AA:BB:CC:DD:11", "PATCH without a MAC field preserves the registered gateway identity");
  assert.equal(updatedGateway.ubicacion_id, null, "gateway physical location can remain unset for a portable test unit");
  assert.equal(updatedGateway.referencia_fisica, "Banco de pruebas móvil");
  const assignmentList = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { headers: adminHeaders });
  assert.equal(assignmentList.status, 200);
  const reportedCapabilities = [{ slot_code: "dht22-1/gpio4", measurement_codes: ["temperature_c", "humidity_percent"] }];
  const candidateReport = await request("/api/gateway/v1/discovery/candidates", { method: "POST", headers: gatewayHeaders, body: { nodes: [
    { firmware_node_id: 70002, mac_address: "24:6F:28:AA:BB:DD", boot_id: randomUUID(), wire_version: "v3", firmware_version: "integration-test", capabilities: reportedCapabilities },
  ] } });
  assert.equal(candidateReport.status, 202);
  assert.equal(candidateReport.body.assigned_automatically, false);
  const candidateList = await request(`/api/gateway/v1/gateways/${gatewayId}/candidates`, { headers: adminHeaders });
  assert.equal(candidateList.status, 200);
  assert.equal(candidateList.body.candidates.length, 1, "discovery remains a candidate until a human assigns it");
  assert.equal(candidateList.body.candidates[0].firmware_node_id, 70002);
  const storedCapabilities = candidateList.body.candidates[0].capabilities;
  assert.deepEqual(typeof storedCapabilities === "string" ? JSON.parse(storedCapabilities) : storedCapabilities, reportedCapabilities,
    "candidate API preserves the firmware slot_code and measurement_codes object shape");
  const [[candidateAssignmentCount]] = await pool.query("SELECT COUNT(*) AS total FROM gateway_node_assignment WHERE firmware_node_id=70002 AND activo=1");
  assert.equal(Number(candidateAssignmentCount.total), 0, "reporting capabilities does not create a gateway-node assignment");

  const [[revisionBeforeAssignment]] = await pool.query("SELECT config_revision FROM dispositivo WHERE id=?", [nodeId]);
  const invalidMacAssignment = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { method: "PUT", headers: adminHeaders, body: {
    nodo_id: nodeId, firmware_node_id: 70001, mac_address: "01:00:5E:00:00:01", management_poll_interval_seconds: 600,
  } });
  assert.equal(invalidMacAssignment.status, 400, "multicast MAC addresses cannot poison a gateway manifest");
  const unregisteredIdentity = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { method: "PUT", headers: adminHeaders, body: {
    nodo_id: nodeId, firmware_node_id: 70001, mac_address: "24:6F:28:AA:BB:CE", management_poll_interval_seconds: 600,
  } });
  assert.equal(unregisteredIdentity.status, 409, "a radio observation cannot overwrite the node profile identity");
  assert.match(unregisteredIdentity.body.error, /coincidir con los datos guardados/);
  const assign = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { method: "PUT", headers: adminHeaders, body: {
    nodo_id: nodeId, firmware_node_id: 70001, mac_address: "24:6F:28:AA:BB:CC", management_poll_interval_seconds: 600,
  } });
  assert.equal(assign.status, 201);
  const repeatedAssignment = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { method: "PUT", headers: adminHeaders, body: {
    nodo_id: nodeId, firmware_node_id: 70001, mac_address: "24:6F:28:AA:BB:CC", management_poll_interval_seconds: 600,
  } });
  assert.equal(repeatedAssignment.status, 200, "repeating an identical assignment is idempotent");
  assert.equal(repeatedAssignment.body.asignacion_id, assign.body.asignacion_id);
  const changedIdentityWithoutRevoke = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { method: "PUT", headers: adminHeaders, body: {
    nodo_id: nodeId, firmware_node_id: 70001, mac_address: "24:6F:28:AA:BB:CE", management_poll_interval_seconds: 600,
  } });
  assert.equal(changedIdentityWithoutRevoke.status, 409, "changing a live MAC requires explicit revocation first");
  const profileIdentityChange = await request(`/api/dispositivos/nodos/${nodeId}`, { method: "PATCH", headers: adminHeaders, body: {
    mac_address: "24:6F:28:AA:BB:CE",
  } });
  assert.equal(profileIdentityChange.status, 409, "a linked node profile cannot drift from its active gateway assignment");
  const [[revisionAfterAssignment]] = await pool.query("SELECT config_revision FROM dispositivo WHERE id=?", [nodeId]);
  assert.equal(Number(revisionAfterAssignment.config_revision), Number(revisionBeforeAssignment.config_revision), "assignment mutation must not advance command config revision");
  const conflict = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { method: "PUT", headers: adminHeaders, body: {
    nodo_id: node2Id, firmware_node_id: 70001, mac_address: "24:6F:28:AA:BB:CD", management_poll_interval_seconds: 600,
  } });
  assert.equal(conflict.status, 409);
  const crossGatewayConflict = await request(`/api/gateway/v1/gateways/${registeredGateway.body.gateway_id}/nodes`, { method: "PUT", headers: adminHeaders, body: {
    nodo_id: node2Id, firmware_node_id: 70001, mac_address: "24:6F:28:AA:BB:CE", management_poll_interval_seconds: 600,
  } });
  assert.equal(crossGatewayConflict.status, 409, "firmware identity is globally unique across active gateway assignments");
  const [[node2Assignment]] = await pool.query("SELECT COUNT(*) AS total FROM gateway_node_assignment WHERE dispositivo_id=? AND activo=1", [node2Id]);
  assert.equal(Number(node2Assignment.total), 0, "conflict rolls back without partial assignment");
  const moveWithoutRevocation = await request(`/api/gateway/v1/gateways/${registeredGateway.body.gateway_id}/nodes`, { method: "PUT", headers: adminHeaders, body: {
    nodo_id: nodeId, firmware_node_id: 70001, mac_address: "24:6F:28:AA:BB:CC", management_poll_interval_seconds: 600,
  } });
  assert.equal(moveWithoutRevocation.status, 409, "moving a node requires explicitly revoking its active gateway assignment first");
  const [[activeNodeAssignment]] = await pool.query("SELECT gateway_id,firmware_node_id FROM gateway_node_assignment WHERE dispositivo_id=? AND activo=1", [nodeId]);
  assert.equal(Number(activeNodeAssignment.gateway_id), gatewayId, "failed move preserves the original assignment");
  assert.equal(Number(activeNodeAssignment.firmware_node_id), 70001);

  const mapSensor = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes/${nodeId}/sensors`, { method: "PUT", headers: adminHeaders, body: {
    sensor_id: sensorId, sensor_firmware_id: "dht22-1",
  } });
  assert.equal(mapSensor.status, 201);
  const repeatedSensorMap = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes/${nodeId}/sensors`, { method: "PUT", headers: adminHeaders, body: {
    sensor_id: sensorId, sensor_firmware_id: "dht22-1",
  } });
  assert.equal(repeatedSensorMap.status, 200, "repeating an identical sensor mapping is idempotent");
  assert.equal(repeatedSensorMap.body.asignacion_sensor_id, mapSensor.body.asignacion_sensor_id);
  const [duplicateSensor] = await pool.query("INSERT INTO sensor (dispositivo_id,tipo_dispositivo_id,nombre) VALUES (?,?,?)",
    [nodeId, sensorRows[0].tipo_dispositivo_id, "DHT22 slot conflict test"]);
  const duplicateSlotMap = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes/${nodeId}/sensors`, { method: "PUT", headers: adminHeaders, body: {
    sensor_id: Number(duplicateSensor.insertId), sensor_firmware_id: "dht22-1",
  } });
  assert.equal(duplicateSlotMap.status, 409, "one logical firmware ID cannot identify two active physical sensors");
  const sensorMappings = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes/${nodeId}/sensors`, { headers: adminHeaders });
  assert.equal(sensorMappings.status, 200);
  assert.equal(sensorMappings.body.sensores.length, 1);
  assert.equal(Number(sensorMappings.body.sensores[0].sensor_id), sensorId);
  assert.equal(sensorMappings.body.sensores[0].sensor_firmware_id, "dht22-1");
  assert.equal(Object.hasOwn(sensorMappings.body.sensores[0], "canal"), false,
    "physical pins are configured in node firmware, not returned by the API");
  const [[revisionAfterSensorAssignment]] = await pool.query("SELECT config_revision FROM dispositivo WHERE id=?", [nodeId]);
  assert.equal(Number(revisionAfterSensorAssignment.config_revision), Number(revisionBeforeAssignment.config_revision), "sensor installation mapping must not advance command config revision");
  const validationPath = `/api/gateway/v1/sensors/${sensorId}/measurements/${typeId}/validation`;
  const invalidManufacturerRange = await request(validationPath, { method: "PUT", headers: adminHeaders, body: {
    unidad: "°C", installation_min: 10, installation_max: 35, manufacturer_min: 0, manufacturer_max: 80,
    calibration_status: "UNCALIBRATED",
  } });
  assert.equal(invalidManufacturerRange.status, 400, "manufacturer bounds require provenance");
  const configSave = await request(validationPath, { method: "PUT", headers: adminHeaders, body: {
    unidad: "°C", installation_min: 10, installation_max: 35, manufacturer_min: null, manufacturer_max: null,
    manufacturer_reference: null, calibration_status: "UNCALIBRATED", calibration_reference: null,
  } });
  assert.equal(configSave.status, 200);
  let manifest = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.equal(manifest.status, 200);
  const manifestNode = manifest.body.nodes.find((node) => Number(node.nodo_id) === nodeId);
  assert.equal(manifestNode.sample_interval_s, 600, "manifest exposes the validated canonical sample cadence");
  const [[originalNodeInterval]] = await pool.query("SELECT intervalo_lectura_segundos FROM dispositivo WHERE id=?", [nodeId]);
  await pool.query("UPDATE dispositivo SET intervalo_lectura_segundos=30 WHERE id=?", [nodeId]);
  const testCadenceManifest = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.equal(testCadenceManifest.status, 200, "manifest accepts the exact test cadence");
  assert.equal(testCadenceManifest.body.nodes.find((node) => Number(node.nodo_id) === nodeId).sample_interval_s, 30);
  await pool.query("UPDATE dispositivo SET intervalo_lectura_segundos=900 WHERE id=?", [nodeId]);
  const flexibleCadenceManifest = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.equal(flexibleCadenceManifest.status, 200, "manifest accepts a per-node interval within firmware bounds");
  assert.equal(flexibleCadenceManifest.body.nodes.find((node) => Number(node.nodo_id) === nodeId).sample_interval_s, 900);
  await pool.query("UPDATE dispositivo SET intervalo_lectura_segundos=1 WHERE id=?", [nodeId]);
  const tooFastManifest = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.equal(tooFastManifest.status, 409, "manifest rejects an interval below the firmware safety floor");
  assert.match(tooFastManifest.body.error, /30 a 65535 segundos/);
  await pool.query("UPDATE dispositivo SET intervalo_lectura_segundos=? WHERE id=?", [originalNodeInterval.intervalo_lectura_segundos, nodeId]);
  manifest = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.equal(manifest.status, 200);
  const manifestSensor = manifestNode.sensores.find((sensor) => Number(sensor.sensor_id) === sensorId);
  assert.equal(manifestSensor.mediciones[0].unidad, "°C");
  assert.equal(manifestSensor.mediciones[0].installation_limits.minimum, 10);
  assert.equal(manifestSensor.mediciones[0].manufacturer_limits.minimum, null);
  const assignmentsWithSync = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { headers: adminHeaders });
  assert.equal(assignmentsWithSync.body.manifest_revision_desired, manifest.body.manifest_revision);
  assert.equal(assignmentsWithSync.body.assignment_revision_desired, manifest.body.assignment_revision);
  assert.equal(assignmentsWithSync.body.assignments.find((item) => Number(item.nodo_id) === nodeId).manifest_sync_status, "UNKNOWN");
  assert.equal(assignmentsWithSync.body.assignments.find((item) => Number(item.nodo_id) === nodeId).gateway_sync_status, "UNKNOWN");
  const invalidManifestAck = await request("/api/gateway/v1/manifest/ack", { method: "POST", headers: gatewayHeaders, body: {
    manifest_revision: "invalid", assignment_revision: manifest.body.assignment_revision,
  } });
  assert.equal(invalidManifestAck.status, 400);
  const manifestAck = await request("/api/gateway/v1/manifest/ack", { method: "POST", headers: gatewayHeaders, body: {
    manifest_revision: manifest.body.manifest_revision, assignment_revision: manifest.body.assignment_revision,
  } });
  assert.equal(manifestAck.status, 200);
  assert.equal(manifestAck.body.gateway_received, true);
  const assignmentsAfterGatewayAck = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { headers: adminHeaders });
  assert.equal(assignmentsAfterGatewayAck.body.assignments.find((item) => Number(item.nodo_id) === nodeId).gateway_sync_status, "CURRENT");
  assert.equal(assignmentsAfterGatewayAck.body.assignments.find((item) => Number(item.nodo_id) === nodeId).manifest_sync_status, "UNKNOWN",
    "gateway manifest receipt does not pretend the node applied the manifest");

  const heartbeatBase = {
    firmware_node_id: 70001, boot_id: "4d8b49e4-3fc4-423c-912a-58ac68219eaf", seq: 1,
    command_config_revision_applied: 0, effective_mode: "OPERATIVO",
  };
  const conflictingRevisionAliases = await request("/api/gateway/v1/heartbeat", { method: "POST", headers: gatewayHeaders, body: { nodes: [{
    ...heartbeatBase, config_revision_applied: 1,
  }] } });
  assert.equal(conflictingRevisionAliases.status, 400, "legacy and canonical command revision aliases cannot disagree");
  const invalidPartialManifestRevision = await request("/api/gateway/v1/heartbeat", { method: "POST", headers: gatewayHeaders, body: { nodes: [{
    ...heartbeatBase, manifest_revision_applied: manifest.body.manifest_revision,
  }] } });
  assert.equal(invalidPartialManifestRevision.status, 400, "applied manifest and assignment hashes are an atomic pair");
  const invalidManifestRevision = await request("/api/gateway/v1/heartbeat", { method: "POST", headers: gatewayHeaders, body: { nodes: [{
    ...heartbeatBase, manifest_revision_applied: "not-a-sha256", assignment_revision_applied: manifest.body.assignment_revision,
  }] } });
  assert.equal(invalidManifestRevision.status, 400);
  const firstHeartbeat = await request("/api/gateway/v1/heartbeat", { method: "POST", headers: gatewayHeaders, body: {
    gateway_mac: "02:AA:BB:CC:DD:12", nodes: [{
    ...heartbeatBase, manifest_revision_applied: manifest.body.manifest_revision.toUpperCase(),
    assignment_revision_applied: manifest.body.assignment_revision.toUpperCase(),
  }] } });
  assert.equal(firstHeartbeat.status, 200);
  const [[learnedGatewayMac]] = await pool.query("SELECT mac_address FROM gateway WHERE id=?", [gatewayId]);
  assert.equal(learnedGatewayMac.mac_address, "02:AA:BB:CC:DD:12", "the authenticated gateway can report its own MAC on heartbeat");
  const conflictingGatewayMac = await request("/api/gateway/v1/heartbeat", { method: "POST", headers: gatewayHeaders, body: {
    gateway_mac: "02:AA:BB:CC:DD:13", nodes: [],
  } });
  assert.equal(conflictingGatewayMac.status, 409, "a gateway cannot silently change its registered hardware MAC");
  const assignmentsAfterHeartbeat = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { headers: adminHeaders });
  assert.equal(assignmentsAfterHeartbeat.body.assignments.find((item) => Number(item.nodo_id) === nodeId).manifest_sync_status, "CURRENT");
  const [[persistedAppliedRevisions]] = await pool.query(`SELECT manifest_revision_applied, assignment_revision_applied
    FROM gateway_node_presence WHERE gateway_id=? AND firmware_node_id=70001`, [gatewayId]);
  assert.equal(persistedAppliedRevisions.manifest_revision_applied, manifest.body.manifest_revision);
  assert.equal(persistedAppliedRevisions.assignment_revision_applied, manifest.body.assignment_revision);
  const currentManifest = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  const currentManifestNode = currentManifest.body.nodes.find((node) => Number(node.nodo_id) === nodeId);
  assert.equal(currentManifestNode.manifest_sync_status, "CURRENT");
  assert.equal(currentManifestNode.manifest_revision_applied, manifest.body.manifest_revision);
  assert.equal(currentManifestNode.assignment_revision_applied, manifest.body.assignment_revision);
  const configRevisionBeforeMeasurementChange = currentManifestNode.config_revision;
  const changedMeasurementConfig = await request(validationPath, { method: "PUT", headers: adminHeaders, body: {
    unidad: "°C", installation_min: 10, installation_max: 36, manufacturer_min: null, manufacturer_max: null,
    manufacturer_reference: null, calibration_status: "UNCALIBRATED", calibration_reference: null,
  } });
  assert.equal(changedMeasurementConfig.status, 200);
  manifest = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  const changedManifestNode = manifest.body.nodes.find((node) => Number(node.nodo_id) === nodeId);
  assert.notEqual(manifest.body.manifest_revision, currentManifest.body.manifest_revision, "measurement metadata changes the desired manifest hash");
  assert.equal(changedManifestNode.config_revision, configRevisionBeforeMeasurementChange, "manifest hashes are independent from command config_revision");
  assert.equal(changedManifestNode.manifest_sync_status, "OUT_OF_DATE");
  const assignmentsAfterManifestChange = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { headers: adminHeaders });
  assert.equal(assignmentsAfterManifestChange.body.assignments.find((item) => Number(item.nodo_id) === nodeId).gateway_sync_status, "OUT_OF_DATE");
  const staleManifestAck = await request("/api/gateway/v1/manifest/ack", { method: "POST", headers: gatewayHeaders, body: {
    manifest_revision: currentManifest.body.manifest_revision, assignment_revision: currentManifest.body.assignment_revision,
  } });
  assert.equal(staleManifestAck.status, 409, "an old manifest cannot be confirmed after the desired configuration changes");
  const appliedUpdatedManifest = await request("/api/gateway/v1/heartbeat", { method: "POST", headers: gatewayHeaders, body: { nodes: [{
    ...heartbeatBase, seq: 2, manifest_revision_applied: manifest.body.manifest_revision,
    assignment_revision_applied: manifest.body.assignment_revision,
  }] } });
  assert.equal(appliedUpdatedManifest.status, 200);
  const updatedManifestStatus = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.equal(updatedManifestStatus.body.nodes.find((node) => Number(node.nodo_id) === nodeId).manifest_sync_status, "CURRENT");
  const replayedHeartbeat = await request("/api/gateway/v1/heartbeat", { method: "POST", headers: gatewayHeaders, body: { nodes: [{
    ...heartbeatBase, seq: 2, manifest_revision_applied: "0".repeat(64), assignment_revision_applied: "f".repeat(64),
  }] } });
  assert.equal(replayedHeartbeat.status, 409, "same-boot duplicate seq cannot overwrite applied manifest state");
  const afterReplayManifest = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.equal(afterReplayManifest.body.nodes.find((node) => Number(node.nodo_id) === nodeId).manifest_sync_status, "CURRENT");
  const legacyHeartbeat = await request("/api/gateway/v1/heartbeat", { method: "POST", headers: gatewayHeaders, body: { nodes: [{
    ...heartbeatBase, seq: 3,
  }] } });
  assert.equal(legacyHeartbeat.status, 200, "legacy firmware may omit applied hash fields");
  const afterLegacyManifest = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.equal(afterLegacyManifest.body.nodes.find((node) => Number(node.nodo_id) === nodeId).manifest_sync_status, "CURRENT", "omitted legacy fields preserve last known values");
  const staleManifestHeartbeat = await request("/api/gateway/v1/heartbeat", { method: "POST", headers: gatewayHeaders, body: { nodes: [{
    ...heartbeatBase, seq: 4, manifest_revision_applied: "0".repeat(64), assignment_revision_applied: "f".repeat(64),
  }] } });
  assert.equal(staleManifestHeartbeat.status, 200);
  const staleManifest = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.equal(staleManifest.body.nodes.find((node) => Number(node.nodo_id) === nodeId).manifest_sync_status, "OUT_OF_DATE");
  const clearedManifestHeartbeat = await request("/api/gateway/v1/heartbeat", { method: "POST", headers: gatewayHeaders, body: { nodes: [{
    ...heartbeatBase, seq: 5, manifest_revision_applied: null, assignment_revision_applied: null,
  }] } });
  assert.equal(clearedManifestHeartbeat.status, 200);
  const noBatteryHeartbeat = await request("/api/gateway/v1/heartbeat", { method: "POST", headers: gatewayHeaders, body: { nodes: [{
    ...heartbeatBase, seq: 6, battery_millivolts: null, battery_percent: null,
  }] } });
  assert.equal(noBatteryHeartbeat.status, 200, "heartbeat accepts an awake node without a valid battery measurement");
  const [[storedNoBattery]] = await pool.query(`SELECT bateria_millivolts,bateria_porcentaje,bateria_actualizada_at,ultimo_heartbeat_at
    FROM dispositivo WHERE id=?`, [nodeId]);
  assert.equal(storedNoBattery.bateria_millivolts, null);
  assert.equal(storedNoBattery.bateria_porcentaje, null);
  assert.equal(storedNoBattery.bateria_actualizada_at, null);
  assert.ok(storedNoBattery.ultimo_heartbeat_at, "battery absence does not suppress node liveness");
  const unknownManifest = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.equal(unknownManifest.body.nodes.find((node) => Number(node.nodo_id) === nodeId).manifest_sync_status, "UNKNOWN");
  await pool.query("UPDATE dispositivo SET ultimo_heartbeat_at=DATE_SUB(NOW(),INTERVAL 10 MINUTE) WHERE id=?", [nodeId]);
  const [[heartbeatBefore]] = await pool.query("SELECT ultimo_heartbeat_at FROM dispositivo WHERE id=?", [nodeId]);
  const telemetryBase = {
    dispositivo_id: nodeId, firmware_node_id: 70001, boot_id: "4d8b49e4-3fc4-423c-912a-58ac68219eaf", seq: 2,
    sample_uptime_ms: 100000, time_quality: "SYNCED", captured_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    manifest_revision: manifest.body.manifest_revision, assignment_revision: manifest.body.assignment_revision,
  };
  const invalidSampleInterval = await request("/api/lecturas", { method: "POST", headers: gatewayHeaders, body: {
    ...telemetryBase, sample_interval_s: 1,
    lecturas: [{ sensor_id: sensorId, sensor_firmware_id: "dht22-1", tipo_dato_id: typeId, dato: 23, unidad: "°C" }],
  } });
  assert.equal(invalidSampleInterval.status, 400, "telemetry rejects unsupported v3 sampling interval without rounding");
  assert.match(invalidSampleInterval.body.error, /30 a 65535 segundos/);
  const staleManifestSample = await request("/api/lecturas", { method: "POST", headers: gatewayHeaders, body: {
    ...telemetryBase, seq: 99, manifest_revision: currentManifest.body.manifest_revision,
    lecturas: [{ sensor_id: sensorId, sensor_firmware_id: "dht22-1", tipo_dato_id: typeId, dato: 30, unidad: "°C" }],
  } });
  assert.equal(staleManifestSample.status, 200);
  assert.equal(staleManifestSample.body.items[0].reason, "stale_manifest_revision");
  const [[staleManifestRejection]] = await pool.query(`SELECT manifest_revision,assignment_revision FROM gateway_telemetry_rejection
    WHERE gateway_id=? AND firmware_node_id=70001 AND boot_id=? AND seq=99 AND reason='stale_manifest_revision' ORDER BY id DESC LIMIT 1`, [gatewayId, telemetryBase.boot_id]);
  assert.equal(staleManifestRejection.manifest_revision, currentManifest.body.manifest_revision);
  assert.equal(staleManifestRejection.assignment_revision, telemetryBase.assignment_revision);
  const outOfRange = await request("/api/lecturas", { method: "POST", headers: gatewayHeaders, body: {
    ...telemetryBase, lecturas: [{ sensor_id: sensorId, sensor_firmware_id: "dht22-1", tipo_dato_id: typeId, dato: 9, unidad: "°C" }],
  } });
  assert.equal(outOfRange.status, 200);
  assert.equal(outOfRange.body.items[0].reason, "outside_installation_range");
  const [[quarantine]] = await pool.query(`SELECT received_value,received_unit,validation_details FROM gateway_telemetry_rejection
    WHERE gateway_id=? AND firmware_node_id=70001 AND boot_id=? AND seq=2 AND reason='outside_installation_range' ORDER BY id DESC LIMIT 1`, [gatewayId, telemetryBase.boot_id]);
  assert.equal(Number(quarantine.received_value), 9);
  assert.equal(quarantine.received_unit, "°C");
  const quarantineDetails = typeof quarantine.validation_details === "string" ? JSON.parse(quarantine.validation_details) : quarantine.validation_details;
  assert.equal(Number(quarantineDetails.bounds.installation_min), 10);
  const [[heartbeatAfter]] = await pool.query("SELECT ultimo_heartbeat_at FROM dispositivo WHERE id=?", [nodeId]);
  assert.equal(new Date(heartbeatAfter.ultimo_heartbeat_at).getTime(), new Date(heartbeatBefore.ultimo_heartbeat_at).getTime(), "telemetry does not refresh heartbeat");

  const rawBatch = { ...telemetryBase, seq: 3, sample_interval_s: 30, lecturas: [
    { sensor_id: sensorId, sensor_firmware_id: "dht22-1", tipo_dato_id: typeId, dato: 30, unidad: "°C" },
    { sensor_id: sensorId, sensor_firmware_id: "dht22-1", tipo_dato_id: humidityTypeId, dato: 55, unidad: "%" },
  ] };
  const rawBatchResult = await request("/api/lecturas", { method: "POST", headers: gatewayHeaders, body: rawBatch });
  assert.equal(rawBatchResult.status, 201);
  assert.equal(rawBatchResult.body.items.filter((item) => item.status === "accepted").length, 2,
    "telemetry at the exact 30-second test cadence is accepted");
  await pool.query("UPDATE dispositivo SET intervalo_lectura_segundos=? WHERE id=?", [originalNodeInterval.intervalo_lectura_segundos, nodeId]);
  assert.equal(rawBatchResult.body.duplicate_count, 0);
  const [[rawCountAfterInsert]] = await pool.query(`SELECT COUNT(*) AS total FROM lecturas l
    JOIN gateway_telemetry_dedupe gd ON gd.lectura_id=l.id
    WHERE gd.gateway_id=? AND gd.firmware_node_id=? AND gd.boot_id=? AND gd.seq=?`, [gatewayId,70001,rawBatch.boot_id,rawBatch.seq]);
  assert.equal(Number(rawCountAfterInsert.total), 2, "each distinct reading is stored as an individual raw row");
  const [storedRawRows] = await pool.query(`SELECT l.tipo_dato_id,l.dato FROM lecturas l
    JOIN gateway_telemetry_dedupe gd ON gd.lectura_id=l.id
    WHERE gd.gateway_id=? AND gd.firmware_node_id=? AND gd.boot_id=? AND gd.seq=? ORDER BY l.tipo_dato_id`, [gatewayId,70001,rawBatch.boot_id,rawBatch.seq]);
  assert.deepEqual(storedRawRows.map((row) => [Number(row.tipo_dato_id),Number(row.dato)]).sort((a,b) => a[0]-b[0]),
    [[typeId,30],[humidityTypeId,55]].sort((a,b) => a[0]-b[0]), "raw rows retain the distinct per-type values from the POST");
  const replayedRawBatch = await request("/api/lecturas", { method: "POST", headers: gatewayHeaders, body: rawBatch });
  assert.equal(replayedRawBatch.status, 200);
  assert.equal(replayedRawBatch.body.duplicate_count, 2, "same boot_id+seq+sensor+type retries are deduplicated");
  const [[rawCountAfterRetry]] = await pool.query(`SELECT COUNT(*) AS total FROM lecturas l
    JOIN gateway_telemetry_dedupe gd ON gd.lectura_id=l.id
    WHERE gd.gateway_id=? AND gd.firmware_node_id=? AND gd.boot_id=? AND gd.seq=?`, [gatewayId,70001,rawBatch.boot_id,rawBatch.seq]);
  assert.equal(Number(rawCountAfterRetry.total), 2, "retry does not replace or add duplicate raw rows");
  const changedAfterRawInsert = await request(validationPath, { method: "PUT", headers: adminHeaders, body: {
    unidad: "°C", installation_min: 10, installation_max: 37, manufacturer_min: null, manufacturer_max: null,
    manufacturer_reference: null, calibration_status: "UNCALIBRATED", calibration_reference: null,
  } });
  assert.equal(changedAfterRawInsert.status, 200);
  const replayAfterManifestChange = await request("/api/lecturas", { method: "POST", headers: gatewayHeaders, body: rawBatch });
  assert.equal(replayAfterManifestChange.status, 200);
  assert.equal(replayAfterManifestChange.body.duplicate_count, 2, "a committed sample retry remains idempotent after the manifest changes");
  const latest = await request(`/api/lecturas/ultimas?dispositivo_id=${nodeId}`);
  assert.ok(latest.body.datos.some((item) => Number(item.sensor_id) === sensorId && item.captured_at));
  const latestKeys = latest.body.datos.map((item) => `${item.sensor_id ?? "legacy"}:${item.tipo_dato}`);
  assert.equal(new Set(latestKeys).size, latestKeys.length, "latest readings are unique by physical sensor and type");
  const stats = await request("/api/lecturas/promedio");
  assert.equal(stats.body.schema_version, 2);
  assert.ok(Array.isArray(stats.body.datos), "legacy global alias remains for Inicio");
  assert.ok(stats.body.global.scope.includes("global"));
  assert.ok(Array.isArray(stats.body.por_sensor.datos));
  assert.ok(!stats.body.por_sensor.datos.some((item) => Number(item.sensor_id) === sensorId), "old captured sample is excluded from the recent window");
  const temperatureGroups = stats.body.por_sensor.datos.filter((item) => Number(item.tipo_dato_id) === typeId);
  assert.ok(new Set(temperatureGroups.map((item) => Number(item.dispositivo_id))).size > 1, "per-sensor response keeps node scopes separate");

  const commandPath = "/api/gateway/commands";
  const disabledIntervalCommand = await request(commandPath, { method: "POST", headers: adminHeaders, body: {
    nodo_id: nodeId, tipo: "CONFIGURAR_NODO", payload: { sample_interval_s: 900 }, idempotency_key: randomUUID(),
  } });
  assert.equal(disabledIntervalCommand.status, 410, "Monitorin directs interval changes to the network UI");
  assert.match(disabledIntervalCommand.body.error, /interfaz de la red/i);
  const unsupportedDeviceCommand = await request(commandPath, { method: "POST", headers: adminHeaders, body: {
    nodo_id: nodeId, tipo: "REGISTRAR_COMPONENTE", payload: { sensor_id: sensorId }, idempotency_key: randomUUID(),
  } });
  assert.equal(unsupportedDeviceCommand.status, 400, "the API does not queue component operations without firmware support");
  const queueAfterDisabledCommand = await request("/api/gateway/v1/commands/pending", { headers: gatewayHeaders });
  assert.equal(queueAfterDisabledCommand.body.length, 0, "disabled interval changes are never offered to the gateway");
  // Flujo visible en la web: cambio guardado → recibido por el gateway → aplicado por el nodo.
  const syncPath = `/api/gateway/v1/nodes/${nodeId}/config-sync`;
  const nodeSync = async () => {
    const response = await request(syncPath, { headers: adminHeaders });
    assert.equal(response.status, 200);
    return response.body.nodos.find((item) => Number(item.gateway_id) === gatewayId);
  };
  const unauthenticatedSync = await request(syncPath);
  assert.equal(unauthenticatedSync.status, 401, "configuration sync status is admin-only");
  let desired = (await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { headers: adminHeaders })).body;
  const syncAck = await request("/api/gateway/v1/manifest/ack", { method: "POST", headers: gatewayHeaders, body: {
    manifest_revision: desired.manifest_revision_desired, assignment_revision: desired.assignment_revision_desired,
  } });
  assert.equal(syncAck.status, 200);
  const syncHeartbeat = await request("/api/gateway/v1/heartbeat", { method: "POST", headers: gatewayHeaders, body: { nodes: [{
    ...heartbeatBase, seq: 100, manifest_revision_applied: desired.manifest_revision_desired,
    assignment_revision_applied: desired.assignment_revision_desired,
  }] } });
  assert.equal(syncHeartbeat.status, 200);
  let sync = await nodeSync();
  assert.equal(sync.resumen, "AL_DIA");
  assert.deepEqual(sync.nodo.pendientes, []);

  await pool.query("UPDATE sensor SET estado='EN MANTENIMIENTO' WHERE id=?", [sensorId]);
  sync = await nodeSync();
  assert.equal(sync.resumen, "PENDIENTE_GATEWAY", "a saved sensor state waits for the gateway first");
  assert.equal(sync.gateway.estado, "OUT_OF_DATE");
  assert.ok(sync.gateway.pendientes.some((change) => change.campo === "estado_sensor" && Number(change.sensor_id) === sensorId &&
    /Operativo → En mantenimiento/.test(change.texto)), "the pending list says which sensor state is waiting");
  assert.ok(sync.nodo.pendientes.some((change) => change.campo === "estado_sensor"));
  const sensorsSyncAssignment = (await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { headers: adminHeaders })).body;
  assert.equal(sensorsSyncAssignment.assignments.find((item) => Number(item.nodo_id) === nodeId && Number(item.activo)).config_sync.resumen,
    "PENDIENTE_GATEWAY", "gateway administration exposes the same pending detail");

  desired = sensorsSyncAssignment;
  const ackAfterSensorChange = await request("/api/gateway/v1/manifest/ack", { method: "POST", headers: gatewayHeaders, body: {
    manifest_revision: desired.manifest_revision_desired, assignment_revision: desired.assignment_revision_desired,
  } });
  assert.equal(ackAfterSensorChange.status, 200);
  sync = await nodeSync();
  assert.equal(sync.resumen, "AL_DIA", "sensor states are applied by the gateway, so its receipt completes the change");
  assert.equal(sync.gateway.estado, "CURRENT");
  assert.deepEqual(sync.gateway.pendientes, []);
  assert.ok(sync.gateway.confirmado_at);
  assert.equal(sync.confirmacion_nodo_requerida, false);
  assert.ok(sync.nodo.pendientes.some((change) => change.campo === "estado_sensor" && change.despues === "EN MANTENIMIENTO"),
    "node revision diagnostics remain available");

  const appliedSensorChange = await request("/api/gateway/v1/heartbeat", { method: "POST", headers: gatewayHeaders, body: { nodes: [{
    ...heartbeatBase, seq: 101, manifest_revision_applied: desired.manifest_revision_desired,
    assignment_revision_applied: desired.assignment_revision_desired,
  }] } });
  assert.equal(appliedSensorChange.status, 200);
  sync = await nodeSync();
  assert.equal(sync.resumen, "AL_DIA");
  assert.deepEqual(sync.nodo.pendientes, []);
  const allSync = await request("/api/gateway/v1/config-sync", { headers: adminHeaders });
  assert.equal(allSync.status, 200);
  assert.ok(allSync.body.nodos.some((item) => Number(item.nodo_id) === nodeId && item.resumen === "AL_DIA"));
  await pool.query("UPDATE sensor SET estado='OPERATIVO' WHERE id=?", [sensorId]);

  const revoked = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes/${nodeId}`, { method: "DELETE", headers: adminHeaders });
  assert.equal(revoked.status, 200);
  assert.equal(revoked.body.historical_assignment_preserved, true);  const [[assignmentHistory]] = await pool.query("SELECT activo,vigente_hasta FROM gateway_node_assignment WHERE id=?", [assign.body.asignacion_id]);
  assert.equal(Number(assignmentHistory.activo), 0);
  assert.ok(assignmentHistory.vigente_hasta);

  const updateIdentityAfterRevoke = await request(`/api/dispositivos/nodos/${nodeId}`, { method: "PATCH", headers: adminHeaders, body: {
    firmware_node_id: 70010, mac_address: "24:6F:28:AA:BB:FE",
  } });
  assert.equal(updateIdentityAfterRevoke.status, 200, "hardware identity can be changed after explicit gateway revocation");
  const restoreNodeAssignment = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { method: "PUT", headers: adminHeaders, body: {
    nodo_id: nodeId, firmware_node_id: 70010, mac_address: "24:6F:28:AA:BB:FE", management_poll_interval_seconds: 600,
  } });
  assert.equal(restoreNodeAssignment.status, 201, "a node can be reassigned after explicit revocation");
  const [ambiguousMapping] = await pool.query(`INSERT INTO nodo_sensor (dispositivo_id,sensor_id,sensor_firmware_id)
    VALUES (?,?,?)`, [nodeId, Number(duplicateSensor.insertId), "dht22-1"]);
  const ambiguousManifest = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.equal(ambiguousManifest.status, 409, "manifest fails closed if a logical firmware ID is mapped ambiguously");
  await pool.query("DELETE FROM nodo_sensor WHERE id=?", [ambiguousMapping.insertId]);
  await pool.query("UPDATE nodo_sensor SET sensor_firmware_id=NULL WHERE dispositivo_id=? AND sensor_id=? AND activo=1", [nodeId, sensorId]);
  const unmappedManifest = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.equal(unmappedManifest.status, 409, "manifest fails closed if an active sensor has no firmware slot");
  await pool.query("UPDATE nodo_sensor SET sensor_firmware_id='dht22-1' WHERE dispositivo_id=? AND sensor_id=? AND activo=1", [nodeId, sensorId]);

  const [[nodeTemplate]] = await pool.query("SELECT proposito_id FROM dispositivo WHERE id=?", [nodeId]);
  const capacityNodeIds = [];
  for (let index = 1; index <= 9; index += 1) {
    const firmwareId = 72000 + index;
    const mac = `02:00:00:00:01:${index.toString(16).padStart(2, "0")}`;
    const [newNode] = await pool.query(`INSERT INTO dispositivo (specs_id,zona_id,tipo_id,estado,proposito_id,nombre,firmware_node_id,mac_address,intervalo_lectura_segundos)
      VALUES (NULL,NULL,NULL,'OPERATIVO',?,?,?,?,600)`, [nodeTemplate.proposito_id, `Gateway capacity test node ${index}`, firmwareId, mac]);
    const newNodeId = Number(newNode.insertId);
    capacityNodeIds.push(newNodeId);
    const assigned = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { method: "PUT", headers: adminHeaders, body: {
      nodo_id: newNodeId, firmware_node_id: firmwareId,
      mac_address: mac, management_poll_interval_seconds: 600,
    } });
    assert.equal(assigned.status, 201, `gateway accepts node ${index} while the total remains within its 10-node firmware limit`);
  }
  const manifestAtCapacity = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.equal(manifestAtCapacity.status, 200);
  assert.equal(manifestAtCapacity.body.nodes.length, 10);
  const [eleventhNode] = await pool.query(`INSERT INTO dispositivo (specs_id,zona_id,tipo_id,estado,proposito_id,nombre,firmware_node_id,mac_address,intervalo_lectura_segundos)
    VALUES (NULL,NULL,NULL,'OPERATIVO',?,?,?,?,600)`, [nodeTemplate.proposito_id, "Gateway capacity test node 11", 72010, "02:00:00:00:01:0A"]);
  const overCapacityAssignment = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { method: "PUT", headers: adminHeaders, body: {
    nodo_id: Number(eleventhNode.insertId), firmware_node_id: 72010, mac_address: "02:00:00:00:01:0A", management_poll_interval_seconds: 600,
  } });
  assert.equal(overCapacityAssignment.status, 409, "API refuses an 11th active node before it makes the gateway manifest unreadable");
  await pool.query(`INSERT INTO gateway_node_assignment (gateway_id,dispositivo_id,firmware_node_id,mac_address)
    VALUES (?,?,?,?)`, [gatewayId, Number(eleventhNode.insertId), 72010, "02:00:00:00:01:0A"]);
  const legacyOverCapacityManifest = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.equal(legacyOverCapacityManifest.status, 409, "manifest fails closed if legacy data already exceeds gateway capacity");
  const protectedNodeDelete = await request(`/api/dispositivos/${nodeId}`, { method: "DELETE", headers: adminHeaders });
  assert.equal(protectedNodeDelete.status, 409, "a node with assignment, readings, or related records is preserved");
  const protectedGatewayDelete = await request(`/api/gateway/v1/gateways/${gatewayId}`, { method: "DELETE", headers: adminHeaders });
  assert.equal(protectedGatewayDelete.status, 409, "a gateway with assignments and history is preserved");

  // Reemplazo de placa y traslado de nodo entre gateways, en un solo paso y con historial.
  const otherGatewayId = Number(registeredGateway.body.gateway_id);
  const [replaceNode] = await pool.query(`INSERT INTO dispositivo (specs_id,zona_id,tipo_id,estado,proposito_id,nombre,firmware_node_id,mac_address,intervalo_lectura_segundos)
    VALUES (NULL,NULL,NULL,'OPERATIVO',?,?,?,?,600)`, [nodeTemplate.proposito_id, "Nodo reemplazo de placa", 74001, "02:00:00:00:02:01"]);
  const replaceNodeId = Number(replaceNode.insertId);
  const firstBoard = await request(`/api/gateway/v1/gateways/${otherGatewayId}/nodes`, { method: "PUT", headers: adminHeaders, body: {
    nodo_id: replaceNodeId, firmware_node_id: 74001, mac_address: "02:00:00:00:02:01", management_poll_interval_seconds: 600,
  } });
  assert.equal(firstBoard.status, 201);
  await request("/api/gateway/v1/discovery/candidates", { method: "POST", headers: gatewayHeaders, body: { nodes: [
    { firmware_node_id: 74001, mac_address: "02:00:00:00:02:99", boot_id: randomUUID(), wire_version: "v3", firmware_version: "integration-test", capabilities: [] },
  ] } });
  const conflictCandidates = await request(`/api/gateway/v1/gateways/${gatewayId}/candidates`, { headers: adminHeaders });
  const replacementCandidate = conflictCandidates.body.candidates.find((item) => item.mac_address === "02:00:00:00:02:99");
  assert.ok(replacementCandidate, "a board is identified by MAC: a reused board ID with a new MAC is still listed");
  assert.equal(replacementCandidate.estado_identidad, "NUEVA");
  const replaceWithoutFlag = await request(`/api/gateway/v1/gateways/${otherGatewayId}/nodes`, { method: "PUT", headers: adminHeaders, body: {
    nodo_id: replaceNodeId, firmware_node_id: 74001, mac_address: "02:00:00:00:02:99", management_poll_interval_seconds: 600,
  } });
  assert.equal(replaceWithoutFlag.status, 409);
  assert.equal(replaceWithoutFlag.body.codigo, "IDENTIDAD_DISTINTA");
  const replaceTakenId = await request(`/api/gateway/v1/gateways/${otherGatewayId}/nodes`, { method: "PUT", headers: adminHeaders, body: {
    nodo_id: replaceNodeId, firmware_node_id: 70004, mac_address: "02:00:00:00:02:99", management_poll_interval_seconds: 600, reemplazar_placa: true,
  } });
  assert.equal(replaceTakenId.status, 409, "a replacement cannot take a board ID stored in another node profile");
  assert.equal(replaceTakenId.body.codigo, "ID_PLACA_EN_USO");
  const replaced = await request(`/api/gateway/v1/gateways/${otherGatewayId}/nodes`, { method: "PUT", headers: adminHeaders, body: {
    nodo_id: replaceNodeId, mac_address: "02:00:00:00:02:99", management_poll_interval_seconds: 600, reemplazar_placa: true,
  } });
  assert.equal(replaced.body.firmware_node_id, 74001, "without a board ID the node keeps the ID from its profile");
  assert.equal(replaced.status, 201, "replacing a board updates profile and link in one step");
  assert.equal(replaced.body.placa_reemplazada, true);
  assert.equal(replaced.body.ficha_anterior.mac_address, "02:00:00:00:02:01");
  const [[replacedProfile]] = await pool.query("SELECT firmware_node_id,mac_address FROM dispositivo WHERE id=?", [replaceNodeId]);
  assert.equal(replacedProfile.mac_address, "02:00:00:00:02:99");
  const [replaceHistory] = await pool.query("SELECT mac_address,activo FROM gateway_node_assignment WHERE dispositivo_id=? ORDER BY id", [replaceNodeId]);
  assert.deepEqual(replaceHistory.map((row) => [row.mac_address, Number(row.activo)]), [["02:00:00:00:02:01", 0], ["02:00:00:00:02:99", 1]], "old board stays in history");
  const candidatesAfterReplace = await request(`/api/gateway/v1/gateways/${gatewayId}/candidates`, { headers: adminHeaders });
  assert.ok(!candidatesAfterReplace.body.candidates.some((item) => item.mac_address === "02:00:00:00:02:99"), "a linked board is no longer listed as detected");

  await request("/api/gateway/v1/discovery/candidates", { method: "POST", headers: gatewayHeaders, body: { nodes: [
    { firmware_node_id: 2779412524, mac_address: "02:00:00:00:02:01", boot_id: randomUUID(), wire_version: "v3", firmware_version: "integration-test", capabilities: [] },
  ] } });
  const profileCandidates = await request(`/api/gateway/v1/gateways/${gatewayId}/candidates`, { headers: adminHeaders });
  const oldBoard = profileCandidates.body.candidates.find((item) => item.mac_address === "02:00:00:00:02:01");
  assert.equal(oldBoard.estado_identidad, "NUEVA", "the replaced board MAC no longer belongs to any profile");

  for (const capacityNodeId of capacityNodeIds.slice(0, 2)) {
    const freed = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes/${capacityNodeId}`, { method: "DELETE", headers: adminHeaders });
    assert.equal(freed.status, 200);
  }
  await pool.query("UPDATE gateway_node_assignment SET activo=0,vigente_hasta=NOW() WHERE dispositivo_id=? AND activo=1", [Number(eleventhNode.insertId)]);
  const moveWithoutFlag = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { method: "PUT", headers: adminHeaders, body: {
    nodo_id: replaceNodeId, firmware_node_id: 74001, mac_address: "02:00:00:00:02:99", management_poll_interval_seconds: 600,
  } });
  assert.equal(moveWithoutFlag.status, 409);
  assert.equal(moveWithoutFlag.body.codigo, "VINCULADO_A_OTRO_GATEWAY");
  const moved = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { method: "PUT", headers: adminHeaders, body: {
    nodo_id: replaceNodeId, firmware_node_id: 74001, mac_address: "02:00:00:00:02:99", management_poll_interval_seconds: 600, mover_gateway: true,
  } });
  assert.equal(moved.status, 201, "a node can move to another gateway in one explicit step");
  assert.equal(moved.body.movido_desde_gateway_id, otherGatewayId);
  const [[activeAfterMove]] = await pool.query("SELECT gateway_id FROM gateway_node_assignment WHERE dispositivo_id=? AND activo=1", [replaceNodeId]);
  assert.equal(Number(activeAfterMove.gateway_id), gatewayId);

  const foreignSensorMap = await request(`/api/gateway/v1/nodes/${node2Id}/sensors`, { method: "PUT", headers: adminHeaders, body: {
    sensor_id: sensorId, sensor_firmware_id: "dht22-9",
  } });
  assert.equal(foreignSensorMap.status, 409, "the node-level mapping only accepts sensors installed in that node");
  const nodeSensorList = await request(`/api/gateway/v1/nodes/${nodeId}/sensors`, { headers: adminHeaders });
  assert.equal(nodeSensorList.status, 200);
  assert.ok(nodeSensorList.body.sensores.some((row) => Number(row.sensor_id) === sensorId && row.sensor_firmware_id === "dht22-1"));
  // El intervalo entre lecturas y la alimentación se editan en la ficha y viajan en el manifiesto.
  const badInterval = await request(`/api/dispositivos/nodos/${nodeId}`, { method: "PATCH", headers: adminHeaders, body: { intervalo_lectura_segundos: 10 } });
  assert.equal(badInterval.status, 400);
  const manifestBeforePower = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  const setInterval35 = await request(`/api/dispositivos/nodos/${nodeId}`, { method: "PATCH", headers: adminHeaders, body: { intervalo_lectura_segundos: 35, tipo_alimentacion: "CORRIENTE_DIRECTA" } });
  assert.equal(setInterval35.status, 200, JSON.stringify(setInterval35.body));
  const manifestAfterPower = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  const poweredNode = manifestAfterPower.body.nodes.find((item) => Number(item.nodo_id) === nodeId);
  assert.equal(Number(poweredNode.sample_interval_s), 35);
  assert.equal(poweredNode.tipo_alimentacion, "CORRIENTE_DIRECTA");
  assert.notEqual(manifestAfterPower.body.manifest_revision, manifestBeforePower.body.manifest_revision, "changing interval or power source changes the manifest revision");
  // Cambiar solo la alimentación también queda pendiente hasta que el gateway confirme.
  let powerDesired = (await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { headers: adminHeaders })).body;
  await request("/api/gateway/v1/manifest/ack", { method: "POST", headers: gatewayHeaders, body: {
    manifest_revision: powerDesired.manifest_revision_desired, assignment_revision: powerDesired.assignment_revision_desired } });
  const powerSync = async () => (await request(`/api/gateway/v1/nodes/${nodeId}/config-sync`, { headers: adminHeaders }))
    .body.nodos.find((item) => Number(item.gateway_id) === gatewayId);
  assert.equal((await powerSync()).resumen, "AL_DIA");
  const backToBattery = await request(`/api/dispositivos/nodos/${nodeId}`, { method: "PATCH", headers: adminHeaders, body: { tipo_alimentacion: "BATERIA" } });
  assert.equal(backToBattery.status, 200);
  const pendingPower = await powerSync();
  assert.equal(pendingPower.resumen, "PENDIENTE_GATEWAY", "a power source change waits for the gateway");
  assert.ok(pendingPower.gateway.pendientes.some((change) => change.campo === "alimentacion" &&
    /corriente directa → batería/.test(change.texto)), JSON.stringify(pendingPower.gateway.pendientes));
  powerDesired = (await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { headers: adminHeaders })).body;
  await request("/api/gateway/v1/manifest/ack", { method: "POST", headers: gatewayHeaders, body: {
    manifest_revision: powerDesired.manifest_revision_desired, assignment_revision: powerDesired.assignment_revision_desired } });
  assert.equal((await powerSync()).resumen, "AL_DIA", "the gateway receipt confirms the power change");

  // Rechazar una placa detectada la oculta aunque el gateway la siga anunciando.
  await request("/api/gateway/v1/discovery/candidates", { method: "POST", headers: gatewayHeaders, body: { nodes: [
    { firmware_node_id: 88001, mac_address: "02:00:00:00:09:01", boot_id: randomUUID(), wire_version: "v3", firmware_version: "integration-test", capabilities: [] },
  ] } });
  const rejected = await request(`/api/gateway/v1/gateways/${gatewayId}/candidates/reject`, { method: "POST", headers: adminHeaders, body: { mac_address: "02:00:00:00:09:01" } });
  assert.equal(rejected.status, 200);
  await request("/api/gateway/v1/discovery/candidates", { method: "POST", headers: gatewayHeaders, body: { nodes: [
    { firmware_node_id: 88001, mac_address: "02:00:00:00:09:01", boot_id: randomUUID(), wire_version: "v3", firmware_version: "integration-test", capabilities: [] },
  ] } });
  const afterReject = await request(`/api/gateway/v1/gateways/${gatewayId}/candidates`, { headers: adminHeaders });
  assert.ok(!afterReject.body.candidates.some((item) => item.mac_address === "02:00:00:00:09:01"), "a rejected board stays hidden");
  assert.ok(afterReject.body.rejected.some((item) => item.mac_address === "02:00:00:00:09:01"));
  const unknownReject = await request(`/api/gateway/v1/gateways/${gatewayId}/candidates/reject`, { method: "POST", headers: adminHeaders, body: { mac_address: "02:00:00:00:09:99" } });
  assert.equal(unknownReject.status, 404);
  const restored = await request(`/api/gateway/v1/gateways/${gatewayId}/candidates/restore`, { method: "POST", headers: adminHeaders, body: { mac_address: "02:00:00:00:09:01" } });
  assert.equal(restored.status, 200);
  const afterRestore = await request(`/api/gateway/v1/gateways/${gatewayId}/candidates`, { headers: adminHeaders });
  assert.ok(afterRestore.body.candidates.some((item) => item.mac_address === "02:00:00:00:09:01"));

  // Borrar un nodo: las lecturas lo protegen; el historial de configuración no.
  assert.equal(protectedNodeDelete.body.codigo, "TIENE_LECTURAS", "the error says what blocks the delete");
  const [retiredSensor] = await pool.query("INSERT INTO sensor (dispositivo_id,tipo_dispositivo_id,nombre,estado) VALUES (?,?,?,'RETIRADO')",
    [replaceNodeId, sensorRows[0].tipo_dispositivo_id, "DHT22 retirado"]);
  await pool.query("INSERT INTO nodo_sensor (dispositivo_id,sensor_id,sensor_firmware_id,activo,retirado_en) VALUES (?,?,?,0,NOW())",
    [replaceNodeId, Number(retiredSensor.insertId), "dht22-retirado"]);
  const [[linkedBeforeDelete]] = await pool.query("SELECT COUNT(*) AS total FROM gateway_node_assignment WHERE dispositivo_id=? AND activo=1", [replaceNodeId]);
  assert.equal(Number(linkedBeforeDelete.total), 1, "the node is still linked when it is deleted");
  const historyOnlyDelete = await request(`/api/dispositivos/${replaceNodeId}`, { method: "DELETE", headers: adminHeaders });
  assert.equal(historyOnlyDelete.status, 200, "a node without readings is deleted even if linked, with its retired sensors and link history");
  const [[leftovers]] = await pool.query(`SELECT
    (SELECT COUNT(*) FROM dispositivo WHERE id=?) AS nodos,
    (SELECT COUNT(*) FROM sensor WHERE dispositivo_id=?) AS sensores,
    (SELECT COUNT(*) FROM nodo_sensor WHERE dispositivo_id=?) AS mapeos,
    (SELECT COUNT(*) FROM gateway_node_assignment WHERE dispositivo_id=?) AS vinculos`, [replaceNodeId, replaceNodeId, replaceNodeId, replaceNodeId]);
  assert.deepEqual(Object.values(leftovers).map(Number), [0, 0, 0, 0]);
  const manifestAfterDelete = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.ok(!manifestAfterDelete.body.nodes.some((node) => Number(node.nodo_id) === replaceNodeId), "a deleted node leaves the gateway manifest");
});
