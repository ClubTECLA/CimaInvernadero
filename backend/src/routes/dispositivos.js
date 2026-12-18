import { siguienteFirmwareNodeId } from "../utils/firmwareNodeId.js";
import { isAllowedSampleInterval, describeSampleIntervalRange } from "../utils/sampleInterval.js";
import { Router } from "express";
import { pool } from "../db.js";

import { verificarToken } from "../middleware/auth.js";

const estadosValidos = [
  "OPERATIVO",
  "INACTIVO",
  "EN MANTENIMIENTO",
];

const categoriasComponente = {
  sensor: { tabla: "sensor", categoria: "SENSOR" },
  actuador: { tabla: "actuador", categoria: "ACTUADOR" },
};

function validarUbicacion(ubicacion) {
  if (!ubicacion || typeof ubicacion !== "object") return null;
  const coordenadas = [ubicacion.largo, ubicacion.ancho, ubicacion.altura].map(Number);
  const ubicacionId = ubicacion.ubicacion_id === undefined || ubicacion.ubicacion_id === null || ubicacion.ubicacion_id === ""
    ? null
    : Number(ubicacion.ubicacion_id);
  if (
    [ubicacion.largo, ubicacion.ancho, ubicacion.altura].some(
      (valor) => valor === undefined || valor === null || valor === "",
    ) || coordenadas.some((valor) => !Number.isFinite(valor) || valor < 0) ||
    (ubicacionId !== null && (!Number.isInteger(ubicacionId) || ubicacionId <= 0))
  ) {
    return null;
  }
  return { ubicacion_id: ubicacionId, largo: coordenadas[0], ancho: coordenadas[1], altura: coordenadas[2] };
}

function coordenadasDentroDelSitio(coordenadas, sitio) {
  return coordenadas.largo <= Number(sitio.largo) &&
    coordenadas.ancho <= Number(sitio.ancho) &&
    coordenadas.altura <= Number(sitio.altura);
}

function normalizarMacAddress(valor) {
  if (valor === undefined) return undefined;
  if (valor === null || String(valor).trim() === "") return null;
  const limpia = String(valor).trim().replace(/[:-]/g, "").toUpperCase();
  if (!/^[0-9A-F]{12}$/.test(limpia)) return undefined;
  return limpia.match(/.{2}/g).join(":");
}


function estadoComponenteValido(estado, categoria) {
  return estadosValidos.includes(estado) || (categoria === "SENSOR" && estado === "RETIRADO");
}

async function buscarZonaPorUbicacion(connection, ubicacion, ubicacionId = ubicacion.ubicacion_id) {
  const filtroUbicacion = ubicacionId ? "AND ubicacion_id = ?" : "";
  const parametros = [ubicacion.largo, ubicacion.largo, ubicacion.ancho, ubicacion.ancho, ubicacion.altura, ubicacion.altura];
  if (ubicacionId) parametros.push(ubicacionId);
  const [zonas] = await connection.query(
    `SELECT id, zona
     FROM zona
     WHERE largo_inicio IS NOT NULL AND largo_fin IS NOT NULL
       AND ancho_inicio IS NOT NULL AND ancho_fin IS NOT NULL
       AND ? >= largo_inicio AND ? <= largo_fin
       AND ? >= ancho_inicio AND ? <= ancho_fin
       AND (altura_inicio IS NULL OR ? >= altura_inicio)
       AND (altura_fin IS NULL OR ? <= altura_fin)
       ${filtroUbicacion}
     ORDER BY largo_inicio DESC, ancho_inicio DESC
     LIMIT 1`,
    parametros,
  );
  return zonas[0] || null;
}

function validarRutaImagen(imagePath) {
  if (imagePath === null || imagePath === undefined || imagePath === "") {
    return imagePath === "" ? null : imagePath;
  }
  return typeof imagePath === "string" &&
    /^\/uploads\/dispositivos\/[A-Za-z0-9._-]+\.(?:jpg|jpeg|png|webp)$/i.test(imagePath)
    ? imagePath
    : undefined;
}

const router = Router();

// La dirección MAC es información administrativa y no se expone en el listado público.
router.get("/nodos/:id/configuracion", verificarToken, async (req, res) => {
  try {
    const [rows] = await pool.query(
      "SELECT id, firmware_node_id, mac_address FROM dispositivo WHERE id = ?",
      [req.params.id],
    );
    if (!rows.length) return res.status(404).json({ error: "Nodo no encontrado" });
    res.json(rows[0]);
  } catch (error) {
    console.error("Error al consultar la configuración privada del nodo:", error.message);
    res.status(500).json({ error: "No fue posible consultar la dirección MAC del nodo" });
  }
});

