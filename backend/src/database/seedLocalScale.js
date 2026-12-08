import { createHash, randomBytes } from "node:crypto";
import { pool } from "../db.js";

const DATABASE_LOCAL_ESPERADA = "invernadero_uabc";
const CLAVE_DATASET = "monitorin-local-scale-v2";
const PUNTOS_POR_SERIE = 48;
const MINUTOS_ENTRE_PUNTOS = 180;

const ubicacionesDemo = [
  { nombre: "Área de germinación · muestra local", largo: 8, ancho: 5, altura: 2.6, descripcion: "Datos sintéticos locales para revisar sensores de germinación. No representa mediciones físicas." },
  { nombre: "Módulo de fertirriego · muestra local", largo: 11, ancho: 7, altura: 3, descripcion: "Datos sintéticos locales para revisar ambiente y sustrato. No representa mediciones físicas." },
  { nombre: "Túnel de aclimatación · muestra local", largo: 18, ancho: 5, altura: 3.2, descripcion: "Datos sintéticos locales para revisar varias zonas de aclimatación. No representa mediciones físicas." },
];

const zonasPorUbicacion = [
  ["Bandejas norte", "Mesas de propagación", "Bandejas sur", "Pasillo"],
  ["Depósitos", "Dosificación", "Mezclas", "Retorno"],
  ["Entrada", "Aclimatación norte", "Aclimatación sur", "Salida"],
];

const tiposDato = [
  ["Temperatura", "°C"], ["Humedad", "%"], ["VPD", "kPa"],
  ["Iluminancia", "lux"], ["Dióxido de carbono", "ppm"], ["Humedad del sustrato", "%"],
];

const sensoresPorNodo = [
  ["DHT22", "Ambiente de germinación"], ["SEN0193", "Sustrato de bandejas norte"],
  ["VEML7700", "Luz de mesas de propagación"], ["SCD41", "CO₂ de germinación"],
  ["DHT22", "Ambiente de dosificación"], ["SEN0193", "Sustrato de mezclas"],
  ["SCD41", "CO₂ del módulo de fertirriego"], ["VEML7700", "Luz de almacenamiento"],
  ["DHT22", "Ambiente de entrada al túnel"], ["VEML7700", "Iluminancia del túnel"],
  ["SEN0193", "Sustrato de aclimatación"], ["DHT22", "Ambiente de salida del túnel"],
];

const nodosDemo = [
  { nombre: "Nodo 11 · muestra", ubicacion: 0, zona: 1, largo: 1.5, ancho: 1.1, altura: 1.2, energia: "BATERIA", bateria: 76, estado: "OPERATIVO", heartbeatMin: 1, sensorIndices: [0, 1], actuador: null, gateway: 0 },
  { nombre: "Nodo 12 · muestra", ubicacion: 0, zona: 2, largo: 3.7, ancho: 1.3, altura: 1.4, energia: "CORRIENTE_DIRECTA", bateria: null, estado: "OPERATIVO", heartbeatMin: 2, sensorIndices: [2, 3], actuador: "Riego", gateway: 0 },
  { nombre: "Nodo 13 · muestra", ubicacion: 1, zona: 1, largo: 1.4, ancho: 1.2, altura: 1.1, energia: "BATERIA", bateria: 48, estado: "EN MANTENIMIENTO", heartbeatMin: 4, sensorIndices: [4, 5], actuador: null, gateway: 1 },
  { nombre: "Nodo 14 · muestra", ubicacion: 1, zona: 4, largo: 4.4, ancho: 2.9, altura: 1.5, energia: "BATERIA", bateria: 24, estado: "OPERATIVO", heartbeatMin: 2, sensorIndices: [6, 7], actuador: "Extractor de aire", gateway: 1 },
  { nombre: "Nodo 15 · muestra", ubicacion: 2, zona: 2, largo: 6.5, ancho: 2.1, altura: 1.7, energia: "CORRIENTE_DIRECTA", bateria: null, estado: "INACTIVO", heartbeatMin: 9, sensorIndices: [8, 9], actuador: null, gateway: 2 },
  { nombre: "Nodo 16 · muestra", ubicacion: 2, zona: 3, largo: 4.5, ancho: 2.2, altura: 1.4, energia: "BATERIA", bateria: 67, estado: "OPERATIVO", heartbeatMin: 1, sensorIndices: [10, 11], actuador: "Riego", gateway: 2 },
];

