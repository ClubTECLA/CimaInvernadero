import { API_URL } from "../../utils/api";
import { fetchAuth } from "../../utils/fetchAuth";

export const gatewayApi = `${API_URL}/api/gateway/v1`;

export async function gatewayJson(url, options) {
  let response;
  try {
    response = await fetchAuth(url, options);
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new Error("No fue posible conectar con el servidor. Compruebe su conexión e inténtelo de nuevo.");
  }

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status >= 500) {
      throw new Error("El servidor encontró un problema. Inténtelo de nuevo más tarde.");
    }
    const messages = {
      401: "La sesión terminó. Inicie sesión nuevamente.",
      403: "No tiene permiso para realizar esta acción.",
      404: "No se encontró la información solicitada.",
      408: "La solicitud tardó demasiado. Inténtelo de nuevo.",
      429: "Hay muchas solicitudes en este momento. Espere un momento e inténtelo de nuevo.",
    };
    const message = response.status === 409 && body?.error
      ? body.error
      : messages[response.status] || body?.error || `No se pudo completar la solicitud (${response.status}).`;
    throw new Error(message);
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("El servidor devolvió una respuesta vacía o no válida. Actualice e inténtelo de nuevo.");
  }
  return body;
}