router.get("/actuadores", async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT a.id, a.nombre, a.estado, a.encendido, a.control_automatico_activo, t.nombre AS tipo_dispositivo,
             d.id AS nodo_id, d.nombre AS nodo, z.zona,
             d.tipo_alimentacion, d.intervalo_lectura_segundos,
             d.bateria_porcentaje, d.bateria_millivolts, d.ultimo_heartbeat_at AS ultima_comunicacion
      FROM actuador a
      JOIN dispositivo d ON d.id = a.dispositivo_id
      LEFT JOIN tipo_dispositivo t ON t.id = a.tipo_dispositivo_id
      LEFT JOIN zona z ON z.id = d.zona_id
      ORDER BY d.nombre, a.id
    `);
    res.json(rows);
  } catch (error) {
    console.error("Error al consultar actuadores:", error.message);
    res.status(500).json({ error: "Error al consultar actuadores registrados en nodos" });
  }
});

router.get("/nodos/:id/componentes", async (req, res) => {
  try {
    // Fail-safe: una tarea no puede permanecer activa si su actuador o sensor dejó de estar operativo.
    await pool.query(`
      UPDATE actuador a
      LEFT JOIN actuador_regla r ON r.actuador_id = a.id
      LEFT JOIN sensor s ON s.id = r.sensor_id
      SET a.control_automatico_activo = 0
      WHERE a.dispositivo_id = ? AND a.control_automatico_activo = 1
        AND (a.estado <> 'OPERATIVO' OR s.estado IS NULL OR s.estado <> 'OPERATIVO')
    `, [req.params.id]);
    const [componentes] = await pool.query(`
      SELECT s.id, s.dispositivo_id AS nodo_id, s.tipo_dispositivo_id AS tipo_id,
             s.nombre, s.nombre_personalizado, s.estado, NULL AS encendido, NULL AS control_automatico_activo,
             t.nombre AS tipo, COALESCE(t.categoria, 'SENSOR') AS categoria,
             COALESCE(GROUP_CONCAT(DISTINCT td.nombre ORDER BY td.id SEPARATOR ', '), '') AS tipos_dato
      FROM sensor s
      LEFT JOIN tipo_dispositivo t ON t.id = s.tipo_dispositivo_id
      LEFT JOIN tipo_dispositivo_tipo_dato m ON m.tipo_dispositivo_id = t.id
      LEFT JOIN tipo_dato td ON td.id = m.tipo_dato_id
      WHERE s.dispositivo_id = ? AND s.estado <> 'RETIRADO'
      GROUP BY s.id
      UNION ALL
      SELECT a.id, a.dispositivo_id AS nodo_id, a.tipo_dispositivo_id AS tipo_id,
             a.nombre, NULL AS nombre_personalizado, a.estado, a.encendido, a.control_automatico_activo,
             t.nombre AS tipo, 'ACTUADOR' AS categoria, '' AS tipos_dato
      FROM actuador a
      LEFT JOIN tipo_dispositivo t ON t.id = a.tipo_dispositivo_id
      WHERE a.dispositivo_id = ?
      ORDER BY categoria, tipo, id
    `, [req.params.id, req.params.id]);
    res.json(componentes);
  } catch (error) {
    console.error("Error al consultar los componentes del nodo:", error.message);
    res.status(500).json({ error: "No fue posible consultar los componentes del nodo" });
  }
});

router.get("/nodos/:nodoId/actuadores/:actuadorId/reglas", async (req, res) => {
  try {
    const [reglas] = await pool.query(`
      SELECT r.id, r.sensor_id, r.tipo_dato_id, r.valor_minimo, r.valor_maximo,
             r.modo, s.nombre AS sensor, s.estado AS sensor_estado,
             td.nombre AS tipo_dato, td.unidad
      FROM actuador_regla r
      JOIN actuador a ON a.id = r.actuador_id
      JOIN sensor s ON s.id = r.sensor_id
      JOIN tipo_dato td ON td.id = r.tipo_dato_id
      WHERE a.id = ? AND a.dispositivo_id = ?
      ORDER BY r.id
    `, [req.params.actuadorId, req.params.nodoId]);
    const [actuador] = await pool.query(
      "SELECT id FROM actuador WHERE id = ? AND dispositivo_id = ?",
      [req.params.actuadorId, req.params.nodoId],
    );
    if (!actuador.length) return res.status(404).json({ error: "Actuador no encontrado en este nodo" });
    res.json(reglas);
  } catch (error) {
    console.error("Error al consultar reglas del actuador:", error.message);
    res.status(500).json({ error: "No fue posible consultar las reglas del actuador" });
  }
});

router.put("/nodos/:nodoId/actuadores/:actuadorId/reglas", verificarToken, async (req, res) => {
  const { reglas } = req.body;
  if (!Array.isArray(reglas) || reglas.length < 1) {
    return res.status(400).json({ error: "Asocia al menos un sensor con límites mínimo y máximo" });
  }
  if (reglas.some((regla) => !regla ||
    [regla.sensor_id, regla.tipo_dato_id, regla.valor_minimo, regla.valor_maximo, regla.modo]
      .some((valor) => valor === undefined || valor === null || valor === "")
  )) {
    return res.status(400).json({ error: "Cada regla requiere sensor, dato, mínimo, máximo y condición de activación" });
  }

  const normalizadas = reglas.map((regla) => ({
    sensor_id: Number(regla?.sensor_id),
    tipo_dato_id: Number(regla?.tipo_dato_id),
    valor_minimo: Number(regla?.valor_minimo),
    valor_maximo: Number(regla?.valor_maximo),
    modo: regla?.modo,
  }));
  if (normalizadas.some((regla) =>
    !Number.isInteger(regla.sensor_id) || regla.sensor_id < 1 ||
    !Number.isInteger(regla.tipo_dato_id) || regla.tipo_dato_id < 1 ||
    !Number.isFinite(regla.valor_minimo) || !Number.isFinite(regla.valor_maximo) ||
    regla.valor_minimo >= regla.valor_maximo ||
    !["ACTIVAR_DEBAJO", "ACTIVAR_ENCIMA"].includes(regla.modo)
  )) {
    return res.status(400).json({ error: "Deben revisarse los sensores, los valores mínimo y máximo, y la condición de activación" });
  }
  const claves = normalizadas.map((regla) => `${regla.sensor_id}:${regla.tipo_dato_id}`);
  if (new Set(claves).size !== claves.length) {
    return res.status(400).json({ error: "No se permite repetir el mismo dispositivo sensor y tipo de dato en una misma tarea" });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [nodo] = await connection.query(
      "SELECT id FROM dispositivo WHERE id = ? FOR UPDATE",
      [req.params.nodoId],
    );
    if (!nodo.length) {
      await connection.rollback();
      return res.status(404).json({ error: "Nodo no encontrado" });
    }
    const [actuador] = await connection.query(
      "SELECT id, tipo_dispositivo_id FROM actuador WHERE id = ? AND dispositivo_id = ? FOR UPDATE",
      [req.params.actuadorId, req.params.nodoId],
    );
    if (!actuador.length) {
      await connection.rollback();
      return res.status(404).json({ error: "Actuador no encontrado en este nodo" });
    }
    for (const regla of normalizadas) {
      const [sensorDato] = await connection.query(`
        SELECT s.id
        FROM sensor s
        JOIN tipo_dispositivo_tipo_dato m ON m.tipo_dispositivo_id = s.tipo_dispositivo_id
        WHERE s.id = ? AND s.dispositivo_id = ? AND m.tipo_dato_id = ?
      `, [regla.sensor_id, req.params.nodoId, regla.tipo_dato_id]);
      if (!sensorDato.length) {
        await connection.rollback();
        return res.status(400).json({ error: "Cada regla debe usar un sensor y tipo de dato asignados al mismo nodo" });
      }
    }

    await connection.query("DELETE FROM actuador_regla WHERE actuador_id = ?", [req.params.actuadorId]);
    await connection.query(
      `INSERT INTO actuador_regla
       (actuador_id, sensor_id, tipo_dato_id, valor_minimo, valor_maximo, modo)
       VALUES ?`,
      [normalizadas.map((regla) => [req.params.actuadorId, regla.sensor_id, regla.tipo_dato_id, regla.valor_minimo, regla.valor_maximo, regla.modo])],
    );
    await connection.commit();
    res.json({ message: "Reglas guardadas", total: normalizadas.length });
  } catch (error) {
    await connection.rollback();
    console.error("Error al guardar reglas del actuador:", error.message);
    res.status(500).json({ error: "No fue posible guardar las reglas del actuador" });
  } finally {
    connection.release();
  }
});

router.post("/nodos/:id/componentes", verificarToken, async (req, res) => {
  const { tipo_id, estado = "OPERATIVO" } = req.body;
  if (!Number.isInteger(Number(tipo_id)) || Number(tipo_id) < 1) return res.status(400).json({ error: "Selecciona un tipo de componente válido" });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [nodo] = await connection.query("SELECT id FROM dispositivo WHERE id = ? FOR UPDATE", [req.params.id]);
    if (!nodo.length) { await connection.rollback(); return res.status(404).json({ error: "Nodo no encontrado" }); }
    const [tipo] = await connection.query("SELECT id, nombre, categoria FROM tipo_dispositivo WHERE id = ?", [tipo_id]);
    if (!tipo.length) { await connection.rollback(); return res.status(404).json({ error: "Tipo de componente no encontrado" }); }
    if (!estadoComponenteValido(estado, tipo[0].categoria)) { await connection.rollback(); return res.status(400).json({ error: "Estado de componente no válido; Fallando es automático y Retirado conserva el historial del sensor" }); }
    const tabla = tipo[0].categoria === "ACTUADOR" ? "actuador" : "sensor";
    const [result] = await connection.query(
      `INSERT INTO ${tabla} (dispositivo_id, tipo_dispositivo_id, nombre, estado) VALUES (?, ?, ?, ?)`,
      [req.params.id, tipo[0].id, tipo[0].nombre, estado],
    );
    await connection.commit();
    res.status(201).json({ id: result.insertId, tipo_id: tipo[0].id, tipo: tipo[0].nombre, categoria: tipo[0].categoria, estado });
  } catch (error) {
    await connection.rollback();
    console.error("Error al agregar componente al nodo:", error.message);
    res.status(500).json({ error: "No fue posible agregar el componente al nodo" });
  } finally {
    connection.release();
  }
});

router.patch("/nodos/:nodoId/componentes/:categoria/:id", verificarToken, async (req, res) => {
  const componente = categoriasComponente[req.params.categoria];
  const { estado, tipo_id, encendido, nombre_personalizado: nombrePersonalizado, control_automatico_activo: controlAutomaticoActivo } = req.body;
  if (!componente) return res.status(400).json({ error: "La categoría debe ser sensor o actuador" });
  if (encendido !== undefined && (componente.categoria !== "ACTUADOR" || typeof encendido !== "boolean")) return res.status(400).json({ error: "El control de encendido solo acepta true o false para actuadores" });
  if (controlAutomaticoActivo !== undefined && (componente.categoria !== "ACTUADOR" || typeof controlAutomaticoActivo !== "boolean")) return res.status(400).json({ error: "El control automático solo acepta true o false para actuadores" });
  if (tipo_id !== undefined && (!Number.isInteger(Number(tipo_id)) || Number(tipo_id) < 1)) return res.status(400).json({ error: "Selecciona un tipo válido" });
  if (nombrePersonalizado !== undefined && (componente.categoria !== "SENSOR" || (nombrePersonalizado !== null && (typeof nombrePersonalizado !== "string" || nombrePersonalizado.trim().length > 255)))) return res.status(400).json({ error: "El nombre para mostrar debe tener hasta 255 caracteres" });
  if (estado !== undefined && !estadoComponenteValido(estado, componente.categoria)) return res.status(400).json({ error: "Estado de componente no válido; Fallando es automático y Retirado solo aplica a sensores" });
  if (estado === undefined && tipo_id === undefined && encendido === undefined && nombrePersonalizado === undefined && controlAutomaticoActivo === undefined) return res.status(400).json({ error: "Indica qué dato deseas actualizar" });
  try {
    if (controlAutomaticoActivo === true) {
      const [nodo] = await pool.query(`
        SELECT d.estado, d.ultimo_heartbeat_at AS ultima_comunicacion, d.intervalo_lectura_segundos
        FROM dispositivo d
        WHERE d.id = ?
      `, [req.params.nodoId]);
      if (!nodo.length) return res.status(404).json({ error: "Nodo no encontrado" });
      const ultimaComunicacion = nodo[0].ultima_comunicacion ? new Date(nodo[0].ultima_comunicacion).getTime() : NaN;
      const intervaloConfigurado = Number(nodo[0].intervalo_lectura_segundos);
      const intervalo = Number.isFinite(intervaloConfigurado) && intervaloConfigurado > 0 ? intervaloConfigurado : 600;
      const sinComunicacion = !Number.isFinite(ultimaComunicacion) || ultimaComunicacion <= Date.now() - (intervalo * 2 * 1000);
      if (nodo[0].estado !== "OPERATIVO" || sinComunicacion) {
        return res.status(409).json({ error: "No se puede activar la tarea: el nodo tiene problemas o no ha respondido dentro de sus dos ciclos de lectura" });
      }
      const [control] = await pool.query(`
        SELECT a.estado AS actuador_estado,
               COUNT(r.id) AS total_reglas,
               SUM(CASE WHEN s.estado IS NULL OR s.estado <> 'OPERATIVO' THEN 1 ELSE 0 END) AS sensores_no_operativos
        FROM actuador a
        LEFT JOIN actuador_regla r ON r.actuador_id = a.id
        LEFT JOIN sensor s ON s.id = r.sensor_id
        WHERE a.id = ? AND a.dispositivo_id = ?
        GROUP BY a.id, a.estado
      `, [req.params.id, req.params.nodoId]);
      if (!control.length) return res.status(404).json({ error: "Actuador no encontrado en este nodo" });
      if (control[0].actuador_estado !== "OPERATIVO") return res.status(409).json({ error: "No se puede activar la tarea: el actuador no está operativo" });
      if (Number(control[0].total_reglas) === 0) return res.status(409).json({ error: "Configura primero los límites de la tarea" });
      if (Number(control[0].sensores_no_operativos) > 0) return res.status(409).json({ error: "No se puede activar la tarea: uno o más sensores asociados no están operativos" });
    }
    if (tipo_id !== undefined) {
      const [tipo] = await pool.query("SELECT id, nombre, categoria FROM tipo_dispositivo WHERE id = ?", [tipo_id]);
      if (!tipo.length || tipo[0].categoria !== componente.categoria) return res.status(400).json({ error: "El tipo no corresponde a la categoría del componente" });
      if (componente.tabla === "sensor") {
        const [reglasInvalidas] = await pool.query(`
          SELECT COUNT(*) AS total
          FROM actuador_regla r
          LEFT JOIN tipo_dispositivo_tipo_dato m
            ON m.tipo_dispositivo_id = ? AND m.tipo_dato_id = r.tipo_dato_id
          WHERE r.sensor_id = ? AND m.tipo_dato_id IS NULL
        `, [tipo_id, req.params.id]);
        if (Number(reglasInvalidas[0].total) > 0) {
          return res.status(409).json({ error: "Actualiza primero las reglas de los actuadores que usan este sensor" });
        }
      }
    }
    const campos = [];
    const valores = [];
    if (estado !== undefined) { campos.push("estado = ?"); valores.push(estado); }
    if (nombrePersonalizado !== undefined) { campos.push("nombre_personalizado = ?"); valores.push(nombrePersonalizado === null || nombrePersonalizado.trim() === "" ? null : nombrePersonalizado.trim()); }
    if (encendido !== undefined) { campos.push("encendido = ?"); valores.push(encendido ? 1 : 0); }
    if (controlAutomaticoActivo !== undefined) { campos.push("control_automatico_activo = ?"); valores.push(controlAutomaticoActivo ? 1 : 0); }
    if (tipo_id !== undefined) {
      campos.push("tipo_dispositivo_id = ?", "nombre = (SELECT nombre FROM tipo_dispositivo WHERE id = ?)");
      valores.push(tipo_id, tipo_id);
    }
    valores.push(req.params.id, req.params.nodoId);
    const [result] = await pool.query(
      `UPDATE ${componente.tabla} SET ${campos.join(", ")} WHERE id = ? AND dispositivo_id = ?`, valores,
    );
    if (!result.affectedRows) return res.status(404).json({ error: "Componente no encontrado en este nodo" });
    let tareasPausadas = 0;
    if (estado && estado !== "OPERATIVO" && componente.categoria === "SENSOR") {
      const [pausa] = await pool.query(`
        UPDATE actuador a
        JOIN actuador_regla r ON r.actuador_id = a.id
        SET a.control_automatico_activo = 0
        WHERE r.sensor_id = ? AND a.control_automatico_activo = 1
      `, [req.params.id]);
      tareasPausadas = pausa.affectedRows;
    } else if (estado && estado !== "OPERATIVO" && componente.categoria === "ACTUADOR") {
      const [pausa] = await pool.query(
        "UPDATE actuador SET control_automatico_activo = 0 WHERE id = ? AND dispositivo_id = ? AND control_automatico_activo = 1",
        [req.params.id, req.params.nodoId],
      );
      tareasPausadas = pausa.affectedRows;
    }
    res.json({ message: "Componente actualizado", tareas_pausadas: tareasPausadas });
  } catch (error) {
    console.error("Error al actualizar componente:", error.message);
    res.status(500).json({ error: "No fue posible actualizar el componente" });
  }
});

router.delete("/nodos/:nodoId/componentes/:categoria/:id", verificarToken, async (req, res) => {
  const componente = categoriasComponente[req.params.categoria];
  if (!componente) return res.status(400).json({ error: "La categoría debe ser sensor o actuador" });
  try {
    if (componente.tabla === "sensor") {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const [result] = await connection.query(
          `UPDATE sensor SET estado='RETIRADO' WHERE id=? AND dispositivo_id=?`,
          [req.params.id, req.params.nodoId],
        );
        if (!result.affectedRows) {
          await connection.rollback();
          return res.status(404).json({ error: "Sensor no encontrado en este nodo" });
        }
        await connection.query(`UPDATE nodo_sensor SET activo=0, retirado_en=NOW()
          WHERE sensor_id=? AND dispositivo_id=? AND activo=1`, [req.params.id, req.params.nodoId]);
        await connection.query(`UPDATE actuador a JOIN actuador_regla r ON r.actuador_id=a.id
          SET a.control_automatico_activo=0 WHERE r.sensor_id=? AND a.dispositivo_id=?`,
          [req.params.id, req.params.nodoId]);
        await connection.commit();
        return res.json({ message: "Sensor retirado de la lista activa; sus lecturas e historial se conservan" });
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    }
    const [result] = await pool.query(
      `DELETE FROM ${componente.tabla} WHERE id = ? AND dispositivo_id = ?`,
      [req.params.id, req.params.nodoId],
    );
    if (!result.affectedRows) return res.status(404).json({ error: "Componente no encontrado en este nodo" });
    res.json({ message: "Componente eliminado" });
  } catch (error) {
    console.error("Error al eliminar componente:", error.message);
    res.status(500).json({ error: "No fue posible eliminar el componente" });
  }
});

// La comunicación se considera atrasada al vencer dos intervalos de lectura del nodo.
const PLAZO_COMUNICACION_SQL = `(COALESCE(NULLIF(d.intervalo_lectura_segundos, 0), 600) * 2)`;
const CONTACTO_FECHA_MINIMA_SQL = "'1970-01-01 00:00:01'";
const ULTIMA_COMUNICACION_SQL = `CASE
  WHEN d.ultimo_heartbeat_at IS NULL
    AND d.ultima_comunicacion IS NULL
    AND ultima_lectura.ultima_lectura_at IS NULL THEN NULL
  ELSE GREATEST(
    COALESCE(d.ultimo_heartbeat_at, ${CONTACTO_FECHA_MINIMA_SQL}),
    COALESCE(d.ultima_comunicacion, ${CONTACTO_FECHA_MINIMA_SQL}),
    COALESCE(ultima_lectura.ultima_lectura_at, ${CONTACTO_FECHA_MINIMA_SQL})
  )
END`;
// NULLIF/GREATEST can make MySQL expose this CASE as text; cast before date arithmetic/comparisons.
const ULTIMA_COMUNICACION_DATETIME_SQL = `CAST(${ULTIMA_COMUNICACION_SQL} AS DATETIME)`;
const FUENTE_ULTIMA_COMUNICACION_SQL = `CASE
  WHEN d.ultimo_heartbeat_at IS NULL
    AND d.ultima_comunicacion IS NULL
    AND ultima_lectura.ultima_lectura_at IS NULL THEN 'SIN_REPORTE'
  WHEN COALESCE(d.ultimo_heartbeat_at, ${CONTACTO_FECHA_MINIMA_SQL}) >= COALESCE(d.ultima_comunicacion, ${CONTACTO_FECHA_MINIMA_SQL})
    AND COALESCE(d.ultimo_heartbeat_at, ${CONTACTO_FECHA_MINIMA_SQL}) >= COALESCE(ultima_lectura.ultima_lectura_at, ${CONTACTO_FECHA_MINIMA_SQL}) THEN 'HEARTBEAT'
  WHEN COALESCE(d.ultima_comunicacion, ${CONTACTO_FECHA_MINIMA_SQL}) >= COALESCE(ultima_lectura.ultima_lectura_at, ${CONTACTO_FECHA_MINIMA_SQL}) THEN 'LEGACY_TELEMETRY_COMPAT'
  ELSE 'LECTURA_RECIBIDA'
END`;

// Las lecturas de un mismo reporte pueden guardarse con segundos distintos. Para estimar el
// intervalo entre reportes se toma solo la última marca de cada grupo de lecturas cercanas.
export const SEPARACION_MINIMA_CICLOS_SEGUNDOS = 10;
const CICLOS_LECTURA_SQL = `
  SELECT dispositivo_id, created_at
  FROM (
    SELECT dispositivo_id, created_at,
      LEAD(created_at) OVER (PARTITION BY dispositivo_id ORDER BY created_at) AS siguiente_at
    FROM (SELECT DISTINCT dispositivo_id, created_at FROM lecturas) marcas
  ) agrupadas
  WHERE siguiente_at IS NULL
     OR TIMESTAMPDIFF(SECOND, created_at, siguiente_at) > ${SEPARACION_MINIMA_CICLOS_SEGUNDOS}`;

// GET /api/dispositivos -> dispositivos con sus especificaciones, zona y tipo.
router.get("/", async (req, res) => {
  try {
    const [rows] = await pool.query(`
  SELECT 
    d.id,
    CASE
      WHEN d.estado IN ('INACTIVO', 'EN MANTENIMIENTO') THEN d.estado
      WHEN ${ULTIMA_COMUNICACION_DATETIME_SQL} IS NULL
        AND d.created_at <= DATE_SUB(NOW(), INTERVAL ${PLAZO_COMUNICACION_SQL} SECOND) THEN 'FALLANDO'
      WHEN ${ULTIMA_COMUNICACION_DATETIME_SQL} IS NULL THEN 'SIN INICIALIZAR'
      WHEN ${ULTIMA_COMUNICACION_DATETIME_SQL} <= DATE_SUB(NOW(), INTERVAL ${PLAZO_COMUNICACION_SQL} SECOND)
        THEN 'FALLANDO'
      ELSE 'OPERATIVO'
    END AS estado,
    d.estado AS estado_administrativo,
    ${FUENTE_ULTIMA_COMUNICACION_SQL} AS estado_comunicacion_fuente,
    CASE
      WHEN ${ULTIMA_COMUNICACION_DATETIME_SQL} IS NULL
        AND d.created_at <= DATE_SUB(NOW(), INTERVAL ${PLAZO_COMUNICACION_SQL} SECOND) THEN 'ATRASADO'
      WHEN ${ULTIMA_COMUNICACION_DATETIME_SQL} IS NULL THEN 'SIN_COMUNICACION'
      WHEN ${ULTIMA_COMUNICACION_DATETIME_SQL} <= DATE_SUB(NOW(), INTERVAL ${PLAZO_COMUNICACION_SQL} SECOND) THEN 'ATRASADO'
      ELSE 'RECIBIENDO'
    END AS estado_comunicacion,
    d.nombre,
    d.descripcion AS descripcion_nodo,
    d.tipo_alimentacion,
    d.bateria_quimica,
    d.bateria_capacidad_mah,
    d.intervalo_lectura_segundos,
    intervalo.intervalo_calculado_segundos,
    d.bateria_porcentaje,
    d.bateria_millivolts,
    d.bateria_actualizada_at,
    ${ULTIMA_COMUNICACION_SQL} AS ultima_comunicacion,
    d.created_at,
    d.specs_id,
    d.zona_id,
    d.image_path AS image_path_nodo,
    d.image_path AS image_path,
    p.nombre AS proposito,
    e.altura,
    e.ancho,
    e.largo,
    z.zona AS zona,
    COALESCE(d.ubicacion_id, z.ubicacion_id) AS ubicacion_id,
    t.nombre AS tipo_dispositivo,
    t.categoria AS tipo_categoria,
    t.descripcion
  FROM dispositivo d
  LEFT JOIN proposito p ON d.proposito_id = p.id
  LEFT JOIN especificaciones e ON d.specs_id = e.id
  LEFT JOIN zona z ON d.zona_id = z.id
  LEFT JOIN tipo_dispositivo t ON d.tipo_id = t.id
  LEFT JOIN (
    SELECT dispositivo_id, MAX(created_at) AS ultima_lectura_at
    FROM lecturas
    GROUP BY dispositivo_id
  ) ultima_lectura ON ultima_lectura.dispositivo_id = d.id
  LEFT JOIN (
    SELECT
      dispositivo_id,
      created_at,
      CASE
        WHEN intervalo_bruto_segundos <= COALESCE(intervalo_lectura_segundos * 3, 3600)
          THEN intervalo_bruto_segundos
        ELSE NULL
      END AS intervalo_calculado_segundos
    FROM (
      SELECT
        ciclos.dispositivo_id,
        ciclos.created_at,
        d2.intervalo_lectura_segundos,
        TIMESTAMPDIFF(
          SECOND,
          LEAD(ciclos.created_at) OVER (
            PARTITION BY ciclos.dispositivo_id ORDER BY ciclos.created_at DESC
          ),
          ciclos.created_at
        ) AS intervalo_bruto_segundos
      FROM (${CICLOS_LECTURA_SQL}) ciclos
      JOIN dispositivo d2 ON d2.id = ciclos.dispositivo_id
    ) intervalos
  ) intervalo
    ON intervalo.dispositivo_id = d.id
   AND intervalo.created_at = (
     SELECT MAX(l2.created_at)
     FROM lecturas l2
     WHERE l2.dispositivo_id = d.id
   )
  ORDER BY d.created_at DESC
`);
    res.json(rows);
  } catch (error) {
    console.error("Error al consultar dispositivos:", error.message);
    res.status(500).json({ error: "Error al consultar los dispositivos" });
  }
});

// GET /api/dispositivos/:id -> un dispositivo con sus especificaciones, zona y tipo
router.get("/:id", async (req, res) => {
  const { id } = req.params;
  try {
    const [rows] = await pool.query(
      `
      SELECT 
        d.id,
        CASE
          WHEN d.estado IN ('INACTIVO', 'EN MANTENIMIENTO') THEN d.estado
          WHEN ${ULTIMA_COMUNICACION_DATETIME_SQL} IS NULL
            AND d.created_at <= DATE_SUB(NOW(), INTERVAL ${PLAZO_COMUNICACION_SQL} SECOND) THEN 'FALLANDO'
          WHEN ${ULTIMA_COMUNICACION_DATETIME_SQL} IS NULL THEN 'SIN INICIALIZAR'
          WHEN ${ULTIMA_COMUNICACION_DATETIME_SQL} <= DATE_SUB(NOW(), INTERVAL ${PLAZO_COMUNICACION_SQL} SECOND)
            THEN 'FALLANDO'
          ELSE 'OPERATIVO'
        END AS estado,
        d.estado AS estado_administrativo,
        ${FUENTE_ULTIMA_COMUNICACION_SQL} AS estado_comunicacion_fuente,
        CASE
          WHEN ${ULTIMA_COMUNICACION_DATETIME_SQL} IS NULL
            AND d.created_at <= DATE_SUB(NOW(), INTERVAL ${PLAZO_COMUNICACION_SQL} SECOND) THEN 'ATRASADO'
          WHEN ${ULTIMA_COMUNICACION_DATETIME_SQL} IS NULL THEN 'SIN_COMUNICACION'
          WHEN ${ULTIMA_COMUNICACION_DATETIME_SQL} <= DATE_SUB(NOW(), INTERVAL ${PLAZO_COMUNICACION_SQL} SECOND) THEN 'ATRASADO'
          ELSE 'RECIBIENDO'
        END AS estado_comunicacion,
        d.nombre,
        d.descripcion AS descripcion_nodo,
        d.tipo_alimentacion,
        d.bateria_quimica,
        d.bateria_capacidad_mah,
        d.intervalo_lectura_segundos,
        intervalo.intervalo_calculado_segundos,
        d.bateria_porcentaje,
        d.bateria_millivolts,
        d.bateria_actualizada_at,
        ${ULTIMA_COMUNICACION_SQL} AS ultima_comunicacion,
        d.created_at,
        d.specs_id,
        d.image_path AS image_path_nodo,
        d.image_path AS image_path,
        p.nombre AS proposito,
        e.altura,
        e.ancho,
        e.largo,
        z.zona AS zona,
        COALESCE(d.ubicacion_id, z.ubicacion_id) AS ubicacion_id,
        t.nombre AS tipo_dispositivo,
        t.categoria AS tipo_categoria,
        t.descripcion
      FROM dispositivo d
      LEFT JOIN proposito p ON d.proposito_id = p.id
      LEFT JOIN especificaciones e ON d.specs_id = e.id
      LEFT JOIN zona z ON d.zona_id = z.id
      LEFT JOIN tipo_dispositivo t ON d.tipo_id = t.id
      LEFT JOIN (
        SELECT dispositivo_id, MAX(created_at) AS ultima_lectura_at
        FROM lecturas
        GROUP BY dispositivo_id
      ) ultima_lectura ON ultima_lectura.dispositivo_id = d.id
      LEFT JOIN (
        SELECT
          dispositivo_id,
          created_at,
          CASE
            WHEN intervalo_bruto_segundos <= COALESCE(intervalo_lectura_segundos * 3, 3600)
              THEN intervalo_bruto_segundos
            ELSE NULL
          END AS intervalo_calculado_segundos
        FROM (
          SELECT
            ciclos.dispositivo_id,
            ciclos.created_at,
            d2.intervalo_lectura_segundos,
            TIMESTAMPDIFF(
              SECOND,
              LEAD(ciclos.created_at) OVER (
                PARTITION BY ciclos.dispositivo_id ORDER BY ciclos.created_at DESC
              ),
              ciclos.created_at
            ) AS intervalo_bruto_segundos
          FROM (${CICLOS_LECTURA_SQL}) ciclos
          JOIN dispositivo d2 ON d2.id = ciclos.dispositivo_id
        ) intervalos
      ) intervalo
        ON intervalo.dispositivo_id = d.id
       AND intervalo.created_at = (
         SELECT MAX(l2.created_at)
         FROM lecturas l2
         WHERE l2.dispositivo_id = d.id
       )
      WHERE d.id = ?
      ORDER BY d.created_at DESC
    `,
      [id],
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: `Dispositivo ${id} no encontrado` });
    }
    res.json(rows[0]);
  } catch (error) {
    console.error("Error al consultar el dispositivo:", error.message);
    res.status(500).json({ error: "Error al consultar el dispositivo" });
  }
});

// Alta de nodo: recibe coordenadas, asigna zona y guarda ubicación en una transacción.
router.post("/nodos", verificarToken, async (req, res) => {
  const {
    nombre,
    descripcion = null,
    tipo_id = null,
    estado,
    tipo_alimentacion = "BATERIA",
    bateria_quimica = null,
    bateria_capacidad_mah = null,
    ubicacion,
    image_path,
    mac_address,
  } = req.body;
  const coordenadas = validarUbicacion(ubicacion);
  const rutaImagen = validarRutaImagen(image_path);
  const macAddress = normalizarMacAddress(mac_address);
  if (!nombre?.trim() || !estado || !coordenadas) {
    return res.status(400).json({
      error: "Nombre, estado y una ubicación válida son requeridos",
    });
  }
  if (!estadosValidos.includes(estado)) {
    return res.status(400).json({ error: "Elige Operativo, Inactivo o En mantenimiento; Problemas o fallas es automático" });
  }
  if (!["BATERIA", "CORRIENTE_DIRECTA"].includes(tipo_alimentacion)) {
    return res.status(400).json({ error: "Selecciona batería o corriente directa como alimentación" });
  }
  if (bateria_quimica !== null && (typeof bateria_quimica !== "string" || bateria_quimica.length > 80)) {
    return res.status(400).json({ error: "La química o modelo de batería debe tener máximo 80 caracteres" });
  }
  if (bateria_capacidad_mah !== null && bateria_capacidad_mah !== "" && (!Number.isFinite(Number(bateria_capacidad_mah)) || Number(bateria_capacidad_mah) <= 0)) {
    return res.status(400).json({ error: "La capacidad de batería debe ser mayor a cero" });
  }
  if (rutaImagen === undefined) {
    return res.status(400).json({ error: "La ruta de imagen del nodo no es válida" });
  }
  if (mac_address !== undefined && macAddress === undefined) {
    return res.status(400).json({ error: "La dirección MAC debe tener 12 caracteres hexadecimales" });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    if (!coordenadas.ubicacion_id) {
      await connection.rollback();
      return res.status(400).json({ error: "Seleccione la ubicación a la que pertenece el nodo" });
    }
    const [sitios] = await connection.query("SELECT id,largo,ancho,altura FROM ubicacion WHERE id=? FOR UPDATE", [coordenadas.ubicacion_id]);
    if (!sitios.length) {
      await connection.rollback();
      return res.status(404).json({ error: "La ubicación seleccionada ya no existe" });
    }
    if (!coordenadasDentroDelSitio(coordenadas, sitios[0])) {
      await connection.rollback();
      return res.status(400).json({ error: "Las coordenadas del nodo exceden las dimensiones de la ubicación seleccionada" });
    }
    if (macAddress) {
      const [macDuplicada] = await connection.query(
        "SELECT id, nombre FROM dispositivo WHERE mac_address = ? LIMIT 1",
        [macAddress],
      );
      if (macDuplicada.length) {
        await connection.rollback();
        return res.status(409).json({ error: `Esa dirección MAC ya está asignada al nodo ${macDuplicada[0].nombre || macDuplicada[0].id}` });
      }
    }
    const firmwareNodeId = await siguienteFirmwareNodeId(connection);
    const zona = await buscarZonaPorUbicacion(connection, coordenadas);
    if (tipo_id !== null) {
      const [tipos] = await connection.query(
        "SELECT id FROM tipo_dispositivo WHERE id = ?",
        [tipo_id],
      );
      if (tipos.length === 0) {
        await connection.rollback();
        return res.status(404).json({ error: "Tipo de nodo no encontrado" });
      }
    }

    const [propositos] = await connection.query(
      "SELECT id FROM proposito WHERE nombre = 'General' LIMIT 1",
    );
    let propositoId = propositos[0]?.id;
    if (!propositoId) {
      const [propositoCreado] = await connection.query(
        "INSERT INTO proposito (nombre) VALUES ('General')",
      );
      propositoId = propositoCreado.insertId;
    }

    const [ubicacionGuardada] = await connection.query(
      "INSERT INTO especificaciones (largo, ancho, altura) VALUES (?, ?, ?)",
      [coordenadas.largo, coordenadas.ancho, coordenadas.altura],
    );
    const [result] = await connection.query(
      `INSERT INTO dispositivo
       (specs_id, zona_id, ubicacion_id, tipo_id, estado, proposito_id, nombre, descripcion, image_path, tipo_alimentacion,
        bateria_quimica, bateria_capacidad_mah, bateria_porcentaje, bateria_actualizada_at, firmware_node_id, mac_address)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ubicacionGuardada.insertId,
        zona?.id ?? null,
        coordenadas.ubicacion_id,
        tipo_id,
        estado,
        propositoId,
        nombre.trim(),
        typeof descripcion === "string" ? descripcion.trim() || null : null,
        rutaImagen ?? null,
        tipo_alimentacion,
        tipo_alimentacion === "BATERIA" ? (bateria_quimica?.trim() || null) : null,
        tipo_alimentacion === "BATERIA" && bateria_capacidad_mah !== "" ? bateria_capacidad_mah : null,
        null,
        null,
        firmwareNodeId ?? null,
        macAddress,
      ],
    );
    await connection.commit();
    res.status(201).json({
      message: "Nodo registrado correctamente",
      id: result.insertId,
      firmware_node_id: firmwareNodeId,
      zona: zona?.zona ?? null,
    });
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "El ID de placa o la dirección MAC ya están registrados en otro nodo" });
    console.error("Error al registrar nodo:", error.message);
    res.status(500).json({ error: "Error al registrar el nodo" });
  } finally {
    connection.release();
  }
});

