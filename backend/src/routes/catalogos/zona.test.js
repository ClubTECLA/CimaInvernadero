import test from "node:test";
import assert from "node:assert/strict";
import { zonasSeTraslapan } from "../../utils/zonas.js";

const base = { largo_inicio: 0, largo_fin: 2, ancho_inicio: 0, ancho_fin: 2 };

test("zonasSeTraslapan detecta cruce de interiores", () => {
  assert.equal(zonasSeTraslapan(base, { largo_inicio: 1, largo_fin: 3, ancho_inicio: 1, ancho_fin: 3 }), true);
});

test("zonasSeTraslapan permite bordes contiguos y áreas separadas", () => {
  assert.equal(zonasSeTraslapan(base, { largo_inicio: 2, largo_fin: 4, ancho_inicio: 0, ancho_fin: 2 }), false);
  assert.equal(zonasSeTraslapan(base, { largo_inicio: 3, largo_fin: 4, ancho_inicio: 3, ancho_fin: 4 }), false);
});
