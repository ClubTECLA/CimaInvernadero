import { leerRespuesta } from "./Control";

describe("leerRespuesta en Control", () => {
  test("devuelve un cuerpo JSON válido", async () => {
    const respuesta = { ok: true, json: async () => [] };

    await expect(leerRespuesta(respuesta, "No fue posible cargar nodos")).resolves.toEqual([]);
  });

  test("convierte un cuerpo vacío o HTML en un mensaje recuperable", async () => {
    const respuesta = { ok: true, json: async () => null };

    await expect(leerRespuesta(respuesta, "No fue posible cargar nodos")).rejects.toThrow(
      "No fue posible cargar nodos. El servidor no devolvió datos válidos; compruebe la conexión e inténtelo de nuevo.",
    );
  });
});
