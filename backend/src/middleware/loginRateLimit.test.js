import test from "node:test";
import assert from "node:assert/strict";
import { createLoginRateLimit } from "./loginRateLimit.js";

function invoke(limiter, ip = "192.0.2.10") {
  const req = { ip };
  const headers = {};
  let statusCode = 200;
  let body;
  let continued = false;
  const res = {
    set(name, value) { headers[name] = value; return this; },
    status(value) { statusCode = value; return this; },
    json(value) { body = value; return this; },
  };
  limiter(req, res, () => { continued = true; });
  return { req, headers, statusCode, body, continued };
}

test("limita intentos fallidos y desbloquea después de la ventana", () => {
  let currentTime = 1000;
  const limiter = createLoginRateLimit({ maxFailures: 2, windowMs: 5000, now: () => currentTime });

  const first = invoke(limiter);
  assert.equal(first.continued, true);
  first.req.registerLoginFailure();
  const second = invoke(limiter);
  second.req.registerLoginFailure();

  const blocked = invoke(limiter);
  assert.equal(blocked.continued, false);
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.headers["Retry-After"], "5");

  currentTime += 5001;
  assert.equal(invoke(limiter).continued, true);
});

test("un inicio correcto reinicia el contador y el límite no depende de la IP del proxy", () => {
  const limiter = createLoginRateLimit({ maxFailures: 2, windowMs: 5000 });
  const failed = invoke(limiter);
  failed.req.registerLoginFailure();
  const success = invoke(limiter, "192.0.2.10");
  success.req.clearLoginFailures();
  invoke(limiter, "192.0.2.10").req.registerLoginFailure();
  assert.equal(invoke(limiter, "192.0.2.10").continued, true);

  const otherSource = invoke(limiter, "192.0.2.11");
  otherSource.req.registerLoginFailure();
  assert.equal(invoke(limiter, "192.0.2.12").statusCode, 429);
});