function valoresDeSensor(modelo, indiceNodo, indicePunto) {
  const fase = (indicePunto % 8) / 8 * Math.PI * 2;
  const ciclo = Math.sin(fase);
  switch (modelo) {
    case "DHT22": {
      const temperatura = 22.8 + indiceNodo * 0.35 + ciclo * 1.8 + indicePunto * 0.006;
      const humedad = Math.min(78, Math.max(42, 66 - ciclo * 5 - indiceNodo * 0.7));
      const saturacion = 0.6108 * Math.exp((17.27 * temperatura) / (temperatura + 237.3));
      return [["Temperatura", Number(temperatura.toFixed(1))], ["Humedad", Number(humedad.toFixed(1))], ["VPD", Number((saturacion * (1 - humedad / 100)).toFixed(2))]];
    }
    case "SEN0193":
      return [["Humedad del sustrato", Number((39 + indiceNodo * 1.3 + Math.sin(indicePunto * 0.2) * 5).toFixed(1))]];
    case "VEML7700": {
      const luzDia = Math.max(0, Math.sin(fase));
      return [["Iluminancia", Math.round(80 + luzDia * (7800 + indiceNodo * 350))]];
    }
    case "SCD41":
      return [["Dióxido de carbono", Math.round(570 + indiceNodo * 18 + Math.sin(indicePunto * 0.16) * 75)]];
    default:
      return [];
  }
}

async function obtenerOCrearTipoDato(connection, nombre, unidad) {
  const [[actual]] = await connection.query("SELECT id FROM tipo_dato WHERE nombre=? ORDER BY id LIMIT 1", [nombre]);
  if (actual) return Number(actual.id);
  const [result] = await connection.query("INSERT INTO tipo_dato (nombre, unidad) VALUES (?, ?)", [nombre, unidad]);
  return Number(result.insertId);
}

async function obtenerOCrearTipoDispositivo(connection, nombre, categoria, descripcion) {
  const [[actual]] = await connection.query("SELECT id FROM tipo_dispositivo WHERE nombre=? AND categoria=? ORDER BY id LIMIT 1", [nombre, categoria]);
  if (actual) return Number(actual.id);
  const [result] = await connection.query("INSERT INTO tipo_dispositivo (nombre, categoria, descripcion) VALUES (?, ?, ?)", [nombre, categoria, descripcion]);
  return Number(result.insertId);
}

