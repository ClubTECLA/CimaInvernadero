import test from "node:test";
import assert from "node:assert/strict";
import { createLoginRateLimit } from "./loginRateLimit.js";

function invoke(limiter, ip = "192.0.2.1") {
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

test("bloquea intentos fallidos al alcanzar el límite y se restablece al vencer la ventana", () => {
  let currentTime = 1000;
  const limiter = createLoginRateLimit({ maxFailures: 2, windowMs: 5000, now: () => currentTime });
  invoke(limiter).req.registerLoginFailure();
  invoke(limiter).req.registerLoginFailure();
  const blocked = invoke(limiter);
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.headers["Retry-After"], "5");
  currentTime += 5001;
  assert.equal(invoke(limiter).continued, true);
});

test("un inicio exitoso reinicia el contador", () => {
  const limiter = createLoginRateLimit({ maxFailures: 2, windowMs: 5000 });
  const request = invoke(limiter).req;
  request.registerLoginFailure();
  request.registerLoginFailure();
  request.clearLoginFailures();
  assert.equal(invoke(limiter).continued, true);
});

test("los intentos desde una dirección no bloquean al administrador desde otra", () => {
  const limiter = createLoginRateLimit({ maxFailures: 2, windowMs: 5000 });
  invoke(limiter, "192.0.2.10").req.registerLoginFailure();
  invoke(limiter, "192.0.2.10").req.registerLoginFailure();

  assert.equal(invoke(limiter, "192.0.2.10").statusCode, 429);
  assert.equal(invoke(limiter, "192.0.2.11").continued, true);
});
