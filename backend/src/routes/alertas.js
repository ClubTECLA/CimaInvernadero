import { Router } from "express";
import { pool } from "../db.js";
import { verificarToken } from "../middleware/auth.js";
import { correoConfigurado, enviarCorreo } from "../alerts/mailer.js";
import { ALERT_EVENT_TYPES } from "../alerts/rules.js";

const router = Router();
const EVENT_TYPES = new Set(Object.values(ALERT_EVENT_TYPES));
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

router.use(verificarToken);

function normalizarCorreos(value) {
  if (!Array.isArray(value)) return { error: "Indique la lista de correos destinatarios" };
  const correos = [...new Set(value.map((email) => String(email || "").trim().toLowerCase()).filter(Boolean))];
  if (correos.some((email) => email.length > 254 || !EMAIL_PATTERN.test(email))) return { error: "Revise el formato de los correos destinatarios" };
  return { correos };
}

function normalizarDestinatarios(value, fallbackEmails = []) {
  const raw = Array.isArray(value) ? value : fallbackEmails.map((email) => ({ email, enabled: true }));
  if (!Array.isArray(raw)) return { error: "Indique la lista de correos destinatarios" };
  const seen = new Set();
  const destinatarios = [];
  for (const item of raw) {
    const email = String(typeof item === "string" ? item : item?.email || "").trim().toLowerCase();
    if (!email) continue;
    if (email.length > 254 || !EMAIL_PATTERN.test(email)) return { error: "Revise el formato de los correos destinatarios" };
    if (typeof item !== "string" && item.enabled !== undefined && typeof item.enabled !== "boolean") {
      return { error: "El estado de cada destinatario no es válido" };
    }
    if (seen.has(email)) continue;
    seen.add(email);
    destinatarios.push({ email, enabled: typeof item === "string" ? true : item.enabled !== false });
  }
  return { destinatarios };
}

function validarEventos(value) {
  if (!Array.isArray(value) || value.length !== EVENT_TYPES.size) return { error: "Configure los dos tipos de alerta disponibles" };
  const eventos = new Map();
  for (const item of value) {
    if (!item || !EVENT_TYPES.has(item.event_type) || eventos.has(item.event_type) || typeof item.enabled !== "boolean" || !Array.isArray(item.node_ids)) {
      return { error: "La configuración de alertas no es válida" };
    }
    const nodeIds = [...new Set(item.node_ids.map(Number))];
    if (nodeIds.some((id) => !Number.isSafeInteger(id) || id < 1) || nodeIds.length > 100) return { error: "La selección de nodos no es válida" };
    const threshold = Number(item.battery_threshold ?? 20);
    if (item.event_type === ALERT_EVENT_TYPES.LOW_BATTERY && (!Number.isFinite(threshold) || threshold < 1 || threshold > 50)) {
      return { error: "El umbral de batería debe estar entre 1 % y 50 %" };
    }
    eventos.set(item.event_type, { ...item, node_ids: nodeIds, battery_threshold: threshold });
  }
  return { eventos: [...eventos.values()] };
}

