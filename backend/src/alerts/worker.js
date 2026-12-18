import { pool } from "../db.js";
import { enviarCorreo, correoConfigurado } from "./mailer.js";
import { ALERT_EVENT_TYPES, evaluateNodeAlerts } from "./rules.js";
import { buildAlertMessage } from "./message.js";

const ALERT_LOCK_NAME = "monitorin_alerts_cycle_v1";
const MAX_DELIVERY_ATTEMPTS = 8;

function incidentKey(subscriptionId, deviceId, eventType) {
  return `${subscriptionId}:${deviceId}:${eventType}`;
}

function eventLabel(eventType) {
  return eventType === ALERT_EVENT_TYPES.LOW_BATTERY ? "Batería baja" : "Sin comunicación";
}

function pollIntervalMs(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(15000, Math.min(300000, parsed)) : 60000;
}

function emailErrorCode(error) {
  const code = String(error?.code || "EMAIL_SEND_ERROR").replace(/[^A-Z0-9_-]/gi, "").slice(0, 40);
  return code || "EMAIL_SEND_ERROR";
}

export async function sendPending(connection, {
  correoListo = correoConfigurado,
  enviar = enviarCorreo,
} = {}) {
  // Reconcile queued messages with the current incident and subscription state.
  await connection.query(`UPDATE alert_email_outbox o
    JOIN alert_incident i ON i.id=o.incident_id
    JOIN alert_subscription s ON s.id=i.subscription_id
    SET o.status='FAILED',o.last_error=CASE
      WHEN i.status='RESOLVED' THEN 'INCIDENT_RESOLVED_BEFORE_DELIVERY'
      WHEN s.enabled=0 THEN 'SUBSCRIPTION_CHANGED_BEFORE_DELIVERY'
      WHEN NOT EXISTS (SELECT 1 FROM alert_subscription_recipient r
        WHERE r.ubicacion_id=s.ubicacion_id AND r.email=o.recipient_email AND r.enabled=1)
        THEN 'RECIPIENT_REMOVED_BEFORE_DELIVERY'
      ELSE 'SUBSCRIPTION_CHANGED_BEFORE_DELIVERY' END
    WHERE o.status IN ('PENDING','FAILED') AND (i.status='RESOLVED' OR s.enabled=0
      OR NOT EXISTS (SELECT 1 FROM alert_subscription_recipient r
        WHERE r.ubicacion_id=s.ubicacion_id AND r.email=o.recipient_email AND r.enabled=1)
      OR NOT EXISTS (SELECT 1 FROM alert_subscription_node n
        WHERE n.subscription_id=s.id AND n.dispositivo_id=i.dispositivo_id))`);
  if (!correoListo()) return;
  const [pending] = await connection.query(`SELECT o.id, o.incident_id, o.recipient_email, o.attempts
    FROM alert_email_outbox o JOIN alert_incident i ON i.id=o.incident_id
    JOIN alert_subscription s ON s.id=i.subscription_id
    JOIN alert_subscription_recipient r ON r.ubicacion_id=s.ubicacion_id AND r.email=o.recipient_email AND r.enabled=1
    JOIN alert_subscription_node n ON n.subscription_id=s.id AND n.dispositivo_id=i.dispositivo_id
    WHERE o.status='PENDING' AND i.status='OPEN' AND s.enabled=1 AND o.next_attempt_at<=NOW()
    ORDER BY o.created_at,o.id LIMIT 20`);
  for (const message of pending) {
    const [rows] = await connection.query(`SELECT i.event_type,i.observed_value,i.opened_at,UNIX_TIMESTAMP(i.opened_at)*1000 AS opened_ms,
      d.nombre AS nodo,u.nombre AS ubicacion,z.zona AS zona,
      CASE WHEN d.ultimo_heartbeat_at IS NULL AND d.ultima_comunicacion IS NULL AND l.ultima_at IS NULL THEN NULL
        ELSE UNIX_TIMESTAMP(GREATEST(COALESCE(d.ultimo_heartbeat_at,'1970-01-02'),
          COALESCE(d.ultima_comunicacion,'1970-01-02'),COALESCE(l.ultima_at,'1970-01-02')))*1000 END AS contact_ms
      FROM alert_incident i JOIN dispositivo d ON d.id=i.dispositivo_id
      JOIN alert_subscription s ON s.id=i.subscription_id JOIN ubicacion u ON u.id=s.ubicacion_id
      LEFT JOIN zona z ON z.id=d.zona_id
      LEFT JOIN (SELECT dispositivo_id,MAX(created_at) AS ultima_at FROM lecturas GROUP BY dispositivo_id) l
        ON l.dispositivo_id=d.id
      WHERE i.id=? LIMIT 1`, [message.incident_id]);
    if (!rows.length) {
      await connection.query("UPDATE alert_email_outbox SET status='FAILED',last_error='INCIDENT_NOT_FOUND' WHERE id=?", [message.id]);
      continue;
    }
    const incident = rows[0];
    const { subject, text, html } = buildAlertMessage(incident, eventLabel(incident.event_type));
    const attempts = Number(message.attempts) + 1;
    try {
      await enviar({ to: message.recipient_email, subject, text, html });
      await connection.query("UPDATE alert_email_outbox SET status='SENT',attempts=?,sent_at=NOW(),last_error=NULL WHERE id=?", [attempts, message.id]);
    } catch (error) {
      const state = attempts >= MAX_DELIVERY_ATTEMPTS ? "FAILED" : "PENDING";
      const delay = Math.min(3600, 30 * (2 ** Math.min(attempts - 1, 7)));
      await connection.query(`UPDATE alert_email_outbox SET status=?,attempts=?,
        next_attempt_at=DATE_ADD(NOW(),INTERVAL ? SECOND),last_error=? WHERE id=?`,
      [state, attempts, delay, emailErrorCode(error), message.id]);
      console.error("No se pudo entregar un correo de alerta:", emailErrorCode(error));
    }
  }
}

