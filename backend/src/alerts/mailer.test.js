import test from "node:test";
import assert from "node:assert/strict";
import { SMTPServer } from "smtp-server";
import { correoConfigurado, enviarCorreo } from "./mailer.js";

const smtpKeys = ["SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM", "SMTP_FROM_NAME"];

test("envía correo autenticado por SMTP y distingue configuración incompleta", async (t) => {
  const previous = Object.fromEntries(smtpKeys.map((key) => [key, process.env[key]]));
  const received = [];
  const server = new SMTPServer({
    authOptional: false,
    disabledCommands: ["STARTTLS"],
    onAuth(auth, _session, callback) {
      if (auth.username !== "monitorin-test" || auth.password !== "smtp-test-secret") return callback(new Error("Credenciales de prueba inválidas"));
      callback(null, { user: auth.username });
    },
    onData(stream, _session, callback) {
      const chunks = [];
      stream.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      stream.on("end", () => { received.push(Buffer.concat(chunks).toString("utf8")); callback(); });
    },
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    for (const key of smtpKeys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });

  process.env.SMTP_HOST = "127.0.0.1";
  process.env.SMTP_PORT = String(server.server.address().port);
  process.env.SMTP_SECURE = "false";
  process.env.SMTP_USER = "monitorin-test";
  process.env.SMTP_PASSWORD = "smtp-test-secret";
  process.env.SMTP_FROM = "monitorin@example.test";
  process.env.SMTP_FROM_NAME = "Monitorin prueba";
  assert.equal(correoConfigurado(), true);

  const result = await enviarCorreo({
    to: "operador@example.test",
    subject: "Alerta de prueba",
    text: "Nodo 3 sin comunicación",
  });

  assert.ok(result.messageId);
  assert.equal(received.length, 1);
  assert.match(received[0], /To: operador@example\.test/i);
  assert.match(received[0], /Subject: Alerta de prueba/i);
  assert.match(received[0], /Nodo 3 sin comunicaci=C3=B3n/);

  delete process.env.SMTP_PASSWORD;
  assert.equal(correoConfigurado(), false);
  await assert.rejects(enviarCorreo({ to: "operador@example.test", subject: "x", text: "x" }), /SMTP_NOT_CONFIGURED/);
});
