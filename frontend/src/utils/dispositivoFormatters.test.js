import { formatearValorLectura, obtenerEstadosLeyendaMapa } from "./dispositivoFormatters";

describe("obtenerEstadosLeyendaMapa", () => {
  test("devuelve solo los estados reconocidos que aparecen en los nodos del mapa", () => {
    const resultado = obtenerEstadosLeyendaMapa([
      { estado: "OPERATIVO" },
      { estado: "OPERATIVO" },
      { estado: "EN MANTENIMIENTO" },
      { estado: "ESTADO DESCONOCIDO" },
    ]);

    expect(resultado.map(({ label }) => label)).toEqual([
      "Operativo",
      "En mantenimiento",
    ]);
  });

  test("no muestra categorías cuando no hay estados reconocidos", () => {
    expect(obtenerEstadosLeyendaMapa([])).toEqual([]);
    expect(obtenerEstadosLeyendaMapa([{ estado: null }, { estado: "" }])).toEqual([]);
  });
});

describe("formatearValorLectura", () => {
  test.each([
    [0.444444, "0.44"], [97.111111, "97.11"], [100, "100"],
    [0.00720461, "0.0072"], [0, "0"], [null, "Sin lectura"],
  ])("formatea %s sin recortar la lectura", (valor, esperado) => {
    expect(formatearValorLectura(valor)).toBe(esperado);
  });
});