export async function runAlertCycle() {
  const connection = await pool.getConnection();
  let locked = false;
  let transactionStarted = false;
  try {
    const [lock] = await connection.query("SELECT GET_LOCK(?,0) AS acquired", [ALERT_LOCK_NAME]);
    locked = Number(lock[0]?.acquired) === 1;
    if (!locked) return;

    await connection.beginTransaction();
    transactionStarted = true;
    const [settingsRows] = await connection.query(`SELECT s.id,s.ubicacion_id,s.event_type,s.enabled,s.battery_threshold,
        n.dispositivo_id,r.email,r.enabled AS recipient_enabled FROM alert_subscription s
      LEFT JOIN alert_subscription_node n ON n.subscription_id=s.id
      LEFT JOIN alert_subscription_recipient r ON r.ubicacion_id=s.ubicacion_id
      ORDER BY s.id,n.dispositivo_id,r.email`);
    const [nodes] = await connection.query(`SELECT d.id,d.nombre,d.estado,d.tipo_alimentacion,d.bateria_porcentaje,
        d.intervalo_lectura_segundos,d.created_at,COALESCE(d.ubicacion_id,z.ubicacion_id) AS ubicacion_id,
        CASE WHEN contact.last_at IS NULL THEN TIMESTAMPDIFF(SECOND,d.created_at,NOW())
          ELSE TIMESTAMPDIFF(SECOND,CAST(contact.last_at AS DATETIME),NOW()) END AS seconds_since_contact,
        CASE WHEN d.bateria_actualizada_at IS NULL THEN NULL
          ELSE TIMESTAMPDIFF(SECOND,d.bateria_actualizada_at,NOW()) END AS battery_age_seconds
      FROM dispositivo d LEFT JOIN zona z ON z.id=d.zona_id
      LEFT JOIN (
        SELECT d2.id,CASE
          WHEN d2.ultimo_heartbeat_at IS NULL AND d2.ultima_comunicacion IS NULL AND l.ultima_at IS NULL THEN NULL
          ELSE GREATEST(COALESCE(d2.ultimo_heartbeat_at,'1970-01-01 00:00:01'),
            COALESCE(d2.ultima_comunicacion,'1970-01-01 00:00:01'),COALESCE(l.ultima_at,'1970-01-01 00:00:01'))
        END AS last_at
        FROM dispositivo d2 LEFT JOIN (
          SELECT dispositivo_id,MAX(created_at) AS ultima_at FROM lecturas GROUP BY dispositivo_id
        ) l ON l.dispositivo_id=d2.id
      ) contact ON contact.id=d.id`);
    const [openIncidents] = await connection.query("SELECT id,subscription_id,dispositivo_id,event_type FROM alert_incident WHERE status='OPEN' FOR UPDATE");

    const settings = new Map();
    for (const row of settingsRows) {
      const id = Number(row.id);
      if (!settings.has(id)) settings.set(id, { ...row, nodeIds: new Set(), recipients: new Set() });
      const setting = settings.get(id);
      if (row.dispositivo_id !== null) setting.nodeIds.add(Number(row.dispositivo_id));
      if (row.email && Number(row.recipient_enabled)) setting.recipients.add(String(row.email));
    }
    const nodeMap = new Map(nodes.map((node) => [Number(node.id), node]));
    const expectedActive = new Set();
    for (const setting of settings.values()) {
      if (!Number(setting.enabled)) continue;
      for (const deviceId of setting.nodeIds) {
        const node = nodeMap.get(deviceId);
        if (!node || Number(node.ubicacion_id) !== Number(setting.ubicacion_id)) continue;
        const match = evaluateNodeAlerts(node, {
          batteryThreshold: setting.battery_threshold,
        })
          .find((alert) => alert.event_type === setting.event_type);
        if (!match) continue;
        const key = incidentKey(setting.id, deviceId, setting.event_type);
        expectedActive.add(key);
        const existing = openIncidents.find((incident) => incidentKey(incident.subscription_id, incident.dispositivo_id, incident.event_type) === key);
        if (existing) {
          await connection.query("UPDATE alert_incident SET observed_value=? WHERE id=?", [match.observed_value, existing.id]);
          continue;
        }
        const [created] = await connection.query(`INSERT INTO alert_incident
          (subscription_id,dispositivo_id,event_type,status,observed_value,opened_at)
          VALUES (?,?,?,'OPEN',?,NOW())`, [setting.id, deviceId, setting.event_type, match.observed_value]);
        for (const email of setting.recipients) {
          await connection.query(`INSERT IGNORE INTO alert_email_outbox (incident_id,recipient_email,status,next_attempt_at)
            VALUES (?,?,'PENDING',NOW())`, [created.insertId, email]);
        }
      }
    }
    for (const incident of openIncidents) {
      const key = incidentKey(incident.subscription_id, incident.dispositivo_id, incident.event_type);
      if (!expectedActive.has(key)) {
        await connection.query("UPDATE alert_incident SET status='RESOLVED',resolved_at=NOW() WHERE id=? AND status='OPEN'", [incident.id]);
      }
    }
    await connection.commit();
    transactionStarted = false;
    await sendPending(connection);
  } catch (error) {
    if (transactionStarted) await connection.rollback().catch(() => {});
    console.error("No se pudo revisar el ciclo de alertas:", error.message);
  } finally {
    if (locked) await connection.query("SELECT RELEASE_LOCK(?)", [ALERT_LOCK_NAME]).catch(() => {});
    connection.release();
  }
}

export function startAlertMonitor() {
  const interval = pollIntervalMs(process.env.ALERTS_POLL_INTERVAL_MS);
  let stopped = false;
  let timer;
  const run = () => {
    if (stopped) return;
    void runAlertCycle().finally(() => {
      if (!stopped) {
        timer = setTimeout(run, interval);
        timer.unref?.();
      }
    });
  };
  timer = setTimeout(run, 5000);
  timer.unref?.();
  return () => { stopped = true; clearTimeout(timer); };
}
