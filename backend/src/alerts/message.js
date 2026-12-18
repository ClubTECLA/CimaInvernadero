const DEFAULT_WEB_URL = "https://monitorin-tecla.vercel.app";
const TIME_ZONE = "America/Tijuana";
const dateFormat = new Intl.DateTimeFormat("es-MX", {
  timeZone: TIME_ZONE, dateStyle: "medium", timeStyle: "short", hour12: true,
});

function fechaLocal(valor) {
  if (valor === null || valor === undefined || valor === "") return "Sin registro";
  const fecha = new Date(typeof valor === "string" && /^\d+$/.test(valor) ? Number(valor) : valor);
  return Number.isFinite(fecha.getTime()) ? dateFormat.format(fecha) : "Sin registro";
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function webUrl(value) {
  try {
    const url = new URL(value || DEFAULT_WEB_URL);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function buildAlertMessage(incident, label, configuredUrl = process.env.MONITORIN_WEB_URL) {
  const inicio = fechaLocal(incident.opened_ms ?? incident.opened_at);
  const contacto = fechaLocal(incident.contact_ms);
  const url = webUrl(configuredUrl);
  const fields = [
    ["Ubicación", incident.ubicacion || "Sin ubicación"],
    ["Zona", incident.zona || "Sin zona asignada"],
    ["Nodo", incident.nodo || "Sin nombre"],
    ["Evento", label],
    ["Inicio", inicio],
    ["Último contacto", contacto],
  ];
  if (incident.event_type === "BATERIA_BAJA" && incident.observed_value !== null &&
      incident.observed_value !== undefined && Number.isFinite(Number(incident.observed_value))) {
    fields.push(["Batería reportada", Number(incident.observed_value).toLocaleString("es-MX", { maximumFractionDigits: 1 }) + "%"]);
  }
  const aviso = "Se envía un aviso al abrir la incidencia; no se repetirá mientras continúe activa.";
  const text = [
    "Monitorin · Alerta de " + label.toLowerCase(),
    "", ...fields.map(([nombre, valor]) => nombre + ": " + valor),
    "Hora de Tijuana", "", aviso, ...(url ? ["Monitorin: " + url] : []),
  ].join("\n");
  const rows = fields.map(([nombre, valor]) =>
    '<tr><th style="text-align:left;padding:8px;color:#47594e">' + escapeHtml(nombre) +
    '</th><td style="padding:8px;color:#18382a">' + escapeHtml(valor) + "</td></tr>"
  ).join("");
  const html = '<!doctype html><html lang="es"><body style="margin:0;background:#f1f5ef;font-family:Arial,sans-serif">' +
    '<div style="max-width:560px;margin:20px auto;background:#fff;border:1px solid #d4e1d4;border-radius:12px;padding:24px">' +
    '<p style="color:#276344;font-weight:bold">Monitorin</p><h1 style="font-size:22px;color:#18382a">Alerta de ' +
    escapeHtml(label.toLowerCase()) + '</h1><table style="width:100%;border-collapse:collapse">' + rows +
    '</table><p style="color:#47594e;font-size:13px">Hora de Tijuana</p><p style="color:#47594e">' + escapeHtml(aviso) + "</p>" +
    (url ? '<p><a style="color:#17663e;font-weight:bold" href="' + escapeHtml(url) + '">Abrir Monitorin</a></p>' : "") +
    "</div></body></html>";
  return { subject: "[Monitorin] " + label + ": " + String(incident.nodo || "Nodo").replace(/[\r\n]/g, " "), text, html };
}
