import test from "node:test";
import assert from "node:assert/strict";
import { ALLOWED_SAMPLE_INTERVAL_SECONDS, isAllowedSampleInterval } from "./sampleInterval.js";

test("sample intervals accept only the four v3 firmware cadences as JSON integers", () => {
  assert.deepEqual(ALLOWED_SAMPLE_INTERVAL_SECONDS, [600, 1200, 2400, 3600]);
  for (const interval of ALLOWED_SAMPLE_INTERVAL_SECONDS) assert.equal(isAllowedSampleInterval(interval), true);
  for (const interval of [0, 5, 300, 599, 601, 900, 1800, 3599, 3601, 86400, "600", null]) {
    assert.equal(isAllowedSampleInterval(interval), false, `rejects unsupported interval ${String(interval)}`);
  }
});
