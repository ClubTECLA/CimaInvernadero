// IDs lógicos que reconoce el firmware actual del nodo: prefijo fijo por modelo y un número.
// SEN0193 usa 1..4 para los canales A0..A3. Debe coincidir con frontend/src/utils/sensorFirmwareIds.js.
export const MODELOS_FIRMWARE = [
  { clave: "dht22", modelo: "DHT22", prefijo: "dht22-", maximo: 1 },
  { clave: "veml7700", modelo: "VEML7700", prefijo: "veml7700-", maximo: 1 },
  { clave: "sen0193", modelo: "SEN0193", prefijo: "sen0193-", maximo: 4 },
];

export function modeloFirmware(...nombres) {
  const texto = nombres.map((nombre) => String(nombre ?? "")).join(" ").toLowerCase().replace(/[^a-z0-9]/g, "");
  return MODELOS_FIRMWARE.find((modelo) => texto.includes(modelo.clave)) || null;
}

export function validarIdFirmwareSensor(valor, ...nombresModelo) {
  const id = String(valor ?? "").trim().toLowerCase();
  if (!/^[a-z0-9._:-]{1,100}$/.test(id)) return { valid: false, error: "sensor_firmware_id solo admite letras, números, punto, guion, guion bajo o dos puntos" };
  const modelo = modeloFirmware(...nombresModelo);
  if (!modelo) return { valid: true, id };
  const numero = id.startsWith(modelo.prefijo) ? Number(id.slice(modelo.prefijo.length)) : NaN;
  if (!Number.isInteger(numero) || numero < 1 || numero > modelo.maximo || `${modelo.prefijo}${numero}` !== id) {
    const permitidos = Array.from({ length: modelo.maximo }, (_, i) => `${modelo.prefijo}${i + 1}`).join(", ");
    return { valid: false, error: `Para un sensor ${modelo.modelo} el ID en el firmware debe ser ${permitidos}` };
  }
  return { valid: true, id };
}
