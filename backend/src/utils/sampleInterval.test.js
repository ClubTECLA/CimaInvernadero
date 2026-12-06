import test from "node:test";
import assert from "node:assert/strict";
import { SAMPLE_INTERVAL_MAX_SECONDS, SAMPLE_INTERVAL_MIN_SECONDS, isAllowedSampleInterval } from "./sampleInterval.js";

test("sample interval accepts any supported uint16 cadence from the safe 30-second floor", () => {
  assert.equal(SAMPLE_INTERVAL_MIN_SECONDS, 30);
  assert.equal(SAMPLE_INTERVAL_MAX_SECONDS, 65535);
  for (const interval of [30, 31, 60, 300, 600, 900, 1800, 3600, 65535]) {
    assert.equal(isAllowedSampleInterval(interval), true, `accepts ${interval} seconds`);
  }
  for (const interval of [0, 5, 29, 65536, 86400, 30.5, "30", null]) {
    assert.equal(isAllowedSampleInterval(interval), false, `rejects unsupported interval ${String(interval)}`);
  }
});