router.get("/configuracion", async (req, res) => {
  const locationId = Number(req.query.ubicacion_id);
  if (!Number.isSafeInteger(locationId) || locationId < 1) return res.status(400).json({ error: "Seleccione una ubicación válida" });
  try {
    const [[locationRows], [nodeRows], [subscriptionRows], [recipientRows]] = await Promise.all([
      pool.query("SELECT id, nombre FROM ubicacion WHERE id=?", [locationId]),
      pool.query(`SELECT d.id, d.nombre, d.estado AS estado_administrativo, d.estado,
          d.tipo_alimentacion, d.intervalo_lectura_segundos, z.zona,
          CASE
            WHEN contact.last_at IS NULL AND d.created_at <= DATE_SUB(NOW(), INTERVAL (COALESCE(NULLIF(d.intervalo_lectura_segundos, 0), 600) * 2) SECOND) THEN 'ATRASADO'
            WHEN contact.last_at IS NULL THEN 'SIN_COMUNICACION'
            WHEN TIMESTAMPDIFF(SECOND, CAST(contact.last_at AS DATETIME), NOW()) >=
              (COALESCE(NULLIF(d.intervalo_lectura_segundos, 0), 600) * 2)
              THEN 'ATRASADO'
            ELSE 'RECIBIENDO'
          END AS estado_comunicacion,
          CASE WHEN contact.last_at IS NULL THEN NULL
            ELSE TIMESTAMPDIFF(SECOND, CAST(contact.last_at AS DATETIME), NOW()) END AS segundos_desde_comunicacion
        FROM dispositivo d
        LEFT JOIN zona z ON z.id=d.zona_id
        LEFT JOIN (
          SELECT d2.id, CASE
            WHEN d2.ultimo_heartbeat_at IS NULL AND d2.ultima_comunicacion IS NULL AND l.ultima_at IS NULL THEN NULL
            ELSE GREATEST(
              COALESCE(d2.ultimo_heartbeat_at,'1970-01-01 00:00:01'),
              COALESCE(d2.ultima_comunicacion,'1970-01-01 00:00:01'),
              COALESCE(l.ultima_at,'1970-01-01 00:00:01')
            )
          END AS last_at
          FROM dispositivo d2
          LEFT JOIN (
            SELECT dispositivo_id, MAX(created_at) AS ultima_at
            FROM lecturas GROUP BY dispositivo_id
          ) l ON l.dispositivo_id=d2.id
        ) contact ON contact.id=d.id
        WHERE COALESCE(d.ubicacion_id,z.ubicacion_id)=? ORDER BY d.nombre,d.id`, [locationId]),
      pool.query(`SELECT s.id, s.event_type, s.enabled, s.battery_threshold, n.dispositivo_id
        FROM alert_subscription s LEFT JOIN alert_subscription_node n ON n.subscription_id=s.id
        WHERE s.ubicacion_id=? ORDER BY s.id`, [locationId]),
      pool.query("SELECT email, enabled FROM alert_subscription_recipient WHERE ubicacion_id=? ORDER BY email", [locationId]),
    ]);
    if (!locationRows.length) return res.status(404).json({ error: "No se encontró la ubicación" });
    const eventos = [...EVENT_TYPES].map((eventType) => {
      const rows = subscriptionRows.filter((row) => row.event_type === eventType);
      return {
        event_type: eventType,
        enabled: Boolean(rows[0]?.enabled),
        battery_threshold: Number(rows[0]?.battery_threshold ?? 20),
        node_ids: rows.filter((row) => row.dispositivo_id !== null).map((row) => Number(row.dispositivo_id)),
      };
    });
    const [incidents] = await pool.query(`SELECT i.id, i.event_type, i.status, i.observed_value, i.opened_at,
        d.id AS dispositivo_id, d.nombre AS dispositivo, z.zona,
        COALESCE(delivery.correo_estado,'SIN_DESTINATARIO') AS correo_estado
      FROM alert_incident i JOIN alert_subscription s ON s.id=i.subscription_id
      JOIN dispositivo d ON d.id=i.dispositivo_id LEFT JOIN zona z ON z.id=d.zona_id
      LEFT JOIN (SELECT incident_id,
        CASE WHEN SUM(status='FAILED' AND (last_error IS NULL OR last_error NOT IN ('RECIPIENT_REMOVED_BEFORE_DELIVERY','SUBSCRIPTION_CHANGED_BEFORE_DELIVERY')))>0 THEN 'FAILED'
          WHEN SUM(status='PENDING')>0 THEN 'PENDING'
          WHEN COUNT(*)>0 AND SUM(status='SENT')=COUNT(*) THEN 'SENT'
          ELSE 'SIN_DESTINATARIO' END AS correo_estado
        FROM alert_email_outbox GROUP BY incident_id) delivery ON delivery.incident_id=i.id
      WHERE s.ubicacion_id=? AND i.status='OPEN' ORDER BY i.opened_at DESC`, [locationId]);
    res.json({
      ubicacion: locationRows[0],
      nodos: nodeRows,
      correos: recipientRows.map((row) => row.email),
      destinatarios: recipientRows.map((row) => ({ email: row.email, enabled: Boolean(row.enabled) })),
      eventos,
      alertas_activas: incidents,
      correo_configurado: correoConfigurado(),
    });
  } catch (error) {
    console.error("Error al consultar alertas:", error.message);
    res.status(500).json({ error: "No fue posible cargar la configuración de alertas" });
  }
});

