import nodemailer from "nodemailer";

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
  return smtpConfiguration() !== null;
}

export async function enviarCorreo({ to, subject, text }) {
  const config = smtpConfiguration();
  if (!config) throw new Error("SMTP_NOT_CONFIGURED");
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
