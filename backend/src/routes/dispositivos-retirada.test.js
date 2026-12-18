import test from "node:test";
import assert from "node:assert/strict";
import router from "./dispositivos.js";
import { pool } from "../db.js";

const route = (path, method) => router.stack.find((layer) =>
  layer.route?.path === path && layer.route.methods[method]
).route.stack.at(-1).handle;
const retirar = route("/nodos/:nodoId/componentes/:categoria/:id", "delete");

function response() {
  return { code: 200, body: null, status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; } };
}

test("retira el sensor en una transacción sin borrar lecturas", async (t) => {
  const calls = [];
  const connection = {
    async beginTransaction() { calls.push("begin"); },
    async query(sql, args) { calls.push({ sql, args }); return [{ affectedRows: 1 }]; },
    async commit() { calls.push("commit"); },
    async rollback() { calls.push("rollback"); },
    release() { calls.push("release"); },
  };
  t.mock.method(pool, "getConnection", async () => connection);
  const res = response();
  await retirar({ params: { nodoId: "7", categoria: "sensor", id: "5" } }, res);
  assert.equal(res.code, 200);
  assert.equal(calls[0], "begin");
  assert.match(calls[1].sql, /estado='RETIRADO'/);
  assert.deepEqual(calls[1].args, ["5", "7"]);
  assert.match(calls[2].sql, /nodo_sensor/);
  assert.match(calls[3].sql, /control_automatico_activo=0/);
  assert.deepEqual(calls.slice(-2), ["commit", "release"]);
  assert.ok(!calls.some((call) => typeof call === "object" && /DELETE.*lecturas/i.test(call.sql)));
});

test("revierte la retirada si falla la desactivación del vínculo", async (t) => {
  const calls = [];
  const connection = {
    async beginTransaction() { calls.push("begin"); },
    async query(sql) {
      if (sql.includes("nodo_sensor")) throw new Error("DB test");
      return [{ affectedRows: 1 }];
    },
    async commit() { calls.push("commit"); },
    async rollback() { calls.push("rollback"); },
    release() { calls.push("release"); },
  };
  t.mock.method(pool, "getConnection", async () => connection);
  t.mock.method(console, "error", () => {});
  const res = response();
  await retirar({ params: { nodoId: "7", categoria: "sensor", id: "5" } }, res);
  assert.equal(res.code, 500);
  assert.deepEqual(calls, ["begin", "rollback", "release"]);
});

test("la consulta de componentes excluye sensores retirados", async (t) => {
  const consultas = [];
  t.mock.method(pool, "query", async (sql) => { consultas.push(sql); return [[]]; });
  const res = response();
  await route("/nodos/:id/componentes", "get")({ params: { id: "7" } }, res);
  assert.equal(res.code, 200);
  assert.match(consultas[1], /s\.estado <> 'RETIRADO'/);
});
