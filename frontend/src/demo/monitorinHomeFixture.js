import greenhousePhoto from "../Assets/invernadero.png";
import greenhouseMap6k from "../Assets/Invernadero_6K.png";
import greenhousePlan from "../Assets/monitorin-greenhouse-plan-watercolor.webp";
import watercolorSite from "../Assets/monitorin-greenhouse-site-watercolor.webp";
import nodeIllustration from "../Assets/default-node-illustration.png";
import nodeIcon from "../Assets/icono_nodo_default.png";

export const DEMO_HOME = new URLSearchParams(window.location.search).get("demo") === "home";

// Lecturas, nodos y actuadores son de muestra; las ubicaciones se resuelven contra el catálogo local.
const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const hoursAgo = (hours) => minutesAgo(hours * 60);

const locations = [
  {
    id: "review-site-main",
    nombre: "Invernadero",
    descripcion: "Ubicación principal del proyecto",
    largo: 9.7,
    ancho: 6.72,
    altura: 2.55,
    map_image_path: greenhousePlan,
    image_path: greenhousePhoto,
  },
  {
    id: "review-site-annex",
    nombre: "Módulo de cultivo norte",
    descripcion: "Área de cultivo de prueba con seguimiento de ambiente, suelo y ventilación.",
    largo: 14,
    ancho: 9,
    altura: 3.5,
    map_image_path: greenhouseMap6k,
    image_path: watercolorSite,
  },
];

const nodeSpecs = [
  [3101, "review-site-main", "Nodo 1 · Centro", "Pasillo central", 4, 3, "OPERATIVO", "BATERIA", 82, 300, 2, 0],
  [3102, "review-site-main", "Nodo 2 · Norte", "Cama norte", 8.5, 2.5, "OPERATIVO", "CORRIENTE_DIRECTA", null, 600, 7, 1],
  [3103, "review-site-main", "Nodo 3 · Este", "Cama este", 7.8, 5.1, "EN MANTENIMIENTO", "BATERIA", 46, 900, 28, 0],
  [3104, "review-site-main", "Nodo 4 · Sur", "Pasillo sur", 5.2, 5.6, "OPERATIVO", "BATERIA", 18, 300, 4, 1],
  [3105, "review-site-main", "Nodo 5 · Oeste", "Cama oeste", 2.5, 4.8, "FALLANDO", "BATERIA", 33, 1200, 36, 0],
  [3106, "review-site-main", "Nodo 6 · Acceso", "Puerta del módulo", 8.2, 4.4, "INACTIVO", "BATERIA", null, 600, 190, 1],
  [3201, "review-site-annex", "Nodo 7 · Centro", "Cama central", 7, 4, "OPERATIVO", "BATERIA", 67, 300, 3, 0],
  [3202, "review-site-annex", "Nodo 8 · Este", "Lateral este", 11, 6, "OPERATIVO", "BATERIA", 25, 600, 11, 1],
  [3203, "review-site-annex", "Nodo 9 · Oeste", "Lateral oeste", 3, 6, "EN MANTENIMIENTO", "BATERIA", 54, 900, 22, 0],
];

const nodes = nodeSpecs.map(([id, ubicacion_id, nombre, zona, largo, ancho, estado, tipo_alimentacion, bateria_porcentaje, intervalo_calculado_segundos, minutosSinReporte, art]) => ({
  id,
  ubicacion_id,
  nombre,
  zona,
  zona_id: id + 10000,
  specs_id: id + 10000,
  descripcion_nodo: `Punto de monitoreo para ${zona.toLowerCase()}.`,
  largo,
  ancho,
  altura: 1.2,
  estado,
  tipo_alimentacion,
  bateria_porcentaje,
  intervalo_calculado_segundos,
  ultima_comunicacion: minutesAgo(minutosSinReporte),
  image_path: art ? nodeIcon : nodeIllustration,
  image_path_nodo: art ? nodeIcon : nodeIllustration,
  image_variant: art ? "chip-default" : null,
  estado_comunicacion: minutosSinReporte > 30 ? "ATRASADO" : "RECIENTE",
  heartbeat_grace_seconds: 120,
  management_poll_interval_seconds: intervalo_calculado_segundos,
}));

const metricDefinitions = [
  { tipo_dato_id: 1, tipo_dato: "Temperatura", unidad: "°C", sensor: "Sensor", sensorOffset: 1, base: 24.2, step: 0.6 },
  { tipo_dato_id: 1, tipo_dato: "Temperatura", unidad: "°C", sensor: "Sensor", sensorOffset: 2, base: 25.1, step: 0.4 },
  { tipo_dato_id: 2, tipo_dato: "Humedad", unidad: "%", sensor: "Sensor", sensorOffset: 3, base: 56, step: 3 },
  { tipo_dato_id: 2, tipo_dato: "Humedad", unidad: "%", sensor: "Sensor", sensorOffset: 4, base: 61, step: 2 },
  { tipo_dato_id: 3, tipo_dato: "Humedad del suelo", unidad: "%", sensor: "Sensor", sensorOffset: 5, base: 36, step: 4 },
  { tipo_dato_id: 3, tipo_dato: "Humedad del suelo", unidad: "%", sensor: "Sensor", sensorOffset: 6, base: 42, step: 3 },
  { tipo_dato_id: 4, tipo_dato: "Intensidad lumínica", unidad: "lx", sensor: "Sensor", sensorOffset: 7, base: 820, step: 65 },
  { tipo_dato_id: 5, tipo_dato: "CO₂", unidad: "ppm", sensor: "Sensor", sensorOffset: 8, base: 590, step: 28 },
];

