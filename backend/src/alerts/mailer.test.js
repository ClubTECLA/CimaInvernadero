import test from "node:test";
import assert from "node:assert/strict";
import { SMTPServer } from "smtp-server";
import { correoConfigurado, enviarCorreo } from "./mailer.js";

const smtpKeys = ["SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM", "SMTP_FROM_NAME"];
const resendKeys = ["RESEND_API_KEY", "RESEND_FROM"];

test("envía correo autenticado por SMTP y distingue configuración incompleta", async (t) => {
  const previous = Object.fromEntries([...smtpKeys, ...resendKeys].map((key) => [key, process.env[key]]));
  for (const key of resendKeys) delete process.env[key];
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
    for (const key of [...smtpKeys, ...resendKeys]) {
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
  await assert.rejects(enviarCorreo({ to: "operador@example.test", subject: "x", text: "x" }), /EMAIL_NOT_CONFIGURED/);
});

test("envía mediante la API HTTPS de Resend y prioriza ese proveedor sobre SMTP", async (t) => {
  const keys = [...smtpKeys, ...resendKeys];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });

  process.env.SMTP_HOST = "smtp.gmail.com";
  process.env.SMTP_PORT = "587";
  process.env.SMTP_USER = "smtp-user";
  process.env.SMTP_PASSWORD = "smtp-password";
  process.env.RESEND_API_KEY = "re_test_key";
  process.env.RESEND_FROM = "Monitorin <alertas@example.test>";
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({ id: "email_test_123" }), { status: 200 });
  };

  assert.equal(correoConfigurado(), true);
  const result = await enviarCorreo({ to: "operador@example.test", subject: "Prueba", text: "Mensaje" });
  assert.equal(result.id, "email_test_123");
  assert.equal(request.url, "https://api.resend.com/emails");
  assert.equal(request.options.headers.Authorization, "Bearer re_test_key");
  assert.deepEqual(JSON.parse(request.options.body), {
    from: "Monitorin <alertas@example.test>",
    to: ["operador@example.test"],
    subject: "Prueba",
    text: "Mensaje",
  });
});

test("reporta de forma segura errores HTTP y configuración incompleta de Resend", async (t) => {
  const keys = [...smtpKeys, ...resendKeys];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
  for (const key of smtpKeys) delete process.env[key];
  process.env.RESEND_API_KEY = "re_test_key";
  delete process.env.RESEND_FROM;
  assert.equal(correoConfigurado(), false);
  await assert.rejects(enviarCorreo({ to: "operador@example.test", subject: "Prueba", text: "Mensaje" }), /EMAIL_NOT_CONFIGURED/);

  process.env.RESEND_FROM = "Monitorin <alertas@example.test>";
  globalThis.fetch = async () => new Response(JSON.stringify({ message: "private provider response" }), { status: 403 });
  await assert.rejects(enviarCorreo({ to: "operador@example.test", subject: "Prueba", text: "Mensaje" }), (error) => error.code === "RESEND_HTTP_403");
});
