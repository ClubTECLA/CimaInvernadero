import test from "node:test";
import assert from "node:assert/strict";
import { normalizarMacGateway } from "./gatewayIdentity.js";

test("normaliza una MAC unicast de gateway", () => {
  assert.equal(normalizarMacGateway(" 02:aa:bb:cc:dd:ee "), "02:AA:BB:CC:DD:EE");
});

test("rechaza MAC incompleta, cero, multicast y broadcast", () => {
  for (const value of ["", "02:AA:BB:CC:DD", "00:00:00:00:00:00", "01:AA:BB:CC:DD:EE", "FF:FF:FF:FF:FF:FF"]) {
    assert.equal(normalizarMacGateway(value), null, value);
  }
});