// Actualización del nodo: recalcula la zona cuando cambian las coordenadas.
router.patch("/nodos/:id", verificarToken, async (req, res) => {
  const { id } = req.params;
  const {
    nombre,
    descripcion,
    tipo_id,
    estado,
    tipo_alimentacion,
    bateria_quimica,
    bateria_capacidad_mah,
    ubicacion,
    image_path,
    firmware_node_id,
    mac_address,
    intervalo_lectura_segundos,
  } = req.body;
  const intervaloLectura = intervalo_lectura_segundos === undefined ? undefined : Number(intervalo_lectura_segundos);
  if (intervaloLectura !== undefined && !isAllowedSampleInterval(intervaloLectura)) {
    return res.status(400).json({ error: `El intervalo entre lecturas debe estar entre ${describeSampleIntervalRange()}` });
  }
  const coordenadas = ubicacion === undefined ? undefined : validarUbicacion(ubicacion);
  const rutaImagen = Object.hasOwn(req.body, "image_path")
    ? validarRutaImagen(image_path)
    : undefined;
  const macAddress = normalizarMacAddress(mac_address);
  const firmwareNodeId = firmware_node_id === undefined ? undefined : (firmware_node_id === null || firmware_node_id === "" ? null : Number(firmware_node_id));

  if (coordenadas === null) {
    return res.status(400).json({ error: "La ubicación debe incluir coordenadas válidas" });
  }
  if (estado !== undefined && !estadosValidos.includes(estado)) {
    return res.status(400).json({ error: "Elige Operativo, Inactivo o En mantenimiento; Problemas o fallas es automático" });
  }
  if (tipo_alimentacion !== undefined && !["BATERIA", "CORRIENTE_DIRECTA"].includes(tipo_alimentacion)) {
    return res.status(400).json({ error: "Selecciona batería o corriente directa como alimentación" });
  }
  if (bateria_quimica !== undefined && bateria_quimica !== null && (typeof bateria_quimica !== "string" || bateria_quimica.length > 80)) {
    return res.status(400).json({ error: "La química o modelo de batería debe tener máximo 80 caracteres" });
  }
  if (bateria_capacidad_mah !== undefined && bateria_capacidad_mah !== null && bateria_capacidad_mah !== "" && (!Number.isFinite(Number(bateria_capacidad_mah)) || Number(bateria_capacidad_mah) <= 0)) {
    return res.status(400).json({ error: "La capacidad de batería debe ser mayor a cero" });
  }
  if (rutaImagen === undefined && Object.hasOwn(req.body, "image_path")) {
    return res.status(400).json({ error: "La ruta de imagen del nodo no es válida" });
  }
  if (mac_address !== undefined && macAddress === undefined) {
    return res.status(400).json({ error: "La dirección MAC debe tener 12 caracteres hexadecimales" });
  }
  if (firmware_node_id !== undefined && firmwareNodeId !== null && (!Number.isInteger(firmwareNodeId) || firmwareNodeId < 1 || firmwareNodeId > 4294967295)) {
    return res.status(400).json({ error: "El ID de placa debe ser un entero entre 1 y 4294967295" });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [nodos] = await connection.query(
      "SELECT specs_id, firmware_node_id, mac_address, ubicacion_id FROM dispositivo WHERE id = ? FOR UPDATE",
      [id],
    );
    if (nodos.length === 0) {
      await connection.rollback();
      return res.status(404).json({ error: `Nodo ${id} no encontrado` });
    }

    const campos = [];
    const valores = [];
    if (nombre !== undefined) {
      if (!nombre.trim()) {
        await connection.rollback();
        return res.status(400).json({ error: "El nombre del nodo es obligatorio" });
      }
      campos.push("nombre = ?");
      valores.push(nombre.trim());
    }
    if (descripcion !== undefined) {
      if (descripcion !== null && (typeof descripcion !== "string" || descripcion.length > 500)) {
        await connection.rollback();
        return res.status(400).json({ error: "La descripción debe tener máximo 500 caracteres" });
      }
      campos.push("descripcion = ?");
      valores.push(typeof descripcion === "string" ? descripcion.trim() || null : null);
    }
    if (mac_address !== undefined) {
      const [macDuplicada] = await connection.query(
        "SELECT id FROM dispositivo WHERE mac_address = ? AND id <> ? LIMIT 1",
        [macAddress, id],
      );
      if (macDuplicada.length) {
        await connection.rollback();
        return res.status(409).json({ error: "Esa dirección MAC ya está asignada a otro nodo" });
      }
      campos.push("mac_address = ?");
      valores.push(macAddress);
    }
    if (firmware_node_id !== undefined) {
      if (firmwareNodeId !== null) {
        const [firmwareDuplicado] = await connection.query("SELECT id FROM dispositivo WHERE firmware_node_id = ? AND id <> ? LIMIT 1", [firmwareNodeId, id]);
        if (firmwareDuplicado.length) {
          await connection.rollback();
          return res.status(409).json({ error: "Ese ID de placa ya está registrado en otro nodo" });
        }
      }
      campos.push("firmware_node_id = ?");
      valores.push(firmwareNodeId);
    }
    if (firmware_node_id !== undefined || mac_address !== undefined) {
      const [asignacionesActivas] = await connection.query("SELECT firmware_node_id, mac_address FROM gateway_node_assignment WHERE dispositivo_id = ? AND activo = 1 LIMIT 1 FOR UPDATE", [id]);
      if (asignacionesActivas.length) {
        const idPlacaActualizado = firmware_node_id === undefined ? nodos[0].firmware_node_id : firmwareNodeId;
        const macActualizada = mac_address === undefined ? nodos[0].mac_address : macAddress;
        if (Number(idPlacaActualizado) !== Number(asignacionesActivas[0].firmware_node_id) || macActualizada !== asignacionesActivas[0].mac_address) {
          await connection.rollback();
          return res.status(409).json({ error: "Este nodo está vinculado a un gateway. Revoque primero el vínculo para cambiar el ID de placa o la MAC." });
        }
      }
    }
    if (tipo_id !== undefined) {
      const [tipos] = await connection.query(
        "SELECT id FROM tipo_dispositivo WHERE id = ?",
        [tipo_id],
      );
      if (tipos.length === 0) {
        await connection.rollback();
        return res.status(404).json({ error: "Tipo de nodo no encontrado" });
      }
      campos.push("tipo_id = ?");
      valores.push(tipo_id);
    }
    if (estado !== undefined) {
      campos.push("estado = ?");
      valores.push(estado);
    }
    if (intervaloLectura !== undefined) {
      // El gateway lo toma de su siguiente manifiesto y el nodo en su siguiente despertar.
      campos.push("intervalo_lectura_segundos = ?");
      valores.push(intervaloLectura);
    }
    if (tipo_alimentacion !== undefined) {
      campos.push("tipo_alimentacion = ?");
      valores.push(tipo_alimentacion);
      if (tipo_alimentacion === "CORRIENTE_DIRECTA") {
        campos.push("bateria_porcentaje = NULL", "bateria_actualizada_at = NULL");
      }
    }
    if (bateria_quimica !== undefined) {
      campos.push("bateria_quimica = ?");
      valores.push(typeof bateria_quimica === "string" ? bateria_quimica.trim() || null : null);
    }
    if (bateria_capacidad_mah !== undefined) {
      campos.push("bateria_capacidad_mah = ?");
      valores.push(bateria_capacidad_mah === "" ? null : bateria_capacidad_mah);
    }
    if (coordenadas) {
      const locationId = coordenadas.ubicacion_id || Number(nodos[0].ubicacion_id);
      if (!locationId) {
        await connection.rollback();
        return res.status(400).json({ error: "Seleccione la ubicación a la que pertenece el nodo" });
      }
      const [sitios] = await connection.query("SELECT id,largo,ancho,altura FROM ubicacion WHERE id=? FOR UPDATE", [locationId]);
      if (!sitios.length) {
        await connection.rollback();
        return res.status(404).json({ error: "La ubicación seleccionada ya no existe" });
      }
      if (!coordenadasDentroDelSitio(coordenadas, sitios[0])) {
        await connection.rollback();
        return res.status(400).json({ error: "Las coordenadas del nodo exceden las dimensiones de la ubicación seleccionada" });
      }
      const zona = await buscarZonaPorUbicacion(connection, coordenadas, locationId);

      const specsAnterior = nodos[0].specs_id;
      let specsNuevo = specsAnterior;
      if (specsAnterior && specsAnterior !== 1) {
        const [usos] = await connection.query(
          "SELECT COUNT(*) AS total FROM dispositivo WHERE specs_id = ? AND id <> ?",
          [specsAnterior, id],
        );
        if (Number(usos[0].total) === 0) {
          await connection.query(
            "UPDATE especificaciones SET largo = ?, ancho = ?, altura = ? WHERE id = ?",
            [coordenadas.largo, coordenadas.ancho, coordenadas.altura, specsAnterior],
          );
        } else {
          const [nuevaUbicacion] = await connection.query(
            "INSERT INTO especificaciones (largo, ancho, altura) VALUES (?, ?, ?)",
            [coordenadas.largo, coordenadas.ancho, coordenadas.altura],
          );
          specsNuevo = nuevaUbicacion.insertId;
        }
      } else {
        const [nuevaUbicacion] = await connection.query(
          "INSERT INTO especificaciones (largo, ancho, altura) VALUES (?, ?, ?)",
          [coordenadas.largo, coordenadas.ancho, coordenadas.altura],
        );
        specsNuevo = nuevaUbicacion.insertId;
      }
      campos.push("specs_id = ?", "zona_id = ?", "ubicacion_id = ?");
      valores.push(specsNuevo, zona?.id ?? null, locationId);
    }
    if (Object.hasOwn(req.body, "image_path")) {
      campos.push("image_path = ?");
      valores.push(rutaImagen ?? null);
    }
    if (campos.length === 0) {
      await connection.rollback();
      return res.status(400).json({ error: "No se recibieron cambios para guardar" });
    }

    valores.push(id);
    await connection.query(
      `UPDATE dispositivo SET ${campos.join(", ")} WHERE id = ?`,
      valores,
    );

    const specsAnterior = nodos[0].specs_id;
    if (coordenadas && specsAnterior && specsAnterior !== 1) {
      await connection.query(
        `DELETE FROM especificaciones
         WHERE id = ? AND NOT EXISTS (
           SELECT 1 FROM dispositivo WHERE specs_id = ?
         )`,
        [specsAnterior, specsAnterior],
      );
    }

    await connection.commit();
    res.json({ message: "Nodo actualizado correctamente" });
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "El ID de placa o la dirección MAC ya están registrados en otro nodo" });
    console.error("Error al actualizar nodo:", error.message);
    res.status(500).json({ error: "Error al actualizar el nodo" });
  } finally {
    connection.release();
  }
});