const readings = nodes.flatMap((node, nodeIndex) => metricDefinitions.map((metric, metricIndex) => {
  const sensorId = node.id * 10 + metric.sensorOffset;
  const dato = Number((metric.base + nodeIndex * metric.step * 0.18 + (metricIndex % 2) * 0.15).toFixed(metric.unidad === "°C" ? 1 : 0));
  return {
    id: `review-latest-${node.id}-${sensorId}`,
    dispositivo_id: node.id,
    dispositivo: node.nombre,
    ubicacion_id: node.ubicacion_id,
    zona_id: node.zona_id,
    zona: node.zona,
    tipo_dato_id: metric.tipo_dato_id,
    tipo_dato: metric.tipo_dato,
    unidad: metric.unidad,
    dato: String(dato),
    promedio: String(dato),
    cantidad_lecturas: 1,
    sensor: metric.sensor,
    sensor_id: String(sensorId),
    sensor_nombre: `${metric.sensor} #${sensorId}`,
    sensor_identificador: `Punto ${metric.sensorOffset}`,
    captured_at: minutesAgo(4 + metricIndex * 3 + nodeIndex),
    received_at: minutesAgo(3 + metricIndex * 3 + nodeIndex),
    created_at: minutesAgo(4 + metricIndex * 3 + nodeIndex),
  };
}));

const historyReadings = nodes.flatMap((node, nodeIndex) => metricDefinitions.flatMap((metric, metricIndex) =>
  Array.from({ length: 8 }, (_, sampleIndex) => {
    const latest = readings.find((reading) => reading.dispositivo_id === node.id && reading.sensor_id === String(node.id * 10 + metric.sensorOffset));
    const delta = (sampleIndex - 3.5) * metric.step * 0.22;
    const raw = Number(latest.dato) + delta;
    const dato = metric.unidad === "°C" ? raw.toFixed(1) : String(Math.round(raw));
    const timestamp = hoursAgo(sampleIndex * 3 + metricIndex * 0.06 + nodeIndex * 0.02);
    return {
      ...latest,
      id: `review-history-${node.id}-${metric.sensorOffset}-${sampleIndex}`,
      dato,
      captured_at: timestamp,
      received_at: timestamp,
      created_at: timestamp,
    };
  }),
));

export function calcularPromediosPorTipo(readingList, locationId, now = Date.now()) {
  const inicioPeriodo = now - 60 * 60_000;
  const groups = new Map();
  readingList.forEach((reading) => {
    const timestamp = new Date(reading.captured_at || reading.created_at).getTime();
    if (reading.dato === null || reading.dato === undefined || String(reading.dato).trim() === "") return;
    const value = Number(reading.dato);
    if (String(reading.ubicacion_id) !== String(locationId)
      || !Number.isFinite(timestamp) || timestamp < inicioPeriodo || timestamp > now
      || !Number.isFinite(value)) return;

    const typeKey = reading.tipo_dato_id ?? reading.tipo_dato;
    const key = `${typeKey}:${reading.unidad || ""}`;
    const group = groups.get(key) || {
      ubicacion_id: locationId,
      tipo_dato_id: reading.tipo_dato_id,
      tipo_dato: reading.tipo_dato,
      unidad: reading.unidad,
      values: [],
    };
    group.values.push(value);
    groups.set(key, group);
  });
  return [...groups.values()].map(({ values, ...average }) => ({
    ...average,
    promedio: (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2),
    cantidad_lecturas: values.length,
  }));
}

const averages = locations.flatMap((location) => calcularPromediosPorTipo(readings, location.id));

const actuatorSpecs = [
  [5101, 3101, "Extractor de aire", "OPERATIVO", false, true],
  [5102, 3101, "Válvula de riego", "OPERATIVO", true, true],
  [5103, 3101, "Ventana cenital", "OPERATIVO", false, true],
  [5104, 3101, "Bomba de recirculación", "OPERATIVO", false, true],
  [5105, 3102, "Ventilador norte", "OPERATIVO", true, false],
  [5106, 3103, "Válvula de goteo", "EN MANTENIMIENTO", false, true],
  [5107, 3104, "Extractor sur", "OPERATIVO", false, false],
  [5108, 3201, "Ventilación central", "OPERATIVO", true, true],
  [5109, 3202, "Válvula lateral", "OPERATIVO", false, true],
];

const actuators = actuatorSpecs.map(([id, nodo_id, nombre, estado, encendido, control_automatico_activo]) => ({
  id,
  nodo_id,
  categoria: "ACTUADOR",
  tipo: nombre,
  nombre,
  estado,
  encendido,
  control_automatico_activo,
}));

