// IDs lógicos que reconoce el firmware actual del nodo: prefijo fijo por modelo y solo se elige el número.
// SEN0193 usa 1..4 para los canales A0..A3. Debe coincidir con backend/src/utils/sensorFirmwareIds.js.
export const MODELOS_FIRMWARE = [
  { clave: "dht22", modelo: "DHT22", prefijo: "dht22-", numeros: [{ numero: 1, texto: "1" }], descripcion: "temperatura y humedad del aire" },
  { clave: "veml7700", modelo: "VEML7700", prefijo: "veml7700-", numeros: [{ numero: 1, texto: "1" }], descripcion: "luz" },
  { clave: "sen0193", modelo: "SEN0193", prefijo: "sen0193-", descripcion: "humedad del sustrato",
    numeros: [1, 2, 3, 4].map((numero) => ({ numero, texto: `${numero} · canal A${numero - 1}` })) },
];

export const IDS_FIRMWARE_CONOCIDOS = MODELOS_FIRMWARE.flatMap((modelo) => modelo.numeros.map(({ numero, texto }) => ({
  id: `${modelo.prefijo}${numero}`,
  texto: `${modelo.modelo}${modelo.numeros.length > 1 ? ` en A${numero - 1}` : ""} · ${modelo.descripcion}`,
  etiquetaNumero: texto,
})));

export const PATRON_ID_FIRMWARE = /^[A-Za-z0-9._:-]{1,100}$/;

export function normalizarIdFirmware(valor) {
  return String(valor ?? "").trim().toLowerCase();
}

export function esIdFirmwareConocido(valor) {
  const id = normalizarIdFirmware(valor);
  return IDS_FIRMWARE_CONOCIDOS.some((item) => item.id === id);
}

export function modeloFirmware(...nombres) {
  const texto = nombres.map((nombre) => String(nombre ?? "")).join(" ").toLowerCase().replace(/[^a-z0-9]/g, "");
  return MODELOS_FIRMWARE.find((modelo) => texto.includes(modelo.clave)) || null;
}

// Número elegido si el ID guardado corresponde al modelo; null si no cumple (DHT-4, sen-5, legacy-4…).
export function numeroIdFirmware(valor, modelo) {
  if (!modelo) return null;
  const id = normalizarIdFirmware(valor);
  const opcion = modelo.numeros.find(({ numero }) => `${modelo.prefijo}${numero}` === id);
  return opcion ? opcion.numero : null;
}