// POST /api/dispositivos (compatibilidad con clientes anteriores)
router.post("/", verificarToken, async (req, res) => {
  const {
    specs_id,
    zona_id,
    tipo_id,
    estado,
    proposito_id,
    nombre,
  } = req.body;

  if (!zona_id || !tipo_id || !estado || !nombre || !proposito_id) {
    return res.status(400).json({
      error: "la zona, tipo, estado, el proposito y el nombre son requeridos",
    });
  }
  if (!estadosValidos.includes(estado)) {
    return res.status(400).json({ error: "Elige Operativo, Inactivo o En mantenimiento; Problemas o fallas es automático" });
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    if (specs_id !== undefined && specs_id !== null) {
      const [especificaciones] = await connection.query(
        "SELECT id FROM especificaciones WHERE id = ?",
        [specs_id],
      );

      if (especificaciones.length === 0) {
        await connection.rollback();
        return res
          .status(404)
          .json({ error: `Especificaciones ${specs_id} no encontradas` });
      }
    }

    const [zona] = await connection.query("SELECT id,ubicacion_id FROM zona WHERE id = ?", [
      zona_id,
    ]);

    if (zona.length === 0) {
      await connection.rollback();
      return res.status(404).json({ error: `Zona ${zona_id} no encontrada` });
    }

    const [tipo] = await connection.query(
      "SELECT id FROM tipo_dispositivo WHERE id = ?",
      [tipo_id],
    );

    if (tipo.length === 0) {
      await connection.rollback();
      return res
        .status(404)
        .json({ error: `Tipo de dispositivo ${tipo_id} no encontrado` });
    }

    const [proposito] = await connection.query(
      "SELECT id FROM proposito WHERE id = ?",
      [proposito_id],
    );

    if (proposito.length === 0) {
      await connection.rollback();
      return res
        .status(404)
        .json({ error: `Proposito ${proposito_id} no encontrado` });
    }

    const [result] = await connection.query(
      `INSERT INTO dispositivo
       (specs_id, zona_id, ubicacion_id, tipo_id, estado, proposito_id, nombre,
        bateria_porcentaje, bateria_actualizada_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)` ,
      [
        specs_id,
        zona_id,
        zona[0].ubicacion_id,
        tipo_id,
        estado,
        proposito_id,
        nombre,
        null,
        null,
      ],
    );

    await connection.commit();
    res.status(201).json({
      message: `Dispositivo registrado correctamente`,
      id: result.insertId,
    });
  } catch (error) {
    await connection.rollback();
    console.error("Error al registrar dispositivo:", error.message);
    res.status(500).json({ error: "Error al registrar el dispositivo" });
  } finally {
    connection.release();
  }
});

