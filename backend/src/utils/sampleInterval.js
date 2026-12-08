// The firmware stores the interval as uint16_t and rejects values below 30 s.
export const SAMPLE_INTERVAL_MIN_SECONDS = 30;
export const SAMPLE_INTERVAL_MAX_SECONDS = 65535;

export function isAllowedSampleInterval(value) {
  return typeof value === "number" && Number.isInteger(value) &&
    value >= SAMPLE_INTERVAL_MIN_SECONDS && value <= SAMPLE_INTERVAL_MAX_SECONDS;
}

export function describeSampleIntervalRange() {
  return `${SAMPLE_INTERVAL_MIN_SECONDS} a ${SAMPLE_INTERVAL_MAX_SECONDS} segundos`;
}
