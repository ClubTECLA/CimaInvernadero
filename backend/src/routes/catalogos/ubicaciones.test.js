import test from "node:test";
import assert from "node:assert/strict";
import { validarUbicacion } from "./ubicaciones.js";

test("validarUbicacion normaliza nombre, dimensiones e imagen opcional", () => {
  assert.deepEqual(
    validarUbicacion({ nombre: "  Sector norte ", largo: "9.7", ancho: 6.72, altura: 2.55 }),
    {
      nombre: "Sector norte",
      largo: 9.7,
      ancho: 6.72,
      altura: 2.55,
      descripcion: null,
      image_path: null,
      map_image_path: null,
    },
  );
});

test("validarUbicacion rechaza dimensiones vacías, no finitas o no positivas", () => {
  for (const value of [undefined, "", "NaN", 0, -1]) {
    assert.match(validarUbicacion({ nombre: "Invernadero", largo: value, ancho: 6, altura: 2 }).error, /mayores que cero/);
  }
});

test("validarUbicacion rechaza rutas activas y texto excesivo", () => {
  assert.match(validarUbicacion({ nombre: " ", largo: 1, ancho: 1, altura: 1 }).error, /nombre/);
  assert.match(validarUbicacion({ nombre: "Sitio", largo: 1, ancho: 1, altura: 1, image_path: "javascript:alert(1)" }).error, /imagen/);
  assert.match(validarUbicacion({ nombre: "Sitio", largo: 1, ancho: 1, altura: 1, descripcion: "x".repeat(501) }).error, /descripción/);
});
