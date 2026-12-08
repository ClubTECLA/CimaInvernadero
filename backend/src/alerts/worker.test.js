import test from "node:test";
import assert from "node:assert/strict";
import { sendPending } from "./worker.js";

function outboxConnection({ pending = [], incident = [] } = {}) {
  const queries = [];
  return {
    queries,
    async query(sql) {
      queries.push(sql);
      if (sql.includes("SELECT o.id, o.incident_id")) return [pending, []];
      if (sql.includes("SELECT i.event_type")) return [incident, []];
      return [{ affectedRows: 1 }, []];
    },
  };
}

test("marca fallidos y no entrega correos pendientes de incidencias resueltas", async () => {
  const connection = outboxConnection();
  let sends = 0;

  await sendPending(connection, {
    correoListo: () => true,
    enviar: async () => { sends += 1; },
  });

  assert.equal(sends, 0);
  assert.match(connection.queries[0], /i\.status='RESOLVED'/);
  assert.match(connection.queries[0], /RECIPIENT_REMOVED_BEFORE_DELIVERY/);
  assert.match(connection.queries[0], /o\.status IN \('PENDING','FAILED'\)/);
  assert.match(connection.queries[0], /alert_subscription_node/);
  assert.match(connection.queries[1], /i\.status='OPEN'/);
  assert.match(connection.queries[1], /s\.enabled=1/);
  assert.match(connection.queries[1], /alert_subscription_recipient/);
  assert.match(connection.queries[1], /alert_subscription_node/);
  assert.match(connection.queries[1], /o\.next_attempt_at<=NOW\(\)/);
});

test("limpia los correos de incidencias resueltas aunque SMTP aún no esté configurado", async () => {
  const connection = outboxConnection();
  let sends = 0;

  await sendPending(connection, {
    correoListo: () => false,
    enviar: async () => { sends += 1; },
  });

  assert.equal(connection.queries.length, 1);
  assert.match(connection.queries[0], /i\.status='RESOLVED'/);
  assert.match(connection.queries[0], /alert_subscription_recipient/);
  assert.match(connection.queries[0], /r\.enabled=1/);
  assert.equal(sends, 0);
});

test("entrega un correo pendiente cuando su incidencia continúa abierta", async () => {
  const connection = outboxConnection({
    pending: [{ id: 4, incident_id: 8, recipient_email: "equipo@example.test", attempts: 0 }],
    incident: [{
      event_type: "SIN_COMUNICACION",
      observed_value: null,
      opened_at: new Date("2026-12-07T12:00:00Z"),
      nodo: "Nodo prueba",
      ubicacion: "Invernadero prueba",
    }],
  });
  const sent = [];

  await sendPending(connection, {
    correoListo: () => true,
    enviar: async (message) => sent.push(message),
  });

  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "equipo@example.test");
  assert.match(sent[0].subject, /Sin comunicación/);
  assert.match(connection.queries[0], /i\.status='RESOLVED'/);
  assert.match(connection.queries[1], /i\.status='OPEN'/);
});

test("excluye de la entrega los correos a destinatarios retirados", async () => {
  const connection = outboxConnection();
  let sends = 0;

  await sendPending(connection, {
    correoListo: () => true,
    enviar: async () => { sends += 1; },
  });

  assert.equal(sends, 0);
  assert.match(connection.queries[0], /RECIPIENT_REMOVED_BEFORE_DELIVERY/);
  assert.match(connection.queries[1], /JOIN alert_subscription_recipient/);
  assert.match(connection.queries[1], /r\.enabled=1/);
  assert.match(connection.queries[1], /JOIN alert_subscription_node/);
});
