import test from "node:test";
import assert from "node:assert/strict";
import { compactarNumerosZona, siguienteNumeroZona } from "./zoneNumbering.js";

test("asigna el primer número disponible en orden", () => {
  assert.equal(siguienteNumeroZona([1, 2, 3]), 4);
  assert.equal(siguienteNumeroZona([1, 3]), 2);
  assert.equal(siguienteNumeroZona([]), 1);
});

test("compacta en orden ascendente y libera cada número antes de reasignarlo", async () => {
  const consultas = [];
  const connection = {
    async query(sql, params) {
      consultas.push([sql, params]);
      if (sql.startsWith("SELECT")) return [[{ id: 3, numero: 3 }, { id: 4, numero: 4 }]];
      return [{ affectedRows: 1 }];
    },
  };

  await compactarNumerosZona(connection, 7, 2);

  assert.deepEqual(consultas.slice(1), [
    ["UPDATE zona SET numero = ? WHERE id = ?", [2, 3]],
    ["UPDATE zona SET numero = ? WHERE id = ?", [3, 4]],
  ]);
});
