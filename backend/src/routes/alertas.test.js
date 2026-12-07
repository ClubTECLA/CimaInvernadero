import test from "node:test";
import assert from "node:assert/strict";
import { normalizarCorreos, validarEventos } from "./alertas.js";

test("normaliza destinatarios y elimina duplicados", () => {
  assert.deepEqual(normalizarCorreos([" Admin@ejemplo.com ", "admin@ejemplo.com", "equipo@ejemplo.com"]), {
    correos: ["admin@ejemplo.com", "equipo@ejemplo.com"],
  });
});

test("rechaza destinatarios mal formados y listas excesivas", () => {
  assert.match(normalizarCorreos(["no-es-correo"]).error, /formato/);
  assert.match(normalizarCorreos(Array.from({ length: 21 }, (_, index) => `u${index}@ejemplo.com`)).error, /20 destinatarios/);
  assert.match(normalizarCorreos("admin@ejemplo.com").error, /lista/);
});

test("valida ambos eventos, identificadores y umbral de batería", () => {
  const valid = validarEventos([
    { event_type: "SIN_COMUNICACION", enabled: true, node_ids: [1, "2"] },
    { event_type: "BATERIA_BAJA", enabled: true, node_ids: [1], battery_threshold: 20 },
  ]);
  assert.equal(valid.error, undefined);
  assert.deepEqual(valid.eventos[0].node_ids, [1, 2]);
  assert.match(validarEventos([
    { event_type: "SIN_COMUNICACION", enabled: true, node_ids: [1] },
    { event_type: "BATERIA_BAJA", enabled: true, node_ids: [1], battery_threshold: 75 },
  ]).error, /entre 1 % y 50 %/);
});

test("rechaza tipo de evento, nodos repetidos inválidos y estructura incompleta", () => {
  assert.match(validarEventos([{ event_type: "OTRO", enabled: true, node_ids: [1] }]).error, /dos tipos/);
  assert.match(validarEventos([
    { event_type: "SIN_COMUNICACION", enabled: true, node_ids: [0] },
    { event_type: "BATERIA_BAJA", enabled: false, node_ids: [] },
  ]).error, /selección/);
});