router.get("/activas", async (req, res) => {
  const locationId = Number(req.query.ubicacion_id);
  if (!Number.isSafeInteger(locationId) || locationId < 1) return res.status(400).json({ error: "Seleccione una ubicación válida" });
  try {
    const [incidents] = await pool.query(`SELECT i.id,i.event_type,i.status,i.observed_value,i.opened_at,
        d.id AS dispositivo_id,d.nombre AS dispositivo,z.zona,
        COALESCE(delivery.correo_estado,'SIN_DESTINATARIO') AS correo_estado
      FROM alert_incident i JOIN alert_subscription s ON s.id=i.subscription_id
      JOIN dispositivo d ON d.id=i.dispositivo_id LEFT JOIN zona z ON z.id=d.zona_id
      LEFT JOIN (SELECT incident_id,
        CASE WHEN SUM(status='FAILED' AND (last_error IS NULL OR last_error NOT IN ('RECIPIENT_REMOVED_BEFORE_DELIVERY','SUBSCRIPTION_CHANGED_BEFORE_DELIVERY')))>0 THEN 'FAILED'
          WHEN SUM(status='PENDING')>0 THEN 'PENDING'
          WHEN COUNT(*)>0 AND SUM(status='SENT')=COUNT(*) THEN 'SENT'
          ELSE 'SIN_DESTINATARIO' END AS correo_estado
        FROM alert_email_outbox GROUP BY incident_id) delivery ON delivery.incident_id=i.id
      WHERE s.ubicacion_id=? AND i.status='OPEN' ORDER BY i.opened_at DESC`, [locationId]);
    res.json({ alertas_activas: incidents });
  } catch (error) {
    console.error("Error al consultar las alertas activas:", error.message);
    res.status(500).json({ error: "No fue posible actualizar las alertas activas" });
  }
});

