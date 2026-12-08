import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import authRouter from "./auth.js";

test("limita intentos fallidos del endpoint de inicio de sesión", async (t) => {
  const envKeys = ["ADMIN_USER", "ADMIN_PASSWORD", "JWT_SECRET"];
  const previousEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  process.env.ADMIN_USER = "admin-test";
  process.env.ADMIN_PASSWORD = "password-test";
  process.env.JWT_SECRET = "jwt-secret-for-tests-only";

  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRouter);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    for (const key of envKeys) {
      if (previousEnv[key] === undefined) delete process.env[key];
      else process.env[key] = previousEnv[key];
    }
  });

  const url = `http://127.0.0.1:${server.address().port}/api/auth/login`;
  const request = (usuario, password) => fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ usuario, password }),
  });

  assert.equal((await request("admin-test", "password-test")).status, 200);
  for (let attempt = 0; attempt < 10; attempt += 1) {
    assert.equal((await request("admin-test", "incorrecta")).status, 401);
  }
  const limited = await request("admin-test", "incorrecta");
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) > 0);
});