// PATCH /api/dispositivos/:id -> actualizar solo los campos enviados
router.patch("/:id", verificarToken, async (req, res) => {
  const { id } = req.params;
  const {
    specs_id,
    zona_id,
    tipo_id,
    estado,
    proposito_id,
    nombre,
  } = req.body;

  if (estado !== undefined && !estadosValidos.includes(estado)) {
    return res.status(400).json({ error: "Elige Operativo, Inactivo o En mantenimiento; Problemas o fallas es automático" });
  }

  // Construye dinámicamente solo los campos que llegaron
  const campos = [];
  const valores = [];

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    let especificacionesAnteriores = null;

    // Revisar que las especificaciones existan
    if (specs_id !== undefined) {
      const [dispositivos] = await connection.query(
        "SELECT specs_id FROM dispositivo WHERE id = ? FOR UPDATE",
        [id],
      );

      if (dispositivos.length === 0) {
        await connection.rollback();
        return res.status(404).json({ error: `Dispositivo ${id} no encontrado` });
      }

      especificacionesAnteriores = dispositivos[0].specs_id;

      if (specs_id !== null) {
        const [specs] = await connection.query(
          "SELECT id FROM especificaciones WHERE id = ?",
          [specs_id],
        );

        if (specs.length === 0) {
          await connection.rollback();
          return res
            .status(404)
            .json({ error: `Especificaciones ${specs_id} no encontradas` });
        }
      }

      campos.push("specs_id = ?");
      valores.push(specs_id);
    }

    // Revisar que la zona exista
    if (zona_id !== undefined) {
      const [zona] = await connection.query(
        "SELECT id,ubicacion_id FROM zona WHERE id = ?",
        [zona_id],
      );

      if (zona.length === 0) {
        await connection.rollback();
        return res.status(404).json({ error: `Zona ${zona_id} no encontrada` });
      }

      campos.push("zona_id = ?");
      valores.push(zona_id);
      campos.push("ubicacion_id = ?");
      valores.push(zona[0].ubicacion_id);
    }

    // Revisar que el tipo de dispositivo exista
    if (tipo_id !== undefined) {
      const [tipo] = await connection.query(
        "SELECT id FROM tipo_dispositivo WHERE id = ?",
        [tipo_id],
      );

      if (tipo.length === 0) {
        await connection.rollback();
        return res
          .status(404)
          .json({ error: `Tipo de dispositivo ${tipo_id} no encontrado` });
      }

      campos.push("tipo_id = ?");
      valores.push(tipo_id);
    }

    // Revisar que el proposito exista
    if (proposito_id !== undefined) {
      const [proposito] = await connection.query(
        "SELECT id FROM proposito WHERE id = ?",
        [proposito_id],
      );

      if (proposito.length === 0) {
        await connection.rollback();
        return res
          .status(404)
          .json({ error: `Proposito ${proposito_id} no encontrado` });
      }

      campos.push("proposito_id = ?");
      valores.push(proposito_id);
    }

    if (estado !== undefined) {
      campos.push("estado = ?");
      valores.push(estado);
    }
    if (nombre !== undefined) {
      campos.push("nombre = ?");
      valores.push(nombre);
    }

    if (campos.length === 0) {
      await connection.rollback();
      return res
        .status(400)
        .json({ error: "Debes enviar al menos un campo para actualizar" });
    }

    valores.push(id); // el id va al final para el WHERE

    const [result] = await connection.query(
      `UPDATE dispositivo SET ${campos.join(", ")} WHERE id = ?`,
      valores,
    );

    if (result.affectedRows === 0) {
      await connection.rollback();
      return res.status(404).json({ error: `Dispositivo ${id} no encontrado` });
    }

    if (
      especificacionesAnteriores &&
      especificacionesAnteriores !== 1 &&
      especificacionesAnteriores !== specs_id
    ) {
      await connection.query(
        `DELETE FROM especificaciones
         WHERE id = ?
           AND NOT EXISTS (
             SELECT 1 FROM dispositivo WHERE specs_id = ?
           )`,
        [especificacionesAnteriores, especificacionesAnteriores],
      );
    }

    await connection.commit();
    res.status(200).json({
      message: `Dispositivo actualizado correctamente`,
    });
  } catch (error) {
    await connection.rollback();
    console.error("Error al actualizar dispositivo:", error.message);
    res.status(500).json({ error: "Error al actualizar el dispositivo" });
  } finally {
    connection.release();
  }
});