router.put("/configuracion/:ubicacionId", async (req, res) => {
  const locationId = Number(req.params.ubicacionId);
  if (!Number.isSafeInteger(locationId) || locationId < 1) return res.status(400).json({ error: "Seleccione una ubicación válida" });
  const correoList = req.body?.correos ?? (Array.isArray(req.body?.destinatarios)
    ? req.body.destinatarios.map((item) => typeof item === "string" ? item : item?.email)
    : undefined);
  const recipients = normalizarCorreos(correoList);
  const recipientSettings = normalizarDestinatarios(req.body?.destinatarios, req.body?.correos);
  const eventConfig = validarEventos(req.body?.eventos);
  if (recipients.error) return res.status(400).json({ error: recipients.error });
  if (recipientSettings.error) return res.status(400).json({ error: recipientSettings.error });
  if (eventConfig.error) return res.status(400).json({ error: eventConfig.error });
  const enabledEvents = eventConfig.eventos.filter((item) => item.enabled);
  if (enabledEvents.some((item) => !item.node_ids.length)) return res.status(400).json({ error: "Seleccione al menos un nodo para cada tipo de alerta habilitado" });

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[locations], [nodes]] = await Promise.all([
      connection.query("SELECT id FROM ubicacion WHERE id=? FOR UPDATE", [locationId]),
      connection.query(`SELECT d.id,d.tipo_alimentacion FROM dispositivo d LEFT JOIN zona z ON z.id=d.zona_id
        WHERE COALESCE(d.ubicacion_id,z.ubicacion_id)=? FOR UPDATE`, [locationId]),
    ]);
    if (!locations.length) { await connection.rollback(); return res.status(404).json({ error: "No se encontró la ubicación" }); }
    const validNodes = new Map(nodes.map((node) => [Number(node.id), node]));
    if (eventConfig.eventos.some((item) => item.node_ids.some((id) => !validNodes.has(id)))) {
      await connection.rollback();
      return res.status(400).json({ error: "Todos los nodos seleccionados deben pertenecer a esta ubicación" });
    }
    const batteryEvent = eventConfig.eventos.find((item) => item.event_type === ALERT_EVENT_TYPES.LOW_BATTERY);
    if (batteryEvent.node_ids.some((id) => validNodes.get(id)?.tipo_alimentacion !== "BATERIA")) {
      await connection.rollback();
      return res.status(400).json({ error: "La alerta de batería solo puede asignarse a nodos alimentados por batería" });
    }

    const recipientEmails = recipientSettings.destinatarios.map((item) => item.email);
    if (recipientEmails.length) {
      await connection.query(`DELETE FROM alert_subscription_recipient WHERE ubicacion_id=?
        AND email NOT IN (${recipientEmails.map(() => "?").join(",")})`, [locationId, ...recipientEmails]);
    } else {
      await connection.query("DELETE FROM alert_subscription_recipient WHERE ubicacion_id=?", [locationId]);
    }
    for (const recipient of recipientSettings.destinatarios) {
      await connection.query(`INSERT INTO alert_subscription_recipient (ubicacion_id,email,enabled) VALUES (?,?,?)
        ON DUPLICATE KEY UPDATE enabled=VALUES(enabled)`, [locationId, recipient.email, recipient.enabled ? 1 : 0]);
    }

    for (const item of eventConfig.eventos) {
      const [existing] = await connection.query("SELECT id FROM alert_subscription WHERE ubicacion_id=? AND event_type=? FOR UPDATE", [locationId, item.event_type]);
      let subscriptionId;
      if (existing.length) {
        subscriptionId = Number(existing[0].id);
        await connection.query("UPDATE alert_subscription SET enabled=?,battery_threshold=? WHERE id=?", [item.enabled ? 1 : 0, item.battery_threshold, subscriptionId]);
      } else {
        const [inserted] = await connection.query("INSERT INTO alert_subscription (ubicacion_id,event_type,enabled,battery_threshold) VALUES (?,?,?,?)", [locationId, item.event_type, item.enabled ? 1 : 0, item.battery_threshold]);
        subscriptionId = Number(inserted.insertId);
      }
      await connection.query("DELETE FROM alert_subscription_node WHERE subscription_id=?", [subscriptionId]);
      for (const deviceId of item.node_ids) {
        await connection.query("INSERT INTO alert_subscription_node (subscription_id,dispositivo_id) VALUES (?,?)", [subscriptionId, deviceId]);
      }
    }
    // Revoke queued messages against the configuration that will become active.
    await connection.query(`UPDATE alert_email_outbox o
      JOIN alert_incident i ON i.id=o.incident_id
      JOIN alert_subscription s ON s.id=i.subscription_id
      SET o.status='FAILED',o.last_error=CASE
        WHEN NOT EXISTS (SELECT 1 FROM alert_subscription_recipient r
          WHERE r.ubicacion_id=s.ubicacion_id AND r.email=o.recipient_email)
          THEN 'RECIPIENT_REMOVED_BEFORE_DELIVERY'
        ELSE 'SUBSCRIPTION_CHANGED_BEFORE_DELIVERY' END
      WHERE s.ubicacion_id=? AND o.status IN ('PENDING','FAILED')
        AND (s.enabled=0
          OR NOT EXISTS (SELECT 1 FROM alert_subscription_recipient r
            WHERE r.ubicacion_id=s.ubicacion_id AND r.email=o.recipient_email AND r.enabled=1)
          OR NOT EXISTS (SELECT 1 FROM alert_subscription_node n
            WHERE n.subscription_id=s.id AND n.dispositivo_id=i.dispositivo_id))`, [locationId]);
    await connection.commit();
    res.json({ ok: true, correo_configurado: correoConfigurado() });
  } catch (error) {
    await connection.rollback().catch(() => {});
    console.error("Error al guardar alertas:", error.message);
    res.status(500).json({ error: "No fue posible guardar las suscripciones" });
  } finally {
    connection.release();
  }
});

