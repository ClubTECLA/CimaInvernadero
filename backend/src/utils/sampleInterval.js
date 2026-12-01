export const ALLOWED_SAMPLE_INTERVAL_SECONDS = Object.freeze([600, 1200, 2400, 3600]);

const allowedIntervals = new Set(ALLOWED_SAMPLE_INTERVAL_SECONDS);

export function isAllowedSampleInterval(value) {
  return typeof value === "number" && Number.isInteger(value) && allowedIntervals.has(value);
}