const sensorComponents = nodes.flatMap((node) => metricDefinitions.map((metric) => ({
  id: node.id * 10 + metric.sensorOffset,
  nodo_id: node.id,
  categoria: "SENSOR",
  tipo: metric.tipo_dato,
  nombre: `${metric.tipo_dato} · Punto ${metric.sensorOffset}`,
  tipo_id: 9000 + metric.tipo_dato_id,
  tipo_dato_id: metric.tipo_dato_id,
  estado: node.estado === "OPERATIVO" ? "OPERATIVO" : node.estado,
  unidad: metric.unidad,
})));
const componentsByNode = nodes.reduce((map, node) => {
  map[node.id] = [
    ...sensorComponents.filter((sensor) => sensor.nodo_id === node.id),
    ...actuators.filter((actuator) => actuator.nodo_id === node.id),
  ];
  return map;
}, {});

const rulesByActuator = {};
actuators.filter((actuator) => actuator.control_automatico_activo).forEach((actuator, index) => {
  const nodeSensors = (componentsByNode[actuator.nodo_id] || []).filter((item) => item.categoria === "SENSOR");
  const sensor = nodeSensors[index % nodeSensors.length];
  if (!sensor) return;
  const reading = readings.find((item) => item.dispositivo_id === actuator.nodo_id && item.sensor_id === String(sensor.id));
  rulesByActuator[actuator.id] = [{
    id: actuator.id * 10,
    sensor_id: sensor.id,
    sensor: sensor.nombre,
    sensor_estado: sensor.estado,
    tipo_dato_id: sensor.tipo_dato_id,
    tipo_dato: sensor.tipo,
    unidad: sensor.unidad,
    valor_minimo: Math.max(0, Number(reading?.dato || 20) - (sensor.unidad === "°C" ? 2 : 10)),
    valor_maximo: Number(reading?.dato || 20) + (sensor.unidad === "°C" ? 2 : 10),
    modo: index % 2 ? "ACTIVAR_ENCIMA" : "ACTIVAR_DEBAJO",
  }];
});

export const demoHomeFixture = {
  locations,
  nodes,
  readings,
  historyReadings,
  averages,
  actuators,
  componentsByNode,
  rulesByActuator,
  dataTypes: [
    { id: 1, nombre: "Temperatura" },
    { id: 2, nombre: "Humedad" },
    { id: 3, nombre: "Humedad del suelo" },
    { id: 4, nombre: "Intensidad lumínica" },
    { id: 5, nombre: "CO₂" },
  ],
  deviceTypes: [
    { id: 9001, nombre: "Termómetro", tipo_dato_ids: [1] },
    { id: 9002, nombre: "Higrómetro", tipo_dato_ids: [2] },
    { id: 9003, nombre: "Sensor de humedad del suelo", tipo_dato_ids: [3] },
    { id: 9004, nombre: "Sensor de luz", tipo_dato_ids: [4] },
    { id: 9005, nombre: "Sensor de CO₂", tipo_dato_ids: [5] },
  ],
  zones: nodes.map((node) => ({ id: node.zona_id, ubicacion_id: node.ubicacion_id, zona: node.zona, nodo_id: node.id })),
};

export const getDemoReadingsForNode = (nodeId) => demoHomeFixture.readings.filter((reading) => String(reading.dispositivo_id) === String(nodeId));
export const getDemoNodesForLocation = (locationId) => demoHomeFixture.nodes.filter((node) => String(node.ubicacion_id) === String(locationId));
export const getDemoAveragesForLocation = (locationId, now = Date.now()) => calcularPromediosPorTipo(demoHomeFixture.readings, locationId, now);
export const getDemoLocationFixtureId = (locationId, ubicaciones = []) => {
  const idDirecto = demoHomeFixture.locations.find((ubicacion) => String(ubicacion.id) === String(locationId));
  if (idDirecto) return idDirecto.id;
  const indice = ubicaciones.findIndex((ubicacion) => String(ubicacion.id) === String(locationId));
  return demoHomeFixture.locations[indice]?.id ?? null;
};
export const getDemoHistoryForFilters = ({ locationId, nodeIds = [], typeIds = [], zoneIds = [], start = "", end = "" } = {}) => {
  const selectedNodes = new Set(nodeIds.map(String));
  const selectedTypes = new Set(typeIds.map(String));
  const selectedZones = new Set(zoneIds.map(String));
  const startTime = start ? new Date(start).getTime() : -Infinity;
  const endTime = end ? new Date(end).getTime() + 59_999 : Infinity;
  return demoHomeFixture.historyReadings.filter((reading) => {
    const zone = demoHomeFixture.zones.find((item) => String(item.nodo_id) === String(reading.dispositivo_id));
    const timestamp = new Date(reading.created_at).getTime();
    return (!locationId || String(reading.ubicacion_id) === String(locationId))
      && (!selectedNodes.size || selectedNodes.has(String(reading.dispositivo_id)))
      && (!selectedTypes.size || selectedTypes.has(String(reading.tipo_dato_id)))
      && (!selectedZones.size || selectedZones.has(String(zone?.id)))
      && timestamp >= startTime && timestamp <= endTime;
  }).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
};
