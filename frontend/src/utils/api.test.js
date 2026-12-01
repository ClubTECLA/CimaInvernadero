import { fetchJson } from "./api";

describe("fetchJson", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("returns valid JSON responses", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      json: async () => [{ id: 1, nombre: "Invernadero" }],
    });

    await expect(fetchJson("/api/catalogos/ubicaciones")).resolves.toEqual([
      { id: 1, nombre: "Invernadero" },
    ]);
  });

  test("rejects a successful response that is not valid JSON", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      json: async () => {
        throw new SyntaxError("Unexpected token <");
      },
    });

    await expect(fetchJson("/api/catalogos/ubicaciones")).rejects.toThrow(
      "El servidor devolvió una respuesta vacía o no válida",
    );
  });

  test("rejects a successful empty JSON response", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      json: async () => null,
    });

    await expect(fetchJson("/api/catalogos/ubicaciones")).rejects.toThrow(
      "El servidor devolvió una respuesta vacía o no válida",
    );
  });
});
