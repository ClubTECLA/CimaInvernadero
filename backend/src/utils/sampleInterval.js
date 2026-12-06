// El protocolo usa uint16; el mínimo de 30 s evita tráfico excesivo por error.
export const SAMPLE_INTERVAL_MIN_SECONDS = 30;
export const SAMPLE_INTERVAL_MAX_SECONDS = 65535;

export function isAllowedSampleInterval(value) {
  return typeof value === "number" && Number.isInteger(value) &&
    value >= SAMPLE_INTERVAL_MIN_SECONDS && value <= SAMPLE_INTERVAL_MAX_SECONDS;
}
