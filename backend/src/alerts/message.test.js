import test from "node:test";
import assert from "node:assert/strict";
import { buildAlertMessage } from "./message.js";

test("incluye hora de Tijuana, zona, último contacto y enlace en ambos formatos", () => {
  const message = buildAlertMessage({
    event_type: "BATERIA_BAJA", observed_value: 12.34,
    opened_ms: Date.parse("2026-12-18T20:00:00Z"),
    contact_ms: Date.parse("2026-12-18T19:00:00Z"),
    ubicacion: "Invernadero", zona: "Norte", nodo: "Nodo 1",
  }, "Batería baja", "https://monitorin.example/");
  assert.match(message.text, /Zona: Norte/);
  assert.match(message.text, /Último contacto:/);
  assert.match(message.text, /12:00/);
  assert.match(message.text, /11:00/);
  assert.match(message.text, /12.3%/);
  assert.match(message.html, /href="https:\/\/monitorin.example\/"/);
  assert.match(message.html, /Hora de Tijuana/);
});

test("escapa los datos y rechaza enlaces inseguros", () => {
  const message = buildAlertMessage({ nodo: '<script>bad</script>', zona: '"Norte"', opened_at: null },
    "Sin comunicación", "javascript:alert(1)");
  assert.doesNotMatch(message.html, /<script>|javascript:/);
  assert.match(message.html, /&lt;script&gt;/);
  assert.match(message.text, /Sin registro/);
  assert.doesNotMatch(message.html, /href=/);
});
