import { obtenerEstadosLeyendaMapa } from "./dispositivoFormatters";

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
