export async function fetchAuth(url, options = {}) {
  const token = localStorage.getItem("token");

  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers: {
        ...options.headers,
        ...(token && { Authorization: `Bearer ${token}` }),
      },
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new Error("No fue posible conectar con el servidor. Compruebe su conexión e inténtelo de nuevo.");
  }

  if (response.status === 401 && token) {
    localStorage.removeItem("token");
    window.dispatchEvent(new Event("auth:logout"));
  }

  return response;
}
