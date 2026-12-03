import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import GatewayAdmin from "./GatewayAdmin";
import { useLocation } from "../../context/LocationContext";
import { fetchJson } from "../../utils/api";
import { fetchAuth } from "../../utils/fetchAuth";

jest.mock("../../context/LocationContext", () => ({ useLocation: jest.fn() }));
jest.mock("../../utils/api", () => ({ API_URL: "", fetchJson: jest.fn() }));
jest.mock("../../utils/fetchAuth", () => ({ fetchAuth: jest.fn() }));

function respuesta(datos, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => datos };
}

function prepararApiGateway(respuestaGateway) {
  useLocation.mockReturnValue({ ubicaciones: [] });
  fetchAuth.mockResolvedValue(respuestaGateway);
  fetchJson.mockResolvedValue([]);
}

describe("GatewayAdmin: errores y estados vacíos", () => {
  afterEach(() => jest.clearAllMocks());

  test("explica la falta de conexión y permite reintentar", async () => {
    useLocation.mockReturnValue({ ubicaciones: [] });
    fetchAuth
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(respuesta({ gateways: [] }));
    fetchJson.mockResolvedValue([]);

    render(<GatewayAdmin />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No fue posible conectar con el servidor. Compruebe su conexión e inténtelo de nuevo.",
    );

    fireEvent.click(screen.getByRole("button", { name: "Actualizar" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(screen.getByRole("option", { name: "No hay gateways activos" })).toBeInTheDocument();
    expect(screen.getByText("Registrar un gateway").closest("details")).toHaveAttribute("open");
  });

  test("no confunde una respuesta 200 sin JSON con una lista vacía", async () => {
    prepararApiGateway({ ok: true, status: 200, json: async () => null });
    render(<GatewayAdmin />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "El servidor devolvió una respuesta vacía o no válida. Actualice e inténtelo de nuevo.",
    );
    expect(screen.getByRole("option", { name: "No fue posible cargar los gateways" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "No hay gateways activos" })).not.toBeInTheDocument();
  });

  test("detecta listas incompletas sin mostrar un error técnico", async () => {
    prepararApiGateway(respuesta({ gateways: {} }));
    render(<GatewayAdmin />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "El servidor devolvió listas incompletas. Actualice e inténtelo de nuevo.",
    );
    expect(screen.queryByText(/Cannot read properties/)).not.toBeInTheDocument();
  });

  test("oculta detalles internos de errores del servidor", async () => {
    prepararApiGateway(respuesta({ error: "ER_ACCESS_DENIED: secret server path" }, 500));
    render(<GatewayAdmin />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "El servidor encontró un problema. Inténtelo de nuevo más tarde.",
    );
    expect(screen.queryByText(/ER_ACCESS_DENIED/)).not.toBeInTheDocument();
  });
});

describe("GatewayAdmin: eliminación segura", () => {
  afterEach(() => jest.clearAllMocks());

  test("permite solicitar la eliminación de un gateway vacío y actualiza la lista", async () => {
    useLocation.mockReturnValue({ ubicaciones: [] });
    fetchJson.mockResolvedValue([]);
    let deleted = false;
    fetchAuth.mockImplementation(async (url, options = {}) => {
      if (url.endsWith("/api/gateway/v1/gateways")) {
        return respuesta({ gateways: deleted ? [] : [{ gateway_id: 4, nombre: "Gateway sin uso", activo: 1 }] });
      }
      if (url.endsWith("/api/gateway/v1/gateways/4/nodes")) return respuesta({ assignments: [] });
      if (url.endsWith("/api/gateway/v1/gateways/4/candidates")) return respuesta({ candidates: [] });
      if (url.endsWith("/api/gateway/v1/gateways/4") && options.method === "DELETE") {
        deleted = true;
        return respuesta({ deleted: true });
      }
      throw new Error(`Solicitud inesperada: ${url}`);
    });
    render(<GatewayAdmin />);
    await screen.findByRole("option", { name: "Gateway sin uso" });
    fireEvent.click(screen.getByText("Eliminar gateway", { selector: "summary" }));
    fireEvent.click(screen.getByRole("button", { name: "Eliminar gateway" }));
    const confirmation = await screen.findByRole("dialog");
    expect(confirmation).toHaveTextContent("Gateway sin uso");
    expect(confirmation).toHaveTextContent("no tiene vínculos, actividad ni historial guardado");
    fireEvent.click(within(confirmation).getByRole("button", { name: "Eliminar gateway" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Gateway eliminado.");
    await waitFor(() => expect(screen.getByRole("option", { name: "No hay gateways activos" })).toBeInTheDocument());
    expect(fetchAuth).toHaveBeenCalledWith("/api/gateway/v1/gateways/4", { method: "DELETE" });
  });

  test("conserva el gateway y explica cuando el servidor bloquea el borrado por historial", async () => {
    useLocation.mockReturnValue({ ubicaciones: [] });
    fetchJson.mockResolvedValue([]);
    fetchAuth.mockImplementation(async (url, options = {}) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways: [{ gateway_id: 4, nombre: "Gateway con historial", activo: 1 }] });
      if (url.endsWith("/api/gateway/v1/gateways/4/nodes")) return respuesta({ assignments: [] });
      if (url.endsWith("/api/gateway/v1/gateways/4/candidates")) return respuesta({ candidates: [] });
      if (url.endsWith("/api/gateway/v1/gateways/4") && options.method === "DELETE") return respuesta({ error: "No se puede eliminar este gateway porque tiene vínculos, actividad o historial asociado. El historial se conserva." }, 409);
      throw new Error(`Solicitud inesperada: ${url}`);
    });
    render(<GatewayAdmin />);
    await screen.findByRole("option", { name: "Gateway con historial" });
    fireEvent.click(screen.getByText("Eliminar gateway", { selector: "summary" }));
    fireEvent.click(screen.getByRole("button", { name: "Eliminar gateway" }));
    const confirmation = await screen.findByRole("dialog");
    fireEvent.click(within(confirmation).getByRole("button", { name: "Eliminar gateway" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("tiene vínculos, actividad o historial asociado");
    expect(screen.getByRole("option", { name: "Gateway con historial" })).toBeInTheDocument();
  });

  test("permite cancelar desde el diálogo integrado sin solicitar el borrado", async () => {
    useLocation.mockReturnValue({ ubicaciones: [] });
    fetchJson.mockResolvedValue([]);
    fetchAuth.mockImplementation(async (url) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways: [{ gateway_id: 4, nombre: "Gateway de prueba", activo: 1 }] });
      if (url.endsWith("/api/gateway/v1/gateways/4/nodes")) return respuesta({ assignments: [] });
      if (url.endsWith("/api/gateway/v1/gateways/4/candidates")) return respuesta({ candidates: [] });
      throw new Error(`Solicitud inesperada: ${url}`);
    });
    render(<GatewayAdmin />);
    await screen.findByRole("option", { name: "Gateway de prueba" });

    fireEvent.click(screen.getByText("Eliminar gateway", { selector: "summary" }));
    fireEvent.click(screen.getByRole("button", { name: "Eliminar gateway" }));
    const confirmation = await screen.findByRole("dialog");
    fireEvent.click(within(confirmation).getByRole("button", { name: "Cancelar" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(fetchAuth).not.toHaveBeenCalledWith("/api/gateway/v1/gateways/4", { method: "DELETE" });
    expect(screen.getByRole("option", { name: "Gateway de prueba" })).toBeInTheDocument();
  });
});

describe("GatewayAdmin: identidad registrada en el nodo", () => {
  afterEach(() => jest.clearAllMocks());

  test("usa el ID de placa y la MAC de la ficha del nodo al vincular manualmente", async () => {
    useLocation.mockReturnValue({ ubicaciones: [{ id: 3, nombre: "Invernadero" }] });
    fetchJson.mockResolvedValue([{ id: 12, nombre: "Nodo 12", ubicacion_id: 3, zona: "Zona 2" }]);
    fetchAuth.mockImplementation(async (url, options = {}) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways: [{ gateway_id: 4, nombre: "Gateway principal", activo: 1 }] });
      if (url.endsWith("/api/gateway/v1/gateways/4/nodes") && options.method === "PUT") return respuesta({ asignacion_id: 8 }, 201);
      if (url.endsWith("/api/gateway/v1/gateways/4/nodes")) return respuesta({ assignments: [] });
      if (url.endsWith("/api/gateway/v1/gateways/4/candidates")) return respuesta({ candidates: [] });
      if (url.endsWith("/api/dispositivos/nodos/12/configuracion")) return respuesta({ id: 12, firmware_node_id: 70012, mac_address: "24:6F:28:AA:BB:CC" });
      throw new Error(`Solicitud inesperada: ${url}`);
    });

    render(<GatewayAdmin />);
    await screen.findByRole("option", { name: "Gateway principal" });
    fireEvent.click(screen.getByText("Vincular con los datos de la placa").closest("summary"));
    fireEvent.change(screen.getByLabelText("Nodo registrado en el inventario"), { target: { value: "12" } });

    expect(screen.queryByText("Frecuencia de consulta")).not.toBeInTheDocument();
    expect(await screen.findByText("ID de placa: 70012")).toBeInTheDocument();
    expect(screen.getByText("MAC de radio: 24:6F:28:AA:BB:CC")).toBeInTheDocument();
    expect(screen.queryByLabelText("ID de la placa")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Dirección MAC de radio")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: "Confirmo que comprobé los datos de la placa." }));
    fireEvent.click(screen.getByRole("button", { name: "Vincular nodo" }));
    await waitFor(() => expect(fetchAuth).toHaveBeenCalledWith(
      "/api/gateway/v1/gateways/4/nodes",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ nodo_id: 12, firmware_node_id: 70012, mac_address: "24:6F:28:AA:BB:CC" }),
      }),
    ));
  });

  test("impide vincular un candidato si no coincide con la identidad de la ficha", async () => {
    useLocation.mockReturnValue({ ubicaciones: [{ id: 3, nombre: "Invernadero" }] });
    fetchJson.mockResolvedValue([{ id: 12, nombre: "Nodo 12", ubicacion_id: 3, zona: "Zona 2" }]);
    fetchAuth.mockImplementation(async (url) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways: [{ gateway_id: 4, nombre: "Gateway principal", activo: 1 }] });
      if (url.endsWith("/api/gateway/v1/gateways/4/nodes")) return respuesta({ assignments: [] });
      if (url.endsWith("/api/gateway/v1/gateways/4/candidates")) return respuesta({ candidates: [{ firmware_node_id: 70099, mac_address: "24:6F:28:AA:BB:99" }] });
      if (url.endsWith("/api/dispositivos/nodos/12/configuracion")) return respuesta({ id: 12, firmware_node_id: 70012, mac_address: "24:6F:28:AA:BB:CC" });
      throw new Error(`Solicitud inesperada: ${url}`);
    });

    render(<GatewayAdmin />);
    await screen.findByRole("option", { name: "Gateway principal" });
    fireEvent.click(screen.getByText("Nodos detectados").closest("summary"));
    fireEvent.click(await screen.findByRole("button", { name: "Seleccionar para vincular" }));
    fireEvent.change(screen.getByLabelText("Seleccione el nodo de la base de datos"), { target: { value: "12" } });

    expect(await screen.findByText(/no coinciden con lo que detectó este gateway/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirmar asignación" })).toBeDisabled();
    expect(fetchAuth).not.toHaveBeenCalledWith(expect.stringContaining("/gateways/4/nodes"), expect.objectContaining({ method: "PUT" }));
  });
});
