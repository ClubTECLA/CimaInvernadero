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
    mac_address: "02:AA:BB:CC:DD:01",
    ubicacion: { ubicacion_id: physicalLocationId, largo: 1, ancho: 1, altura: 1 },
  } });
  assert.equal(createdNode.status, 201, "node registration stores its board ID and radio MAC");
  const createdNodeIdentity = await request(`/api/dispositivos/nodos/${createdNode.body.id}/configuracion`, { headers: adminHeaders });
  assert.equal(Number(createdNodeIdentity.body.firmware_node_id), 73101);
  assert.equal(createdNodeIdentity.body.mac_address, "02:AA:BB:CC:DD:01");
  const deleteEmptyNode = await request(`/api/dispositivos/${createdNode.body.id}`, { method: "DELETE", headers: adminHeaders });
  assert.equal(deleteEmptyNode.status, 200, "an unused node with no related records can be deleted");
  const invalidFirmwareNodeId = await request("/api/dispositivos/nodos", { method: "POST", headers: adminHeaders, body: {
    nombre: "Nodo con ID inválido", estado: "OPERATIVO", firmware_node_id: 4294967296,
    ubicacion: { ubicacion_id: physicalLocationId, largo: 1, ancho: 1, altura: 1 },
  } });
  assert.equal(invalidFirmwareNodeId.status, 400, "board ID must fit uint32");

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
    nombre: "provisioning URL check", ubicacion_id: physicalLocationId, referencia_fisica: "Montaje de prueba, pared norte",
  } });
  assert.equal(registeredGateway.status, 201);
  assert.equal(registeredGateway.body.api_base_url, "http://gateway-api.lan/api");
  assert.ok(registeredGateway.body.api_key, "gateway registration returns its initial credential");
  const firstCredentialRead = await request(`/api/gateway/v1/gateways/${registeredGateway.body.gateway_id}/credential`, { headers: adminHeaders });
  const secondCredentialRead = await request(`/api/gateway/v1/gateways/${registeredGateway.body.gateway_id}/credential`, { headers: adminHeaders });
  assert.equal(firstCredentialRead.status, 200, "an administrator can read the saved credential");
  assert.equal(firstCredentialRead.body.api_key, registeredGateway.body.api_key);
  assert.equal(secondCredentialRead.status, 200, "credential reads remain available without rotating the key");
  assert.equal(secondCredentialRead.body.api_key, firstCredentialRead.body.api_key);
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
  const updateGatewayLocation = await request(`/api/gateway/v1/gateways/${registeredGateway.body.gateway_id}`, {
    method: "PATCH", headers: adminHeaders, body: {
      nombre: "provisioning URL check", ubicacion_id: null, referencia_fisica: "Banco de pruebas móvil",
    },
  });
  assert.equal(updateGatewayLocation.status, 200);
  assert.equal(updateGatewayLocation.body.ubicacion_id, null);
  const gatewayListAfterLocationUpdate = await request("/api/gateway/v1/gateways", { headers: adminHeaders });
  const updatedGateway = gatewayListAfterLocationUpdate.body.gateways.find((item) => Number(item.gateway_id) === Number(registeredGateway.body.gateway_id));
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
    sensor_id: sensorId, sensor_firmware_id: "dht22-1", canal: "gpio4",
  } });
  assert.equal(mapSensor.status, 201);
  const repeatedSensorMap = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes/${nodeId}/sensors`, { method: "PUT", headers: adminHeaders, body: {
    sensor_id: sensorId, sensor_firmware_id: "dht22-1", canal: "gpio4",
  } });
  assert.equal(repeatedSensorMap.status, 200, "repeating an identical sensor mapping is idempotent");
  assert.equal(repeatedSensorMap.body.asignacion_sensor_id, mapSensor.body.asignacion_sensor_id);
  const [duplicateSensor] = await pool.query("INSERT INTO sensor (dispositivo_id,tipo_dispositivo_id,nombre) VALUES (?,?,?)",
    [nodeId, sensorRows[0].tipo_dispositivo_id, "DHT22 slot conflict test"]);
  const duplicateSlotMap = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes/${nodeId}/sensors`, { method: "PUT", headers: adminHeaders, body: {
    sensor_id: Number(duplicateSensor.insertId), sensor_firmware_id: "dht22-1", canal: "gpio4",
  } });
  assert.equal(duplicateSlotMap.status, 409, "a slot/channel pair cannot identify two active physical sensors");
  const sensorMappings = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes/${nodeId}/sensors`, { headers: adminHeaders });
  assert.equal(sensorMappings.status, 200);
  assert.equal(sensorMappings.body.sensores.length, 1);
  assert.equal(Number(sensorMappings.body.sensores[0].sensor_id), sensorId);
  assert.equal(sensorMappings.body.sensores[0].sensor_firmware_id, "dht22-1");
  assert.equal(sensorMappings.body.sensores[0].canal, "gpio4");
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
  await pool.query("UPDATE dispositivo SET intervalo_lectura_segundos=29 WHERE id=?", [nodeId]);
  const unsupportedManifest = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.equal(unsupportedManifest.status, 409, "manifest fails closed below the safe minimum cadence");
  assert.match(unsupportedManifest.body.error, /30 y 65535/);
  await pool.query("UPDATE dispositivo SET intervalo_lectura_segundos=? WHERE id=?", [originalNodeInterval.intervalo_lectura_segundos, nodeId]);
  manifest = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.equal(manifest.status, 200);
  const testCadenceSave = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { method: "PUT", headers: adminHeaders, body: {
    nodo_id: nodeId, firmware_node_id: 70001, mac_address: "24:6F:28:AA:BB:CC",
    management_poll_interval_seconds: 600, sample_interval_s: 30,
  } });
  assert.equal(testCadenceSave.status, 200, "an administrator can set the 30-second test cadence on an existing assignment");
  assert.equal(testCadenceSave.body.sample_interval_s, 30);
  manifest = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.equal(manifest.status, 200);
  assert.equal(manifest.body.nodes.find((node) => Number(node.nodo_id) === nodeId).sample_interval_s, 30);
  const testCadenceRestore = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { method: "PUT", headers: adminHeaders, body: {
    nodo_id: nodeId, firmware_node_id: 70001, mac_address: "24:6F:28:AA:BB:CC",
    management_poll_interval_seconds: 600, sample_interval_s: 600,
  } });
  assert.equal(testCadenceRestore.status, 200);
  manifest = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.equal(manifest.body.nodes.find((node) => Number(node.nodo_id) === nodeId).sample_interval_s, 600);
  const manifestSensor = manifestNode.sensores.find((sensor) => Number(sensor.sensor_id) === sensorId);
  assert.equal(manifestSensor.mediciones[0].unidad, "°C");
  assert.equal(manifestSensor.mediciones[0].installation_limits.minimum, 10);
  assert.equal(manifestSensor.mediciones[0].manufacturer_limits.minimum, null);
  const assignmentsWithSync = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes`, { headers: adminHeaders });
  assert.equal(assignmentsWithSync.body.manifest_revision_desired, manifest.body.manifest_revision);
  assert.equal(assignmentsWithSync.body.assignment_revision_desired, manifest.body.assignment_revision);
  assert.equal(assignmentsWithSync.body.assignments.find((item) => Number(item.nodo_id) === nodeId).manifest_sync_status, "UNKNOWN");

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
  const firstHeartbeat = await request("/api/gateway/v1/heartbeat", { method: "POST", headers: gatewayHeaders, body: { nodes: [{
    ...heartbeatBase, manifest_revision_applied: manifest.body.manifest_revision.toUpperCase(),
    assignment_revision_applied: manifest.body.assignment_revision.toUpperCase(),
  }] } });
  assert.equal(firstHeartbeat.status, 200);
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
    ...telemetryBase, sample_interval_s: 29,
    lecturas: [{ sensor_id: sensorId, sensor_firmware_id: "dht22-1", canal: "gpio4", tipo_dato_id: typeId, dato: 23, unidad: "°C" }],
  } });
  assert.equal(invalidSampleInterval.status, 400, "telemetry rejects unsupported v3 sampling interval without rounding");
  assert.match(invalidSampleInterval.body.error, /30 y 65535/);
  const staleManifestSample = await request("/api/lecturas", { method: "POST", headers: gatewayHeaders, body: {
    ...telemetryBase, seq: 99, manifest_revision: currentManifest.body.manifest_revision,
    lecturas: [{ sensor_id: sensorId, sensor_firmware_id: "dht22-1", canal: "gpio4", tipo_dato_id: typeId, dato: 30, unidad: "°C" }],
  } });
  assert.equal(staleManifestSample.status, 200);
  assert.equal(staleManifestSample.body.items[0].reason, "stale_manifest_revision");
  const [[staleManifestRejection]] = await pool.query(`SELECT manifest_revision,assignment_revision FROM gateway_telemetry_rejection
    WHERE gateway_id=? AND firmware_node_id=70001 AND boot_id=? AND seq=99 AND reason='stale_manifest_revision' ORDER BY id DESC LIMIT 1`, [gatewayId, telemetryBase.boot_id]);
  assert.equal(staleManifestRejection.manifest_revision, currentManifest.body.manifest_revision);
  assert.equal(staleManifestRejection.assignment_revision, telemetryBase.assignment_revision);
  const outOfRange = await request("/api/lecturas", { method: "POST", headers: gatewayHeaders, body: {
    ...telemetryBase, lecturas: [{ sensor_id: sensorId, sensor_firmware_id: "dht22-1", canal: "gpio4", tipo_dato_id: typeId, dato: 9, unidad: "°C" }],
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

  const rawBatch = { ...telemetryBase, seq: 3, sample_interval_s: 600, lecturas: [
    { sensor_id: sensorId, sensor_firmware_id: "dht22-1", canal: "gpio4", tipo_dato_id: typeId, dato: 30, unidad: "°C" },
    { sensor_id: sensorId, sensor_firmware_id: "dht22-1", canal: "gpio4", tipo_dato_id: humidityTypeId, dato: 55, unidad: "%" },
  ] };
  const rawBatchResult = await request("/api/lecturas", { method: "POST", headers: gatewayHeaders, body: rawBatch });
  assert.equal(rawBatchResult.status, 201);
  assert.equal(rawBatchResult.body.items.filter((item) => item.status === "accepted").length, 2);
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
  const invalidCommandInterval = await request(commandPath, { method: "POST", headers: adminHeaders, body: {
    nodo_id: nodeId, tipo: "CONFIGURAR_NODO", payload: { sample_interval_s: 29 }, idempotency_key: randomUUID(),
  } });
  assert.equal(invalidCommandInterval.status, 400, "command creation rejects intervals below the safe minimum");
  const commandPayload = { nodo_id: nodeId, tipo: "CONFIGURAR_NODO", payload: { sample_interval_s: 30 }, idempotency_key: randomUUID() };
  const created = await request(commandPath, { method: "POST", headers: adminHeaders, body: commandPayload });
  assert.equal(created.status, 202);
  assert.equal(created.body.estado, "EN_COLA");
  assert.equal(created.body.command_config_revision_expected, 0, "no applied heartbeat establishes expected revision zero");
  assert.equal(created.body.command_config_revision_target, 2, "desired counter may make target skip above expected");
  assert.ok(created.body.command_config_revision_target > created.body.command_config_revision_expected);
  const retryCreate = await request(commandPath, { method: "POST", headers: adminHeaders, body: commandPayload });
  assert.equal(retryCreate.body.command_id, created.body.command_id);
  const pending = await request("/api/gateway/v1/commands/pending", { headers: gatewayHeaders });
  assert.ok(pending.body.some((command) => command.command_id === created.body.command_id));
  const firstPendingCommand = pending.body.find((command) => command.command_id === created.body.command_id);
  assert.equal(firstPendingCommand.estado, "RECIBIDO_GATEWAY");
  assert.equal(firstPendingCommand.attempts_gateway, 1, "first EN_COLA to RECIBIDO_GATEWAY transition counts once");
  const repeatedPending = await request("/api/gateway/v1/commands/pending", { headers: gatewayHeaders });
  const repeatedPendingCommand = repeatedPending.body.find((command) => command.command_id === created.body.command_id);
  assert.ok(repeatedPendingCommand, "pending remains repeatable until terminal result or expiry");
  assert.equal(repeatedPendingCommand.attempts_gateway, 1, "re-poll does not count as another delivery attempt");
  assert.equal(repeatedPendingCommand.gateway_received_at, firstPendingCommand.gateway_received_at, "first gateway receipt timestamp is retained across polls");
  const commandId = created.body.command_id;
  const lease = await request(`/api/gateway/v1/commands/${commandId}/lease`, { method: "POST", headers: gatewayHeaders, body: {} });
  const sameLease = await request(`/api/gateway/v1/commands/${commandId}/lease`, { method: "POST", headers: gatewayHeaders, body: {} });
  assert.equal(sameLease.body.delivery_lease_id, lease.body.delivery_lease_id);
  const dispatch = await request(`/api/gateway/v1/commands/${commandId}/dispatch`, { method: "POST", headers: gatewayHeaders, body: { delivery_lease_id: lease.body.delivery_lease_id } });
  assert.equal(dispatch.body.delivery_authorized, true);
  assert.equal(dispatch.body.radio_send_budget, 1);
  const [[dispatchCounters]] = await pool.query("SELECT attempts_gateway,attempts_radio,delivery_attempts FROM gateway_command WHERE id=?", [commandId]);
  assert.equal(Number(dispatchCounters.attempts_gateway), 1, "dispatch does not change the one-time gateway pickup count");
  assert.equal(Number(dispatchCounters.attempts_radio), 1, "dispatch consumes one logical radio send authorization");
  assert.equal(Number(dispatchCounters.delivery_attempts), 1, "delivery_attempts counts dispatch leases consumed");
  const duplicateDispatch = await request(`/api/gateway/v1/commands/${commandId}/dispatch`, { method: "POST", headers: gatewayHeaders, body: { delivery_lease_id: lease.body.delivery_lease_id } });
  assert.equal(duplicateDispatch.status, 409);
  await pool.query("UPDATE gateway_command SET vence_at=DATE_SUB(NOW(),INTERVAL 1 SECOND) WHERE id=?", [commandId]);
  const expiredStatus = await request(`/api/gateway/v1/commands/${commandId}/status`, { headers: gatewayHeaders });
  assert.equal(expiredStatus.body.estado, "SIN_CONFIRMACION");
  const unknownAckBody = { firmware_node_id: 70001, config_revision_expected: created.body.config_revision_expected, stage: "NO_CONFIRMATION_UNKNOWN" };
  const unknownAck = await request(`/api/gateway/v1/commands/${commandId}/ack`, { method: "POST", headers: gatewayHeaders, body: unknownAckBody });
  assert.equal(unknownAck.status, 200);
  assert.equal(unknownAck.body.remove_reported, true);
  assert.equal(unknownAck.body.result_status, "UNKNOWN");
  const duplicateUnknownAck = await request(`/api/gateway/v1/commands/${commandId}/ack`, { method: "POST", headers: gatewayHeaders, body: { ...unknownAckBody, boot_id: null, seq: null } });
  assert.equal(duplicateUnknownAck.status, 200);
  const [[unknownRow]] = await pool.query("SELECT estado,ack_stage,attempts_radio,late_ack_expires_at FROM gateway_command WHERE id=?", [commandId]);
  assert.equal(unknownRow.estado, "SIN_CONFIRMACION");
  assert.equal(unknownRow.ack_stage, "UNKNOWN_CONFIRMED");
  assert.equal(Number(unknownRow.attempts_radio), 1, "UNKNOWN HTTP ACK is not a radio attempt");
  await pool.query("UPDATE gateway_command SET late_ack_expires_at=DATE_SUB(NOW(),INTERVAL 1 SECOND) WHERE id=?", [commandId]);
  const finalStatus = await request(`/api/gateway/v1/commands/${commandId}/status`, { headers: gatewayHeaders });
  assert.equal(finalStatus.body.result_unknown_final, true);
  assert.equal(finalStatus.body.remove_reported, true);
  const lateAck = await request(`/api/gateway/v1/commands/${commandId}/ack`, { method: "POST", headers: gatewayHeaders, body: {
    firmware_node_id: 70001, config_revision_expected: created.body.config_revision_expected, stage: "APPLIED",
    config_revision_applied: created.body.config_revision_target, boot_id: "4d8b49e4-3fc4-423c-912a-58ac68219eaf", seq: 80,
  } });
  assert.equal(lateAck.status, 410);
  assert.equal(lateAck.body.remove_reported, true);
  const [[stillUnknown]] = await pool.query("SELECT estado,ack_stage FROM gateway_command WHERE id=?", [commandId]);
  assert.equal(stillUnknown.estado, "SIN_CONFIRMACION");
  assert.equal(stillUnknown.ack_stage, "UNKNOWN_CONFIRMED");

  const secondCommand = await request(commandPath, { method: "POST", headers: adminHeaders, body: {
    nodo_id: nodeId, tipo: "CONFIGURAR_NODO", payload: { sample_interval_s: 1200 }, idempotency_key: randomUUID(),
  } });
  assert.equal(secondCommand.status, 202);
  assert.ok(secondCommand.body.command_config_revision_target > secondCommand.body.command_config_revision_expected + 1,
    "a later command may also skip revisions when desired is ahead of known applied");
  await request("/api/gateway/v1/commands/pending", { headers: gatewayHeaders });
  const receivedAckBody = { firmware_node_id: 70001, config_revision_expected: secondCommand.body.config_revision_expected,
    stage: "RECEIVED", boot_id: telemetryBase.boot_id, seq: 10 };
  const receivedAck = await request(`/api/gateway/v1/commands/${secondCommand.body.command_id}/ack`, { method: "POST", headers: gatewayHeaders, body: receivedAckBody });
  assert.equal(receivedAck.status, 200);
  const nodeReceivedStatus = await request(`/api/gateway/v1/commands/${secondCommand.body.command_id}/status`, { headers: gatewayHeaders });
  assert.equal(nodeReceivedStatus.body.estado, "RECIBIDO_NODO");
  const secondLease = await request(`/api/gateway/v1/commands/${secondCommand.body.command_id}/lease`, { method: "POST", headers: gatewayHeaders, body: {} });
  const secondDispatch = await request(`/api/gateway/v1/commands/${secondCommand.body.command_id}/dispatch`, { method: "POST", headers: gatewayHeaders, body: { delivery_lease_id: secondLease.body.delivery_lease_id } });
  assert.equal(secondDispatch.body.delivery_authorized, true);
  const appliedAckBody = { firmware_node_id: 70001, config_revision_expected: secondCommand.body.config_revision_expected,
    config_revision_applied: secondCommand.body.config_revision_target, stage: "APPLIED", boot_id: telemetryBase.boot_id, seq: 11 };
  const appliedAck = await request(`/api/gateway/v1/commands/${secondCommand.body.command_id}/ack`, { method: "POST", headers: gatewayHeaders, body: appliedAckBody });
  assert.equal(appliedAck.status, 200);
  assert.equal(appliedAck.body.estado, "APLICADO_NODO");
  const duplicateAppliedAck = await request(`/api/gateway/v1/commands/${secondCommand.body.command_id}/ack`, { method: "POST", headers: gatewayHeaders, body: appliedAckBody });
  assert.equal(duplicateAppliedAck.status, 200);
  const [[beforeReceivedReplay]] = await pool.query(`SELECT estado,ack_stage,attempts_radio,node_received_at,node_completed_at,last_attempt_at,last_boot_id,last_seq
    FROM gateway_command WHERE id=?`, [secondCommand.body.command_id]);
  const [[receivedDedupeCount]] = await pool.query(`SELECT COUNT(*) AS total FROM gateway_command_ack_dedupe
    WHERE command_id=? AND firmware_node_id=70001 AND boot_id=? AND seq=10 AND ack_stage='RECEIVED'`, [secondCommand.body.command_id, telemetryBase.boot_id]);
  assert.equal(Number(receivedDedupeCount.total), 1, "the original RECEIVED ACK identity is durably deduplicated");
  const replayedReceivedAck = await request(`/api/gateway/v1/commands/${secondCommand.body.command_id}/ack`, { method: "POST", headers: gatewayHeaders, body: receivedAckBody });
  assert.equal(replayedReceivedAck.status, 200, "a delayed duplicate RECEIVED ACK remains idempotent after APPLIED");
  assert.equal(replayedReceivedAck.body.duplicada, true);
  assert.equal(replayedReceivedAck.body.estado, "APLICADO_NODO", "a replay cannot roll a terminal command back to RECEIVED");
  const [[afterReceivedReplay]] = await pool.query(`SELECT estado,ack_stage,attempts_radio,node_received_at,node_completed_at,last_attempt_at,last_boot_id,last_seq
    FROM gateway_command WHERE id=?`, [secondCommand.body.command_id]);
  assert.deepEqual(afterReceivedReplay, beforeReceivedReplay, "a duplicate receipt does not mutate command state, timestamps, sequence, or radio attempts");
  const conflictingTerminalAck = await request(`/api/gateway/v1/commands/${secondCommand.body.command_id}/ack`, { method: "POST", headers: gatewayHeaders, body: {
    firmware_node_id: 70001, config_revision_expected: secondCommand.body.config_revision_expected,
    stage: "REJECTED", message: "contradictory retry", boot_id: telemetryBase.boot_id, seq: 12,
  } });
  assert.equal(conflictingTerminalAck.status, 409);

  const directTerminalCommand = await request(commandPath, { method: "POST", headers: adminHeaders, body: {
    nodo_id: nodeId, tipo: "CONFIGURAR_NODO", payload: { sample_interval_s: 3600 }, idempotency_key: randomUUID(),
  } });
  assert.equal(directTerminalCommand.status, 202);
  await request("/api/gateway/v1/commands/pending", { headers: gatewayHeaders });
  const directLease = await request(`/api/gateway/v1/commands/${directTerminalCommand.body.command_id}/lease`, { method: "POST", headers: gatewayHeaders, body: {} });
  const directDispatch = await request(`/api/gateway/v1/commands/${directTerminalCommand.body.command_id}/dispatch`, { method: "POST", headers: gatewayHeaders, body: { delivery_lease_id: directLease.body.delivery_lease_id } });
  assert.equal(directDispatch.body.delivery_authorized, true);
  const directAppliedBody = { firmware_node_id: 70001, command_config_revision_expected: directTerminalCommand.body.command_config_revision_expected,
    command_config_revision_applied: directTerminalCommand.body.command_config_revision_target, stage: "APPLIED",
    boot_id: telemetryBase.boot_id, seq: 14 };
  const directAppliedAck = await request(`/api/gateway/v1/commands/${directTerminalCommand.body.command_id}/ack`, { method: "POST", headers: gatewayHeaders, body: directAppliedBody });
  assert.equal(directAppliedAck.status, 200, "terminal node ACK may arrive directly from RECIBIDO_GATEWAY after dispatch");
  assert.equal(directAppliedAck.body.estado, "APLICADO_NODO");
  const duplicateDirectAppliedAck = await request(`/api/gateway/v1/commands/${directTerminalCommand.body.command_id}/ack`, { method: "POST", headers: gatewayHeaders, body: directAppliedBody });
  assert.equal(duplicateDirectAppliedAck.status, 200, "direct terminal ACK retry is idempotent");
  assert.equal(duplicateDirectAppliedAck.body.duplicada, true);
  const [[directAckDeduped]] = await pool.query(`SELECT COUNT(*) AS total FROM gateway_command_ack_dedupe
    WHERE command_id=? AND firmware_node_id=70001 AND boot_id=? AND seq=14 AND ack_stage='APPLIED'`, [directTerminalCommand.body.command_id, telemetryBase.boot_id]);
  assert.equal(Number(directAckDeduped.total), 1, "direct APPLIED identity is persisted for dedupe");

  const directRejectedCommand = await request(commandPath, { method: "POST", headers: adminHeaders, body: {
    nodo_id: nodeId, tipo: "CONFIGURAR_NODO", payload: { sample_interval_s: 600 }, idempotency_key: randomUUID(),
  } });
  assert.equal(directRejectedCommand.status, 202);
  await request("/api/gateway/v1/commands/pending", { headers: gatewayHeaders });
  const directRejectedLease = await request(`/api/gateway/v1/commands/${directRejectedCommand.body.command_id}/lease`, { method: "POST", headers: gatewayHeaders, body: {} });
  await request(`/api/gateway/v1/commands/${directRejectedCommand.body.command_id}/dispatch`, { method: "POST", headers: gatewayHeaders, body: { delivery_lease_id: directRejectedLease.body.delivery_lease_id } });
  const directRejectedBody = { firmware_node_id: 70001, command_config_revision_expected: directRejectedCommand.body.command_config_revision_expected,
    stage: "REJECTED", message: "wire-v3 reason=UNSUPPORTED_SLOT code=07", boot_id: telemetryBase.boot_id, seq: 16 };
  const directRejectedAck = await request(`/api/gateway/v1/commands/${directRejectedCommand.body.command_id}/ack`, { method: "POST", headers: gatewayHeaders, body: directRejectedBody });
  assert.equal(directRejectedAck.status, 200, "direct REJECTED ACK may also arrive without RECEIVED_NODE after dispatch");
  assert.equal(directRejectedAck.body.estado, "RECHAZADO_NODO");
  const duplicateDirectRejectedAck = await request(`/api/gateway/v1/commands/${directRejectedCommand.body.command_id}/ack`, { method: "POST", headers: gatewayHeaders, body: directRejectedBody });
  assert.equal(duplicateDirectRejectedAck.status, 200);
  assert.equal(duplicateDirectRejectedAck.body.duplicada, true);

  const noDispatchCommand = await request(commandPath, { method: "POST", headers: adminHeaders, body: {
    nodo_id: nodeId, tipo: "CONFIGURAR_NODO", payload: { sample_interval_s: 1200 }, idempotency_key: randomUUID(),
  } });
  assert.equal(noDispatchCommand.status, 202);
  await request("/api/gateway/v1/commands/pending", { headers: gatewayHeaders });
  const terminalWithoutDispatch = await request(`/api/gateway/v1/commands/${noDispatchCommand.body.command_id}/ack`, { method: "POST", headers: gatewayHeaders, body: {
    firmware_node_id: 70001, command_config_revision_expected: noDispatchCommand.body.command_config_revision_expected,
    command_config_revision_applied: noDispatchCommand.body.command_config_revision_target, stage: "APPLIED",
    boot_id: telemetryBase.boot_id, seq: 15,
  } });
  assert.equal(terminalWithoutDispatch.status, 409, "direct terminal ACK is rejected until dispatch was authorized");
  const [[noDispatchDedupe]] = await pool.query("SELECT COUNT(*) AS total FROM gateway_command_ack_dedupe WHERE command_id=? AND ack_stage='APPLIED'", [noDispatchCommand.body.command_id]);
  assert.equal(Number(noDispatchDedupe.total), 0, "rejected terminal ACK leaves no dedupe/event record");
  await pool.query("UPDATE gateway_command SET vence_at=DATE_SUB(NOW(),INTERVAL 1 SECOND) WHERE id=?", [noDispatchCommand.body.command_id]);
  const noDispatchExpired = await request(`/api/gateway/v1/commands/${noDispatchCommand.body.command_id}/status`, { headers: gatewayHeaders });
  assert.equal(noDispatchExpired.body.estado, "SIN_CONFIRMACION");
  const noDispatchUnknown = await request(`/api/gateway/v1/commands/${noDispatchCommand.body.command_id}/ack`, { method: "POST", headers: gatewayHeaders, body: {
    firmware_node_id: 70001, command_config_revision_expected: noDispatchCommand.body.command_config_revision_expected, stage: "NO_CONFIRMATION_UNKNOWN",
  } });
  assert.equal(noDispatchUnknown.status, 200);

  const thirdCommand = await request(commandPath, { method: "POST", headers: adminHeaders, body: {
    nodo_id: nodeId, tipo: "CONFIGURAR_NODO", payload: { sample_interval_s: 2400 }, idempotency_key: randomUUID(),
  } });
  assert.equal(thirdCommand.status, 202);
  await request("/api/gateway/v1/commands/pending", { headers: gatewayHeaders });
  const thirdLease = await request(`/api/gateway/v1/commands/${thirdCommand.body.command_id}/lease`, { method: "POST", headers: gatewayHeaders, body: {} });
  const revoked = await request(`/api/gateway/v1/gateways/${gatewayId}/nodes/${nodeId}`, { method: "DELETE", headers: adminHeaders });
  assert.equal(revoked.status, 200);
  assert.equal(revoked.body.historical_assignment_preserved, true);
  const revokedDispatch = await request(`/api/gateway/v1/commands/${thirdCommand.body.command_id}/dispatch`, { method: "POST", headers: gatewayHeaders, body: { delivery_lease_id: thirdLease.body.delivery_lease_id } });
  assert.equal(revokedDispatch.status, 409);
  assert.equal(revokedDispatch.body.code, "assignment_revoked");
  const pendingAfterRevoke = await request("/api/gateway/v1/commands/pending", { headers: gatewayHeaders });
  assert.equal(pendingAfterRevoke.body.some((command) => command.command_id === thirdCommand.body.command_id), false);
  const [[assignmentHistory]] = await pool.query("SELECT activo,vigente_hasta FROM gateway_node_assignment WHERE id=?", [assign.body.asignacion_id]);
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
  const [ambiguousMapping] = await pool.query(`INSERT INTO nodo_sensor (dispositivo_id,sensor_id,sensor_firmware_id,canal)
    VALUES (?,?,?,?)`, [nodeId, Number(duplicateSensor.insertId), "dht22-1", "gpio4"]);
  const ambiguousManifest = await request("/api/gateway/v1/manifest", { headers: gatewayHeaders });
  assert.equal(ambiguousManifest.status, 409, "manifest fails closed if stored active slot/channel mappings are ambiguous");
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
    const [newNode] = await pool.query(`INSERT INTO dispositivo (specs_id,zona_id,tipo_id,estado,proposito_id,nombre,firmware_node_id,mac_address)
      VALUES (NULL,NULL,NULL,'OPERATIVO',?,?,?,?)`, [nodeTemplate.proposito_id, `Gateway capacity test node ${index}`, firmwareId, mac]);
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
  const [eleventhNode] = await pool.query(`INSERT INTO dispositivo (specs_id,zona_id,tipo_id,estado,proposito_id,nombre,firmware_node_id,mac_address)
    VALUES (NULL,NULL,NULL,'OPERATIVO',?,?,?,?)`, [nodeTemplate.proposito_id, "Gateway capacity test node 11", 72010, "02:00:00:00:01:0A"]);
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
});
