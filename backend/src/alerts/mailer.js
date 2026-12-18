import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";

const RESEND_API_URL = "https://api.resend.com/emails";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GMAIL_SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
let gmailTokenCache = { key: "", accessToken: "", expiresAt: 0 };

function resendConfiguration() {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM?.trim();
  if (!apiKey && !from) return undefined;
  if (!apiKey || !from) return null;
  return { apiKey, from };
}

function smtpConfiguration() {
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER?.trim();
  const password = process.env.SMTP_PASSWORD;
  const from = process.env.SMTP_FROM?.trim() || user;
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !user || !password || !from) return null;
  return { host, port, secure: process.env.SMTP_SECURE === "true" || port === 465, auth: { user, pass: password }, from };
}

function gmailConfiguration() {
  const clientId = process.env.GMAIL_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GMAIL_OAUTH_CLIENT_SECRET?.trim();
  const refreshToken = process.env.GMAIL_OAUTH_REFRESH_TOKEN?.trim();
  const from = process.env.GMAIL_FROM?.trim();
  if (!clientId || !clientSecret || !refreshToken || !from) return null;
  return { clientId, clientSecret, refreshToken, from, fromName: process.env.GMAIL_FROM_NAME?.trim() || "Monitorin" };
}

function selectedProvider() {
  const selected = process.env.EMAIL_PROVIDER?.trim().toLowerCase();
  if (selected === "gmail" || selected === "gmail-api") return { provider: "gmail", configuration: gmailConfiguration() };
  if (selected === "smtp") return { provider: "smtp", configuration: smtpConfiguration() };
  if (selected === "resend") return { provider: "resend", configuration: resendConfiguration() || null };
  if (selected) return { provider: "invalid", configuration: null };

  // Preserve the prior provider selection for deployments that have not migrated yet.
  const resend = resendConfiguration();
  return resend === undefined
    ? { provider: "smtp", configuration: smtpConfiguration() }
    : { provider: "resend", configuration: resend };
}

function emailError(code) {
  return Object.assign(new Error(code), { code });
}

function assertHeaderValue(value) {
  if (typeof value !== "string" || /[\r\n]/.test(value)) throw emailError("EMAIL_INVALID_HEADER");
  return value;
}

function encodeHeader(value) {
  const safeValue = assertHeaderValue(value);
  return /^[\x20-\x7E]*$/.test(safeValue)
    ? safeValue
    : `=?UTF-8?B?${Buffer.from(safeValue, "utf8").toString("base64")}?=`;
}

function encodeAddress(address, displayName) {
  const safeAddress = assertHeaderValue(address);
  if (!displayName) return safeAddress;
  return `${encodeHeader(displayName)} <${safeAddress}>`;
}

function base64Lines(value) {
  return Buffer.from(value, "utf8").toString("base64").match(/.{1,76}/g)?.join("\r\n") || "";
}

function gmailRawMessage({ from, fromName, to, subject, text, html }) {
  const headers = [
    `From: ${encodeAddress(from, fromName)}`,
    `To: ${assertHeaderValue(to)}`,
    `Subject: ${encodeHeader(subject)}`,
    "MIME-Version: 1.0",
  ];
  let body;
  if (html) {
    const boundary = `monitorin-${randomUUID()}`;
    headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
    body = [
      `--${boundary}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", base64Lines(text),
      `--${boundary}`, "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", base64Lines(html),
      `--${boundary}--`, "",
    ].join("\r\n");
  } else {
    headers.push("Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64");
    body = base64Lines(text);
  }
  return Buffer.from(`${headers.join("\r\n")}\r\n\r\n${body}`, "utf8").toString("base64url");
}

async function getGmailAccessToken(config) {
  const cacheKey = `${config.clientId}:${config.refreshToken}`;
  if (gmailTokenCache.key === cacheKey && gmailTokenCache.expiresAt > Date.now() + 60_000) {
    return gmailTokenCache.accessToken;
  }

  let response;
  try {
    response = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: config.refreshToken,
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw emailError("GMAIL_TOKEN_NETWORK_ERROR");
  }
  if (!response.ok) {
    // invalid_grant: el refresh token venció o se revocó (por ejemplo, app de Google en modo Testing: 7 días).
    const detalle = await response.json().catch(() => null);
    if (response.status === 400 && detalle?.error === "invalid_grant") throw emailError("GMAIL_TOKEN_EXPIRED");
    throw emailError(`GMAIL_TOKEN_HTTP_${response.status}`);
  }
  const payload = await response.json().catch(() => null);
  if (!payload?.access_token || !Number.isFinite(Number(payload.expires_in))) throw emailError("GMAIL_TOKEN_INVALID_RESPONSE");

  gmailTokenCache = {
    key: cacheKey,
    accessToken: payload.access_token,
    expiresAt: Date.now() + Number(payload.expires_in) * 1000,
  };
  return payload.access_token;
}

async function sendWithGmail(config, message) {
  const raw = gmailRawMessage({ ...message, from: config.from, fromName: config.fromName });
  const accessToken = await getGmailAccessToken(config);
  let response;
  try {
    response = await fetch(GMAIL_SEND_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ raw }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw emailError("GMAIL_SEND_NETWORK_ERROR");
  }
  if (!response.ok) throw emailError(`GMAIL_SEND_HTTP_${response.status}`);
  return response.json();
}

export function correoConfigurado() {
  const selected = selectedProvider();
  return Boolean(selected.configuration) && selected.provider !== "invalid";
}

export async function enviarCorreo({ to, subject, text, html }) {
  const selected = selectedProvider();
  const config = selected.configuration;
  if (!config || selected.provider === "invalid") throw emailError("EMAIL_NOT_CONFIGURED");
  if (selected.provider === "gmail") return sendWithGmail(config, { to, subject, text, html });

  if (selected.provider === "resend") {
    let response;
    try {
      response = await fetch(RESEND_API_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from: config.from, to: [to], subject, text, ...(html ? { html } : {}) }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw emailError("RESEND_NETWORK_ERROR");
    }
    if (!response.ok) throw emailError(`RESEND_HTTP_${response.status}`);
    return response.json();
  }

  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.auth,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return transport.sendMail({
    from: process.env.SMTP_FROM_NAME ? { name: process.env.SMTP_FROM_NAME, address: config.from } : config.from,
    to,
    subject,
    text,
    ...(html ? { html } : {}),
  });
}
