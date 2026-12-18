import test from "node:test";
import assert from "node:assert/strict";
import { SMTPServer } from "smtp-server";
import { correoConfigurado, enviarCorreo } from "./mailer.js";

const smtpKeys = ["SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM", "SMTP_FROM_NAME"];
const resendKeys = ["RESEND_API_KEY", "RESEND_FROM"];
const gmailKeys = ["EMAIL_PROVIDER", "GMAIL_OAUTH_CLIENT_ID", "GMAIL_OAUTH_CLIENT_SECRET", "GMAIL_OAUTH_REFRESH_TOKEN", "GMAIL_FROM", "GMAIL_FROM_NAME"];

test("envía correo autenticado por SMTP y distingue configuración incompleta", async (t) => {
  const keys = [...smtpKeys, ...resendKeys, ...gmailKeys];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of [...resendKeys, ...gmailKeys]) delete process.env[key];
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
    for (const key of keys) {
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

test("envía mediante la API HTTPS de Resend cuando ese proveedor está seleccionado", async (t) => {
  const keys = [...smtpKeys, ...resendKeys, ...gmailKeys];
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
  process.env.EMAIL_PROVIDER = "resend";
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
  const keys = [...smtpKeys, ...resendKeys, ...gmailKeys];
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
  process.env.EMAIL_PROVIDER = "resend";
  delete process.env.RESEND_FROM;
  assert.equal(correoConfigurado(), false);
  await assert.rejects(enviarCorreo({ to: "operador@example.test", subject: "Prueba", text: "Mensaje" }), /EMAIL_NOT_CONFIGURED/);

  process.env.RESEND_FROM = "Monitorin <alertas@example.test>";
  globalThis.fetch = async () => new Response(JSON.stringify({ message: "private provider response" }), { status: 403 });
  await assert.rejects(enviarCorreo({ to: "operador@example.test", subject: "Prueba", text: "Mensaje" }), (error) => error.code === "RESEND_HTTP_403");
});

test("envía como Gmail mediante HTTPS y usa el destinatario elegido aunque Resend siga configurado", async (t) => {
  const keys = [...smtpKeys, ...resendKeys, ...gmailKeys];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });

  process.env.EMAIL_PROVIDER = "gmail";
  process.env.GMAIL_OAUTH_CLIENT_ID = "gmail-client-test";
  process.env.GMAIL_OAUTH_CLIENT_SECRET = "gmail-client-secret-test";
  process.env.GMAIL_OAUTH_REFRESH_TOKEN = "gmail-refresh-test-unique";
  process.env.GMAIL_FROM = "monitorin.test@gmail.com";
  process.env.GMAIL_FROM_NAME = "Monitorin prueba";
  process.env.RESEND_API_KEY = "old-resend-key";
  process.env.RESEND_FROM = "Monitorin <onboarding@resend.dev>";
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    if (url === "https://oauth2.googleapis.com/token") {
      return new Response(JSON.stringify({ access_token: "google-access-test", expires_in: 3600 }), { status: 200 });
    }
    return new Response(JSON.stringify({ id: "gmail-message-123", threadId: "gmail-thread-1" }), { status: 200 });
  };

  assert.equal(correoConfigurado(), true);
  const result = await enviarCorreo({
    to: "destinatario@example.test",
    subject: "Alerta: sin comunicación",
    text: "Nodo 2 sin comunicación",
    html: "<p>Nodo 2 sin comunicación</p>",
  });

  assert.equal(result.id, "gmail-message-123");
  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, "https://oauth2.googleapis.com/token");
  assert.match(String(requests[0].options.body), /grant_type=refresh_token/);
  assert.equal(requests[1].url, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
  assert.equal(requests[1].options.headers.Authorization, "Bearer google-access-test");
  const raw = JSON.parse(requests[1].options.body).raw;
  const mime = Buffer.from(raw, "base64url").toString("utf8");
  assert.match(mime, /From: Monitorin prueba <monitorin\.test@gmail\.com>/);
  assert.match(mime, /To: destinatario@example\.test/);
  assert.match(mime, /Subject: =\?UTF-8\?B\?/);
  assert.match(mime, /Content-Type: multipart\/alternative/);
  const parts = [...mime.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/g)].map((match) => match[1]);
  assert.equal(Buffer.from(parts[0], "base64").toString("utf8"), "Nodo 2 sin comunicación");
  assert.equal(Buffer.from(parts[1], "base64").toString("utf8"), "<p>Nodo 2 sin comunicación</p>");
});

test("no cae a Resend ni SMTP si Gmail está seleccionado pero incompleto", async (t) => {
  const keys = [...smtpKeys, ...resendKeys, ...gmailKeys];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  t.after(() => {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
  process.env.EMAIL_PROVIDER = "gmail";
  process.env.RESEND_API_KEY = "old-resend-key";
  process.env.RESEND_FROM = "Monitorin <onboarding@resend.dev>";
  process.env.SMTP_HOST = "smtp.gmail.com";
  process.env.SMTP_USER = "smtp-user";
  process.env.SMTP_PASSWORD = "smtp-password";
  delete process.env.GMAIL_OAUTH_REFRESH_TOKEN;
  assert.equal(correoConfigurado(), false);
  await assert.rejects(enviarCorreo({ to: "operador@example.test", subject: "Prueba", text: "Mensaje" }), (error) => error.code === "EMAIL_NOT_CONFIGURED");
});

test("rechaza encabezados con saltos de línea antes de solicitar un token de Gmail", async (t) => {
  const keys = [...smtpKeys, ...resendKeys, ...gmailKeys];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
  process.env.EMAIL_PROVIDER = "gmail";
  process.env.GMAIL_OAUTH_CLIENT_ID = "gmail-header-test";
  process.env.GMAIL_OAUTH_CLIENT_SECRET = "gmail-client-secret-test";
  process.env.GMAIL_OAUTH_REFRESH_TOKEN = "gmail-refresh-header-test";
  process.env.GMAIL_FROM = "monitorin.test@gmail.com";
  let requested = false;
  globalThis.fetch = async () => { requested = true; throw new Error("No se esperaba una petición"); };
  await assert.rejects(enviarCorreo({ to: "operador@example.test", subject: "Prueba\r\nBcc: otro@example.test", text: "Mensaje" }), (error) => error.code === "EMAIL_INVALID_HEADER");
  assert.equal(requested, false);
});

test("no expone el cuerpo del error de OAuth cuando Google rechaza el refresh token", async (t) => {
  const keys = [...smtpKeys, ...resendKeys, ...gmailKeys];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
  process.env.EMAIL_PROVIDER = "gmail";
  process.env.GMAIL_OAUTH_CLIENT_ID = "gmail-oauth-error-test";
  process.env.GMAIL_OAUTH_CLIENT_SECRET = "gmail-client-secret-test";
  process.env.GMAIL_OAUTH_REFRESH_TOKEN = "gmail-refresh-error-unique";
  process.env.GMAIL_FROM = "monitorin.test@gmail.com";
  globalThis.fetch = async () => new Response(JSON.stringify({ error: "invalid_grant", description: "private token detail" }), { status: 400 });

  await assert.rejects(
    enviarCorreo({ to: "operador@example.test", subject: "Prueba", text: "Mensaje" }),
    (error) => error.code === "GMAIL_TOKEN_EXPIRED" && !error.message.includes("private token detail"),
  );
});
