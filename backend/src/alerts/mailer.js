import nodemailer from "nodemailer";

const RESEND_API_URL = "https://api.resend.com/emails";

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

export function correoConfigurado() {
  const resend = resendConfiguration();
  return resend === undefined ? smtpConfiguration() !== null : resend !== null;
}

export async function enviarCorreo({ to, subject, text }) {
  const resend = resendConfiguration();
  if (resend !== undefined) {
    if (!resend) throw Object.assign(new Error("EMAIL_NOT_CONFIGURED"), { code: "EMAIL_NOT_CONFIGURED" });
    let response;
    try {
      response = await fetch(RESEND_API_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resend.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from: resend.from, to: [to], subject, text }),
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw Object.assign(new Error("RESEND_NETWORK_ERROR"), { code: "RESEND_NETWORK_ERROR" });
    }
    if (!response.ok) {
      throw Object.assign(new Error(`RESEND_HTTP_${response.status}`), { code: `RESEND_HTTP_${response.status}` });
    }
    return response.json();
  }

  const config = smtpConfiguration();
  if (!config) throw Object.assign(new Error("EMAIL_NOT_CONFIGURED"), { code: "EMAIL_NOT_CONFIGURED" });
  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.auth,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });
  return transport.sendMail({
    from: process.env.SMTP_FROM_NAME ? { name: process.env.SMTP_FROM_NAME, address: config.from } : config.from,
    to,
    subject,
    text,
  });
}
