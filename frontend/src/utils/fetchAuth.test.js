import { fetchAuth } from "./fetchAuth";
import { fireEvent, render, screen } from "@testing-library/react";
import { AuthProvider, useAuth } from "../context/AuthContext";

function SessionStatus() {
  const { isAuthenticated } = useAuth();
  return (
    <>
      <span>{isAuthenticated ? "Sesión activa" : "Sesión cerrada"}</span>
      <button type="button" onClick={() => fetchAuth("/api/protegido")}>Actualizar sesión</button>
    </>
  );
}

describe("fetchAuth", () => {
  afterEach(() => {
    localStorage.clear();
    jest.restoreAllMocks();
  });

  test("converts connection errors into a clear Spanish message", async () => {
    jest.spyOn(global, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));

    await expect(fetchAuth("/api/gateway/v1/gateways")).rejects.toThrow(
      "No fue posible conectar con el servidor. Compruebe su conexión e inténtelo de nuevo.",
    );
  });

  test("keeps request cancellation distinguishable from a connection failure", async () => {
    const cancellation = new DOMException("Aborted", "AbortError");
    jest.spyOn(global, "fetch").mockRejectedValue(cancellation);

    await expect(fetchAuth("/api/gateway/v1/gateways")).rejects.toBe(cancellation);
  });

  test("closes the visible session when the server says the token expired", async () => {
    const payload = window.btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }));
    localStorage.setItem("token", `header.${payload}.signature`);
    jest.spyOn(global, "fetch")
      .mockResolvedValueOnce({ status: 200, ok: true, json: async () => ({ valid: true }) })
      .mockResolvedValueOnce({ status: 401, ok: false });
    render(<AuthProvider><SessionStatus /></AuthProvider>);

    expect(await screen.findByText("Sesión activa")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Actualizar sesión" }));

    expect(await screen.findByText("Sesión cerrada")).toBeInTheDocument();
    expect(localStorage.getItem("token")).toBeNull();
  });
});
