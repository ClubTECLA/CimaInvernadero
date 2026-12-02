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
      "El servidor devolvió una respuesta vacía o no válida. Inténtelo de nuevo.",
    );
  });

  test("rejects a successful empty JSON response", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      json: async () => null,
    });

    await expect(fetchJson("/api/catalogos/ubicaciones")).rejects.toThrow(
      "El servidor devolvió una respuesta vacía o no válida. Inténtelo de nuevo.",
    );
  });

  test("shows a clear Spanish message when the server cannot be reached", async () => {
    jest.spyOn(global, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));

    await expect(fetchJson("/api/dispositivos")).rejects.toThrow(
      "No fue posible conectar con el servidor. Compruebe su conexión e inténtelo de nuevo.",
    );
  });

  test.each([
    [401, "La sesión terminó. Inicie sesión nuevamente."],
    [403, "No tiene permiso para realizar esta acción."],
    [404, "No se encontró la información solicitada."],
    [408, "La solicitud tardó demasiado. Inténtelo de nuevo."],
    [429, "Hay muchas solicitudes en este momento. Espere un momento e inténtelo de nuevo."],
  ])("explains an HTTP %i response in plain Spanish", async (status, expected) => {
    jest.spyOn(global, "fetch").mockResolvedValue({
      ok: false,
      status,
      json: async () => ({ error: "Internal technical detail" }),
    });

    await expect(fetchJson("/api/dispositivos")).rejects.toThrow(expected);
  });

  test("preserves useful conflict and validation messages from the server", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({ error: "Este nodo ya está vinculado a otro gateway." }),
    });

    await expect(fetchJson("/api/gateway/v1/gateways/2/nodes")).rejects.toThrow(
      "Este nodo ya está vinculado a otro gateway.",
    );
  });

  test("does not expose internal server details on HTTP 500", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: "ER_ACCESS_DENIED: db password at /srv/app" }),
    });

    await expect(fetchJson("/api/dispositivos")).rejects.toThrow(
      "El servidor encontró un problema. Inténtelo de nuevo más tarde.",
    );
  });

  test("does not turn an intentional request cancellation into a connection alert", async () => {
    const cancellation = new DOMException("Aborted", "AbortError");
    jest.spyOn(global, "fetch").mockRejectedValue(cancellation);

    await expect(fetchJson("/api/dispositivos")).rejects.toBe(cancellation);
  });
});
