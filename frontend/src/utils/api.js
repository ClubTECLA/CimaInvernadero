const configuredApiUrl = process.env.REACT_APP_API_URL;

export const API_URL = (
  configuredApiUrl !== undefined
    ? configuredApiUrl
    : process.env.NODE_ENV === "development"
      ? "http://localhost:4000"
      : ""
).replace(/\/$/, "");

export function getAssetUrl(assetPath) {
  if (!assetPath || /^https?:\/\//i.test(assetPath)) return assetPath;
  return `${API_URL}${assetPath.startsWith("/") ? assetPath : `/${assetPath}`}`;
}

function mensajeErrorHttp(respuesta, datos) {
  if (respuesta.status >= 500) {
    return "El servidor encontró un problema. Inténtelo de nuevo más tarde.";
  }

  const mensajesPorEstado = {
    401: "La sesión terminó. Inicie sesión nuevamente.",
    403: "No tiene permiso para realizar esta acción.",
    404: "No se encontró la información solicitada.",
    408: "La solicitud tardó demasiado. Inténtelo de nuevo.",
    409: datos?.error || "La información cambió. Actualícela e inténtelo de nuevo.",
    429: "Hay muchas solicitudes en este momento. Espere un momento e inténtelo de nuevo.",
  };

  return mensajesPorEstado[respuesta.status] || datos?.error || `No se pudo completar la solicitud (${respuesta.status}).`;
}

export async function fetchJson(url, options = {}) {
  let response;

  try {
    response = await fetch(url, options);
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new Error("No fue posible conectar con el servidor. Compruebe su conexión e inténtelo de nuevo.");
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(mensajeErrorHttp(response, data));
  }

  if (data === null) {
    throw new Error("El servidor devolvió una respuesta vacía o no válida. Inténtelo de nuevo.");
  }

  return data;
}
