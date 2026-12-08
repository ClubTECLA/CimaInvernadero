import { etiquetaZona } from "./zonas";

describe("etiquetaZona", () => {
  test("combina el número estable con el nombre de la zona", () => {
    expect(etiquetaZona({ numero: 3, zona: "Pasillo central" })).toBe("3 · Pasillo central");
  });

  test("usa el número alternativo para datos antiguos y conserva Sin zona", () => {
    expect(etiquetaZona({ zona: "Norte" }, 2)).toBe("2 · Norte");
    expect(etiquetaZona({ zona: "Sin zona" }, 2)).toBe("Sin zona");
  });
});