export async function seedLocalScale() {
  if (process.env.LOCAL_DEMO_SEED !== "true" || process.env.DB_NAME !== DATABASE_LOCAL_ESPERADA) {
    throw new Error("Carga cancelada: habilite LOCAL_DEMO_SEED=true y confirme la base local invernadero_uabc.");
  }

  const connection = await pool.getConnection();
  let inicioTransaccion = false;
  try {
    const [[baseReal]] = await connection.query("SELECT DATABASE() AS nombre");
    if (baseReal?.nombre !== DATABASE_LOCAL_ESPERADA) {
      throw new Error("Carga cancelada: la conexión activa no apunta a la base local esperada.");
    }

    await connection.query(`CREATE TABLE IF NOT EXISTS local_demo_seed_marker (
      dataset_key VARCHAR(80) PRIMARY KEY,
      seeded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
    await connection.beginTransaction();
    inicioTransaccion = true;
    const [[sembrado]] = await connection.query("SELECT dataset_key FROM local_demo_seed_marker WHERE dataset_key=?", [CLAVE_DATASET]);
    if (sembrado) {
      await connection.commit();
      inicioTransaccion = false;
      console.log("El conjunto de muestra local ya estaba cargado; no se duplicó.");
      return;
    }

    const [[proposito]] = await connection.query("SELECT id FROM proposito WHERE nombre='General' ORDER BY id LIMIT 1");
    if (!proposito) throw new Error("Falta el propósito General; ejecute las migraciones del backend primero.");

    const ubicaciones = [];
    for (const [indice, sitio] of ubicacionesDemo.entries()) {
      const [[actual]] = await connection.query("SELECT id FROM ubicacion WHERE nombre=? ORDER BY id LIMIT 1", [sitio.nombre]);
      const sitioId = actual
        ? Number(actual.id)
        : Number((await connection.query("INSERT INTO ubicacion (nombre,largo,ancho,altura,descripcion) VALUES (?,?,?,?,?)", [sitio.nombre, sitio.largo, sitio.ancho, sitio.altura, sitio.descripcion]))[0].insertId);
      ubicaciones.push({ ...sitio, id: sitioId });

      const mitadLargo = sitio.largo / 2;
      const mitadAncho = sitio.ancho / 2;
      const limites = [
        [0, mitadLargo, 0, mitadAncho], [mitadLargo, sitio.largo, 0, mitadAncho],
        [0, mitadLargo, mitadAncho, sitio.ancho], [mitadLargo, sitio.largo, mitadAncho, sitio.ancho],
      ];
      for (let i = 0; i < 4; i += 1) {
        const numero = i + 1;
        const [[zona]] = await connection.query("SELECT id FROM zona WHERE ubicacion_id=? AND numero=?", [sitioId, numero]);
        if (!zona) {
          const [bounds] = await connection.query(
            "INSERT INTO zona (ubicacion_id,numero,zona,descripcion,largo_inicio,largo_fin,ancho_inicio,ancho_fin,altura_inicio,altura_fin) VALUES (?,?,?,?,?,?,?,?,0,?)",
            [sitioId, numero, zonasPorUbicacion[indice][i], "Zona de muestra local", ...limites[i], sitio.altura],
          );
          if (!bounds.insertId) throw new Error(`No se pudo crear la zona ${numero} del sitio ${sitio.nombre}.`);
        }
      }
    }

    const idsDato = {};
    for (const [nombre, unidad] of tiposDato) idsDato[nombre] = await obtenerOCrearTipoDato(connection, nombre, unidad);
    const idsModelo = {};
    for (const [nombre, categoria, descripcion] of [
      ["DHT22", "SENSOR", "Sensor combinado de temperatura y humedad; muestra local."],
      ["VEML7700", "SENSOR", "Sensor de iluminancia; muestra local."],
      ["SCD41", "SENSOR", "Sensor de dióxido de carbono; muestra local."],
      ["SEN0193", "SENSOR", "Sensor de humedad del sustrato; muestra local."],
      ["Riego", "ACTUADOR", "Actuador de riego; muestra local."],
      ["Extractor de aire", "ACTUADOR", "Actuador de ventilación; muestra local."],
    ]) idsModelo[nombre] = await obtenerOCrearTipoDispositivo(connection, nombre, categoria, descripcion);

    const datosPorModelo = {
      DHT22: ["Temperatura", "Humedad", "VPD"], VEML7700: ["Iluminancia"],
      SCD41: ["Dióxido de carbono"], SEN0193: ["Humedad del sustrato"],
    };
    for (const [modelo, variables] of Object.entries(datosPorModelo)) {
      for (const variable of variables) {
        await connection.query("INSERT IGNORE INTO tipo_dispositivo_tipo_dato (tipo_dispositivo_id,tipo_dato_id) VALUES (?,?)", [idsModelo[modelo], idsDato[variable]]);
      }
    }

    const gateways = [];
    for (let i = 0; i < ubicaciones.length; i += 1) {
      const nombreGateway = `Gateway demo ${i + 4}`;
      const [[actual]] = await connection.query("SELECT id FROM gateway WHERE nombre=? ORDER BY id LIMIT 1", [nombreGateway]);
      const gatewayId = actual
        ? Number(actual.id)
        : Number((await connection.query(
          "INSERT INTO gateway (nombre,ubicacion_id,referencia_fisica,credential_hash) VALUES (?,?,?,?)",
          [nombreGateway, ubicaciones[i].id, "Equipo sintético para revisión local; no corresponde a hardware", createHash("sha256").update(randomBytes(32)).digest("hex")],
        ))[0].insertId);
      gateways.push(gatewayId);
      await connection.query("INSERT INTO gateway_heartbeat (gateway_id,recibido_at) VALUES (?,DATE_SUB(NOW(),INTERVAL ? MINUTE)) ON DUPLICATE KEY UPDATE recibido_at=VALUES(recibido_at)", [gatewayId, i === 2 ? 9 : i + 1]);
    }

    const nodoIds = [];
    const sensoresCreados = [];
    const actuadoresCreados = [];
    for (const [indiceNodo, nodo] of nodosDemo.entries()) {
      const sitio = ubicaciones[nodo.ubicacion];
      const [[zona]] = await connection.query("SELECT id FROM zona WHERE ubicacion_id=? AND numero=?", [sitio.id, nodo.zona]);
      const [specs] = await connection.query("INSERT INTO especificaciones (largo,ancho,altura) VALUES (?,?,?)", [nodo.largo, nodo.ancho, nodo.altura]);
      const [firmwareId] = await connection.query("INSERT INTO firmware_node_id_allocator () VALUES ()");
      const mac = `02:CD:12:${(0x60 + indiceNodo).toString(16).padStart(2, "0").toUpperCase()}:A0:${(0x20 + indiceNodo).toString(16).padStart(2, "0").toUpperCase()}`;
      const [device] = await connection.query(
        `INSERT INTO dispositivo (specs_id,zona_id,ubicacion_id,estado,proposito_id,nombre,descripcion,firmware_node_id,mac_address,
          tipo_alimentacion,bateria_quimica,bateria_capacidad_mah,bateria_porcentaje,bateria_actualizada_at,
          intervalo_lectura_segundos,management_poll_interval_seconds,ultima_comunicacion,ultimo_heartbeat_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,IF(? IS NULL,NULL,DATE_SUB(NOW(),INTERVAL ? MINUTE)),600,600,
          DATE_SUB(NOW(),INTERVAL ? MINUTE),DATE_SUB(NOW(),INTERVAL ? MINUTE))`,
        [specs.insertId, zona.id, sitio.id, nodo.estado, proposito.id, nodo.nombre,
          "Dispositivo sintético local para revisar interfaz e historial; no es hardware conectado.",
          firmwareId.insertId, mac, nodo.energia, nodo.energia === "BATERIA" ? "Li-ion" : null,
          nodo.energia === "BATERIA" ? 2200 : null, nodo.bateria, nodo.bateria, nodo.heartbeatMin,
          nodo.heartbeatMin, nodo.heartbeatMin],
      );
      const nodoId = Number(device.insertId);
      nodoIds.push(nodoId);
      const gatewayId = gateways[nodo.gateway];
      await connection.query("INSERT INTO gateway_node_assignment (gateway_id,dispositivo_id,firmware_node_id,mac_address) VALUES (?,?,?,?)", [gatewayId, nodoId, firmwareId.insertId, mac]);

      for (const sensorIndex of nodo.sensorIndices) {
        const [modelo, nombrePunto] = sensoresPorNodo[sensorIndex];
        const [[tipo]] = await connection.query("SELECT unidad FROM tipo_dato WHERE id=?", [idsDato[datosPorModelo[modelo][0]]]);
        const serie = `LOCAL-DEMO-${modelo.replace(/[^A-Z0-9]/gi, "")}-${nodo.nombre.match(/\d+/)?.[0]}-${sensorIndex + 1}`;
        const [sensorResult] = await connection.query(
          `INSERT INTO sensor (dispositivo_id,tipo_dispositivo_id,nombre,nombre_personalizado,estado,identificador_fisico,numero_serie,descripcion)
           VALUES (?,?,?,?, 'OPERATIVO',?,?,?)`,
          [nodoId, idsModelo[modelo], modelo, nombrePunto, `DEMO:${serie}`, serie, "Sensor sintético para lecturas históricas locales."],
        );
        const sensorId = Number(sensorResult.insertId);
        await connection.query("INSERT INTO nodo_sensor (dispositivo_id,sensor_id,sensor_firmware_id,notas) VALUES (?,?,?,?)", [nodoId, sensorId, `demo-${modelo.toLowerCase()}-${sensorIndex + 1}`, "Componente sintético de prueba local"]);
        sensoresCreados.push({ sensorId, nodoId, nodoIndex: indiceNodo, modelo, battery: nodo.bateria });
        for (const nombreDato of datosPorModelo[modelo]) {
          await connection.query("INSERT IGNORE INTO sensor_measurement_config (sensor_id,tipo_dato_id) VALUES (?,?)", [sensorId, idsDato[nombreDato]]);
        }
        if (!tipo) throw new Error(`No se encontró la unidad del tipo de dato para ${modelo}.`);
      }

      if (nodo.actuador) {
        const [actuator] = await connection.query("INSERT INTO actuador (dispositivo_id,tipo_dispositivo_id,nombre,estado,encendido,control_automatico_activo) VALUES (?,?,?,'OPERATIVO',0,0)", [nodoId, idsModelo[nodo.actuador], nodo.actuador === "Riego" ? "Válvula de riego demo" : "Extractor de aire demo"]);
        actuadoresCreados.push(Number(actuator.insertId));
      }
    }

    let lecturasCreadas = 0;
    for (const sensor of sensoresCreados) {
      for (let punto = 0; punto < PUNTOS_POR_SERIE; punto += 1) {
        const minutosAtras = (PUNTOS_POR_SERIE - 1 - punto) * MINUTOS_ENTRE_PUNTOS + 1;
        const muestras = valoresDeSensor(sensor.modelo, sensor.nodoIndex, punto);
        for (const [nombreDato, valor] of muestras) {
          const tipoDatoId = idsDato[nombreDato];
          await connection.query(
            `INSERT INTO lecturas (dato,dispositivo_id,tipo_dato_id,sensor_id,bateria_porcentaje,created_at,captured_at,sample_uptime_ms)
             VALUES (?,?,?,?,?,DATE_SUB(NOW(),INTERVAL ? MINUTE),DATE_SUB(NOW(),INTERVAL ? MINUTE),?)`,
        [valor, sensor.nodoId, tipoDatoId, sensor.sensorId, sensor.battery, minutosAtras, minutosAtras, punto * MINUTOS_ENTRE_PUNTOS * 60000],
          );
          lecturasCreadas += 1;
        }
      }
    }

    await connection.query("INSERT INTO local_demo_seed_marker (dataset_key) VALUES (?)", [CLAVE_DATASET]);
    await connection.commit();
    inicioTransaccion = false;
    console.log(`Muestra local cargada: ${ubicaciones.length} ubicaciones, ${nodoIds.length} nodos, ${gateways.length} gateways, ${sensoresCreados.length} sensores, ${actuadoresCreados.length} actuadores y ${lecturasCreadas} lecturas de hasta seis días.`);
  } catch (error) {
    if (inicioTransaccion) await connection.rollback();
    console.error("No se pudo cargar la muestra local:", error.message);
    throw error;
  } finally {
    connection.release();
  }
}