// DELETE /api/dispositivos/:id -> eliminar un dispositivo
router.delete("/:id", verificarToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: "ID de nodo inválido" });
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    const [dispositivo] = await connection.query(
      "SELECT specs_id FROM dispositivo WHERE id = ? FOR UPDATE",
      [id],
    );
    if (!dispositivo.length) {
      await connection.rollback();
      return res.status(404).json({ error: `Dispositivo ${id} no encontrado` });
    }

    // Las lecturas son datos medidos: nunca se borran junto con el nodo.
    const [[{ lecturas }]] = await connection.query(
      "SELECT COUNT(*) AS lecturas FROM lecturas WHERE dispositivo_id = ?", [id]);
    if (Number(lecturas) > 0) {
      await connection.rollback();
      return res.status(409).json({
        codigo: "TIENE_LECTURAS",
        error: `No se puede eliminar este nodo porque tiene ${lecturas} lecturas guardadas. Márcalo como INACTIVO para conservar su historial.`,
      });
    }
    // Sin lecturas, lo demás es configuración e historial del propio nodo. Si sigue vinculado,
    // al borrar su vínculo deja de aparecer en el manifiesto del gateway.
    const [sensores] = await connection.query("SELECT id FROM sensor WHERE dispositivo_id = ?", [id]);
    const sensorIds = sensores.map((sensor) => sensor.id);
    const [[{ lecturasDeSensores }]] = sensorIds.length
      ? await connection.query("SELECT COUNT(*) AS lecturasDeSensores FROM lecturas WHERE sensor_id IN (?)", [sensorIds])
      : [[{ lecturasDeSensores: 0 }]];
    if (Number(lecturasDeSensores) > 0) {
      await connection.rollback();
      return res.status(409).json({
        codigo: "TIENE_LECTURAS",
        error: `No se puede eliminar este nodo porque sus sensores tienen ${lecturasDeSensores} lecturas guardadas. Márcalo como INACTIVO para conservar su historial.`,
      });
    }
    if (sensorIds.length) {
      await connection.query("DELETE FROM gateway_telemetry_dedupe WHERE sensor_id IN (?)", [sensorIds]);
      await connection.query("DELETE FROM sensor_measurement_config WHERE sensor_id IN (?)", [sensorIds]);
      await connection.query("DELETE FROM nodo_sensor WHERE sensor_id IN (?)", [sensorIds]);
    }
    await connection.query("DELETE FROM nodo_sensor WHERE dispositivo_id = ?", [id]);
    await connection.query("DELETE FROM gateway_telemetry_rejection WHERE dispositivo_id = ?", [id]);
    await connection.query("DELETE FROM gateway_node_presence WHERE dispositivo_id = ?", [id]);
    await connection.query("DELETE FROM gateway_node_assignment WHERE dispositivo_id = ?", [id]);

    const [result] = await connection.query(
      "DELETE FROM dispositivo WHERE id = ?",
      [id],
    );
    if (result.affectedRows === 0) {
      await connection.rollback();
      return res.status(404).json({ error: `Dispositivo ${id} no encontrado` });
    }

    if (dispositivo[0]?.specs_id && dispositivo[0]?.specs_id !== 1) {
      await connection.query(
        `DELETE FROM especificaciones
         WHERE id = ?
           AND NOT EXISTS (
             SELECT 1 FROM dispositivo WHERE specs_id = ?
           )`,
        [dispositivo[0].specs_id, dispositivo[0].specs_id],
      );
    }

    await connection.commit();
    res.json({ message: `Dispositivo ${id} eliminado correctamente` });
  } catch (error) {
    await connection.rollback();
    console.error("Error al eliminar dispositivo:", error.message);
    res.status(500).json({ error: "Error al eliminar el dispositivo" });
  } finally {
    connection.release();
  }
});

export default router;