router.post("/activas/:incidenciaId/reintentar", async (req, res) => {
  if (!correoConfigurado()) return res.status(503).json({ error: "Configure el servicio de correo antes de reintentar" });
  const incidentId = Number(req.params.incidenciaId);
  const locationId = Number(req.body?.ubicacion_id);
  if (!Number.isSafeInteger(incidentId) || incidentId < 1 || !Number.isSafeInteger(locationId) || locationId < 1) {
    return res.status(400).json({ error: "La alerta o ubicación seleccionada no es válida" });
  }
  try {
    const [result] = await pool.query(`UPDATE alert_email_outbox o
      JOIN alert_incident i ON i.id=o.incident_id
      JOIN alert_subscription s ON s.id=i.subscription_id
      SET o.status='PENDING',o.attempts=0,o.next_attempt_at=NOW(),o.last_error=NULL
      WHERE o.incident_id=? AND o.status='FAILED'
        AND (o.last_error IS NULL OR o.last_error NOT IN ('RECIPIENT_REMOVED_BEFORE_DELIVERY','SUBSCRIPTION_CHANGED_BEFORE_DELIVERY'))
        AND i.status='OPEN' AND s.ubicacion_id=?`, [incidentId, locationId]);
    if (!result.affectedRows) return res.status(409).json({ error: "La alerta ya no tiene correos fallidos que reintentar" });
    res.json({ ok: true, reintentos: result.affectedRows });
  } catch (error) {
    console.error("Error al reintentar correo de alerta:", error.message);
    res.status(500).json({ error: "No fue posible reintentar el correo" });
  }
});

// Mensaje para el administrador según la causa; nunca incluye credenciales.
function mensajeErrorCorreo(codigo) {
  if (codigo === "GMAIL_TOKEN_EXPIRED") return "Google rechazó el permiso para enviar correos: el token de Gmail venció o se revocó. Genere uno nuevo y actualice GMAIL_OAUTH_REFRESH_TOKEN en el servidor (vea docs/ALERTAS_CORREO.md).";
  if (/^GMAIL_TOKEN_HTTP_401$/.test(codigo)) return "Google no reconoce el cliente OAuth. Revise GMAIL_OAUTH_CLIENT_ID y GMAIL_OAUTH_CLIENT_SECRET en el servidor.";
  if (/^GMAIL_SEND_HTTP_403$/.test(codigo)) return "Google no permite enviar con esta cuenta. Revise que el token tenga el permiso gmail.send y que GMAIL_FROM sea la misma cuenta que lo autorizó.";
  if (/NETWORK_ERROR$/.test(codigo)) return "El servidor no pudo conectarse con el servicio de correo. Inténtelo de nuevo en unos minutos.";
  return "No se pudo enviar el correo de prueba. Revise la configuración del servicio de correo.";
}

router.post("/correo-prueba", async (req, res) => {
  if (!correoConfigurado()) return res.status(503).json({ error: "El servidor aún no tiene un servicio de correo configurado" });
  const recipient = String(req.body?.correo || "").trim().toLowerCase();
  if (recipient.length > 254 || !EMAIL_PATTERN.test(recipient)) return res.status(400).json({ error: "Indique un correo válido para la prueba" });
  try {
    await enviarCorreo({
      to: recipient,
      subject: "Prueba de correo de Monitorin",
      text: "Este es un correo de prueba solicitado desde la configuración de alertas de Monitorin. No se generó por una alerta de dispositivo.",
    });
    res.json({ ok: true });
  } catch (error) {
    const codigo = String(error?.code || "EMAIL_SEND_ERROR");
    console.error("Falló el envío de correo de prueba:", codigo);
    res.status(502).json({ codigo, error: mensajeErrorCorreo(codigo) });
  }
});

export { normalizarCorreos, normalizarDestinatarios, validarEventos };
export default router;
