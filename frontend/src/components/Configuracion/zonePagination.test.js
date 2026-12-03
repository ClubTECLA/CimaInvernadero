import { obtenerPaginaZonas, paginasDeZonas, ZONAS_POR_PAGINA } from "./zonePagination";

describe("paginación de zonas", () => {
  const zonas = Array.from({ length: 12 }, (_, index) => ({ id: index + 1 }));

  test("limita la lista a cinco elementos y conserva todos en páginas sucesivas", () => {
    expect(ZONAS_POR_PAGINA).toBe(5);
    expect(paginasDeZonas(zonas.length)).toBe(3);
    expect(obtenerPaginaZonas(zonas, 1).map(({ id }) => id)).toEqual([1, 2, 3, 4, 5]);
    expect(obtenerPaginaZonas(zonas, 2).map(({ id }) => id)).toEqual([6, 7, 8, 9, 10]);
    expect(obtenerPaginaZonas(zonas, 3).map(({ id }) => id)).toEqual([11, 12]);
  });

  test("mantiene la página dentro del rango y tolera una lista vacía", () => {
    expect(obtenerPaginaZonas(zonas, 99).map(({ id }) => id)).toEqual([11, 12]);
    expect(obtenerPaginaZonas(zonas, 0).map(({ id }) => id)).toEqual([1, 2, 3, 4, 5]);
    expect(paginasDeZonas(0)).toBe(1);
    expect(obtenerPaginaZonas([], 1)).toEqual([]);
  });
});
