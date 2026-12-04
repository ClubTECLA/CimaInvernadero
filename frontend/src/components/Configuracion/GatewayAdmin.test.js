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

    fireEvent.click(screen.getByRole("button", { name: "Reintentar conexión" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(screen.getByText("Aún no hay gateways registrados")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Registrar gateway" }));
    expect(screen.getByText("Registrar un gateway").closest("details")).toHaveAttribute("open");
  });

  test("no confunde una respuesta 200 sin JSON con una lista vacía", async () => {
    prepararApiGateway({ ok: true, status: 200, json: async () => null });
    render(<GatewayAdmin />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "El servidor devolvió una respuesta vacía o no válida. Actualice e inténtelo de nuevo.",
    );
    expect(screen.queryByRole("button", { name: /gateway/i })).not.toBeInTheDocument();
    expect(screen.queryByText("Registrar un gateway")).not.toBeInTheDocument();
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

  test("oculta los datos anteriores cuando se pierde la conexión y permite recuperarlos", async () => {
    useLocation.mockReturnValue({ ubicaciones: [] });
    let inventoryRequests = 0;
    fetchAuth.mockImplementation(async (url) => {
      if (url.endsWith("/api/gateway/v1/gateways")) {
        inventoryRequests += 1;
        if (inventoryRequests === 1 || inventoryRequests >= 3) return respuesta({ gateways: [{ gateway_id: 7, nombre: "Gateway de prueba", activo: 1 }] });
        if (inventoryRequests === 2) throw new TypeError("Failed to fetch");
        return respuesta({ gateways: [{ gateway_id: 7, nombre: "Gateway de prueba", activo: 1 }] });
      }
      if (/\/api\/gateway\/v1\/gateways\/7\/nodes$/.test(url)) return respuesta({ assignments: [] });
      if (/\/api\/gateway\/v1\/gateways\/7\/candidates$/.test(url)) return respuesta({ candidates: [] });
      throw new Error(`Solicitud inesperada: ${url}`);
    });
    fetchJson.mockResolvedValue([]);

    render(<GatewayAdmin />);
    expect(await screen.findByRole("button", { name: /Gateway de prueba/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Actualizar" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("No hay conexión con el servidor");
    expect(screen.queryByRole("button", { name: /Gateway de prueba/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Registrar un gateway")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reintentar conexión" }));
    expect(await screen.findByRole("button", { name: /Gateway de prueba/ })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("al fallar la consulta de sensores no muestra estados vacíos contradictorios", async () => {
    useLocation.mockReturnValue({ ubicaciones: [] });
    fetchAuth.mockImplementation(async (url) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways: [{ gateway_id: 7, nombre: "Gateway de prueba", activo: 1 }] });
      if (/\/api\/gateway\/v1\/gateways\/7\/nodes$/.test(url)) return respuesta({ assignments: [{ asignacion_id: 1, nodo_id: 9, nombre: "Nodo de prueba", activo: 1 }] });
      if (/\/api\/gateway\/v1\/gateways\/7\/candidates$/.test(url)) return respuesta({ candidates: [] });
      if (/\/api\/gateway\/v1\/gateways\/7\/nodes\/9\/sensors$/.test(url)) throw new TypeError("Failed to fetch");
      throw new Error(`Solicitud inesperada: ${url}`);
    });
    fetchJson.mockImplementation(async (url) => {
      if (url.endsWith("/api/dispositivos")) return [];
      if (url.endsWith("/api/dispositivos/nodos/9/componentes")) throw new TypeError("Failed to fetch");
      throw new Error(`Solicitud inesperada: ${url}`);
    });

    render(<GatewayAdmin />);
    expect(await screen.findByText("No se pudieron cargar los sensores de este nodo.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
    expect(screen.getByText("No disponible")).toBeInTheDocument();
    expect(screen.queryByText("No hay sensores mapeados actualmente.")).not.toBeInTheDocument();
    expect(screen.queryByText("Este nodo no tiene sensores activos para mapear.")).not.toBeInTheDocument();
  });

  test("si falla el detalle del gateway no lo presenta como si no tuviera vínculos", async () => {
    useLocation.mockReturnValue({ ubicaciones: [] });
    let detailRequests = 0;
    fetchAuth.mockImplementation(async (url) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways: [{ gateway_id: 7, nombre: "Gateway de prueba", activo: 1 }] });
      if (/\/api\/gateway\/v1\/gateways\/7\/nodes$/.test(url)) {
        detailRequests += 1;
        if (detailRequests <= 1) throw new TypeError("Failed to fetch");
        return respuesta({ assignments: [{ asignacion_id: 1, nodo_id: 9, activo: 1 }] });
      }
      throw new Error(`Solicitud inesperada: ${url}`);
    });
    fetchJson.mockResolvedValue([]);

    render(<GatewayAdmin />);
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo actualizar este gateway");
    expect(screen.queryByRole("group", { name: "Información del gateway" })).not.toBeInTheDocument();
    expect(screen.queryByText("Aún no hay nodos vinculados a este gateway.")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("group", { name: "Información del gateway" })).toBeInTheDocument();
    expect(await screen.findByText("Vínculo guardado")).toBeInTheDocument();
  });
});

describe("GatewayAdmin: lista paginada de equipos", () => {
  afterEach(() => jest.clearAllMocks());

  test("oculta contadores en cero y el rango cuando solo hay una página", async () => {
    useLocation.mockReturnValue({ ubicaciones: [] });
    fetchJson.mockResolvedValue([]);
    fetchAuth.mockImplementation(async (url) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways: [{ gateway_id: 1, nombre: "Gateway único", activo: 1 }] });
      if (/\/api\/gateway\/v1\/gateways\/1\/nodes$/.test(url)) return respuesta({ assignments: [] });
      if (/\/api\/gateway\/v1\/gateways\/1\/candidates$/.test(url)) return respuesta({ candidates: [] });
      throw new Error(`Solicitud inesperada: ${url}`);
    });

    render(<GatewayAdmin />);
    expect(await screen.findByRole("button", { name: /Gateway único/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nodos vinculados", exact: true })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Detectados", exact: true })).not.toBeInTheDocument();
    expect(screen.getByRole("note", { name: "Información sobre los vínculos" })).toHaveTextContent("cuando el nodo reporte su configuración");
    expect(screen.queryByText(/Mostrando/)).not.toBeInTheDocument();
  });

  test("muestra cinco gateways por página y permite avanzar al resto", async () => {
    useLocation.mockReturnValue({ ubicaciones: [] });
    fetchJson.mockResolvedValue([]);
    const gateways = Array.from({ length: 12 }, (_, index) => ({
      gateway_id: index + 1,
      nombre: `Gateway ${index + 1}`,
      activo: 1,
    }));
    fetchAuth.mockImplementation(async (url) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways });
      if (/\/api\/gateway\/v1\/gateways\/\d+\/nodes$/.test(url)) return respuesta({ assignments: [] });
      if (/\/api\/gateway\/v1\/gateways\/\d+\/candidates$/.test(url)) return respuesta({ candidates: [] });
      throw new Error(`Solicitud inesperada: ${url}`);
    });

    render(<GatewayAdmin />);
    expect(await screen.findByRole("button", { name: /Gateway 1/ })).toBeInTheDocument();
    expect(screen.getByText("Mostrando 1–5 de 12")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Gateway 6/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(await screen.findByRole("button", { name: /Gateway 6/ })).toBeInTheDocument();
    expect(screen.getByText("Mostrando 6–10 de 12")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Gateway 1$/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(await screen.findByRole("button", { name: /Gateway 11/ })).toBeInTheDocument();
    expect(screen.getByText("Mostrando 11–12 de 12")).toBeInTheDocument();
  });

  test("permite distinguir gateways de una misma ubicación y filtrarlos por montaje", async () => {
    fetchJson.mockResolvedValue([]);
    const gateways = [
      { gateway_id: 21, nombre: "Gateway norte", ubicacion_id: 3, ubicacion_nombre: "Invernadero norte", referencia_fisica: "Pared de entrada", activo: 1 },
      { gateway_id: 22, nombre: "Gateway sur", ubicacion_id: 3, ubicacion_nombre: "Invernadero norte", referencia_fisica: "Pasillo sur", activo: 1 },
      { gateway_id: 23, nombre: "Gateway almacén", ubicacion_id: 4, ubicacion_nombre: "Almacén", referencia_fisica: "Pared oeste", activo: 1 },
    ];
    fetchAuth.mockImplementation(async (url) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways });
      if (/\/api\/gateway\/v1\/gateways\/\d+\/(nodes|candidates)$/.test(url)) {
        return respuesta(url.endsWith("/nodes") ? { assignments: [] } : { candidates: [] });
      }
      throw new Error(`Solicitud inesperada: ${url}`);
    });

    useLocation.mockReturnValue({ ubicaciones: [{ id: 3, nombre: "Invernadero norte" }, { id: 4, nombre: "Almacén" }] });
    render(<GatewayAdmin />);
    expect(await screen.findByRole("button", { name: /Gateway norte/ })).toHaveTextContent("Pared de entrada");
    expect(screen.getByRole("button", { name: /Gateway sur/ })).toHaveTextContent("Pasillo sur");
    expect(screen.getByRole("button", { name: /Gateway almacén/ })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Ubicación" }), { target: { value: "3" } });
    expect(screen.queryByRole("button", { name: /Gateway almacén/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar equipo o montaje" }), { target: { value: "pasillo sur" } });

    expect(screen.queryByRole("button", { name: /Gateway norte/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Gateway sur/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("heading", { name: "Gateway sur" })).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /Gateway sur/ })).toBeInTheDocument();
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
    await screen.findByRole("button", { name: /Gateway sin uso/ });
    fireEvent.click(screen.getByRole("button", { name: "Ubicación y equipo" }));
    fireEvent.click(screen.getByText("Eliminar gateway", { selector: "summary" }));
    fireEvent.click(screen.getByRole("button", { name: "Eliminar gateway" }));
    const confirmation = await screen.findByRole("dialog");
    expect(confirmation).toHaveTextContent("Gateway sin uso");
    expect(confirmation).toHaveTextContent("no tiene vínculos, actividad ni historial guardado");
    fireEvent.click(within(confirmation).getByRole("button", { name: "Eliminar gateway" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Gateway eliminado.");
    await waitFor(() => expect(screen.getByText("Aún no hay gateways registrados")).toBeInTheDocument());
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
    await screen.findByRole("button", { name: /Gateway con historial/ });
    fireEvent.click(screen.getByRole("button", { name: "Ubicación y equipo" }));
    fireEvent.click(screen.getByText("Eliminar gateway", { selector: "summary" }));
    fireEvent.click(screen.getByRole("button", { name: "Eliminar gateway" }));
    const confirmation = await screen.findByRole("dialog");
    fireEvent.click(within(confirmation).getByRole("button", { name: "Eliminar gateway" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("tiene vínculos, actividad o historial asociado");
    expect(screen.getByRole("button", { name: /Gateway con historial/ })).toBeInTheDocument();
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
    await screen.findByRole("button", { name: /Gateway de prueba/ });
    fireEvent.click(screen.getByRole("button", { name: "Ubicación y equipo" }));

    fireEvent.click(screen.getByText("Eliminar gateway", { selector: "summary" }));
    fireEvent.click(screen.getByRole("button", { name: "Eliminar gateway" }));
    const confirmation = await screen.findByRole("dialog");
    fireEvent.click(within(confirmation).getByRole("button", { name: "Cancelar" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(fetchAuth).not.toHaveBeenCalledWith("/api/gateway/v1/gateways/4", { method: "DELETE" });
    expect(screen.getByRole("button", { name: /Gateway de prueba/ })).toBeInTheDocument();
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
    await screen.findByRole("button", { name: /Gateway principal/ });
    fireEvent.click(screen.getByRole("button", { name: "Vincular nodo" }));
    fireEvent.change(screen.getByLabelText("Nodo registrado en el inventario"), { target: { value: "12" } });

    expect(screen.queryByText("Frecuencia de consulta")).not.toBeInTheDocument();
    expect(await screen.findByText("ID de placa: 70012")).toBeInTheDocument();
    expect(screen.getByText("Dirección MAC: 24:6F:28:AA:BB:CC")).toBeInTheDocument();
    expect(screen.queryByLabelText("ID de la placa")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Dirección MAC de radio")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: "Confirmo que seleccioné y comprobé el nodo correcto." }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar vínculo" }));
    await waitFor(() => expect(fetchAuth).toHaveBeenCalledWith(
      "/api/gateway/v1/gateways/4/nodes",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ nodo_id: 12, firmware_node_id: 70012, mac_address: "24:6F:28:AA:BB:CC" }),
      }),
    ));
    expect(await screen.findByRole("status")).toHaveTextContent("Queda pendiente hasta que el nodo reporte esta configuración");
    expect(fetchAuth).not.toHaveBeenCalledWith("/api/gateway/v1/gateways/4/candidates", expect.anything());
  });

  test("muestra el estado de confirmación separado del vínculo guardado", async () => {
    useLocation.mockReturnValue({ ubicaciones: [] });
    fetchJson.mockResolvedValue([{ id: 12, nombre: "Nodo 12" }]);
    fetchAuth.mockImplementation(async (url) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways: [{ gateway_id: 4, nombre: "Gateway principal", activo: 1 }] });
      if (url.endsWith("/api/gateway/v1/gateways/4/nodes")) return respuesta({ assignments: [{ asignacion_id: 8, nodo_id: 12, nombre: "Nodo 12", activo: 1, manifest_sync_status: "UNKNOWN" }] });
      throw new Error(`Solicitud inesperada: ${url}`);
    });

    render(<GatewayAdmin />);
    expect(await screen.findByText("Esperando confirmación del nodo")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Comprobar estado" })).toBeInTheDocument();
    expect(screen.queryByText(/Detectado por el gateway|no hay nodos detectados/i)).not.toBeInTheDocument();
  });
});
