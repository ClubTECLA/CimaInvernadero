import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import GatewayAdmin, { validarMac } from "./GatewayAdmin";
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

  test("sin datos de confirmación muestra solo lo que reporta el gateway", async () => {
    useLocation.mockReturnValue({ ubicaciones: [] });
    fetchAuth.mockImplementation(async (url) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways: [{ gateway_id: 7, nombre: "Gateway de prueba", activo: 1 }] });
      if (/\/api\/gateway\/v1\/gateways\/7\/nodes$/.test(url)) return respuesta({ assignments: [{
        asignacion_id: 1, nodo_id: 9, firmware_node_id: 4, nombre: "Nodo 4", activo: 1,
        gateway_sync_status: "CURRENT", manifest_sync_status: "UNKNOWN",
      }] });
      if (/\/api\/gateway\/v1\/gateways\/7\/candidates$/.test(url)) return respuesta({ candidates: [] });
      if (/\/api\/gateway\/v1\/gateways\/7\/nodes\/9\/sensors$/.test(url)) return respuesta({ sensors: [] });
      throw new Error(`Solicitud inesperada: ${url}`);
    });
    fetchJson.mockResolvedValue([]);

    render(<GatewayAdmin />);

    expect(await screen.findByText("Gateway recibió la configuración vigente")).toBeInTheDocument();
    expect(screen.queryByText("El nodo aún no reporta sus revisiones")).not.toBeInTheDocument();
  });

  test("muestra qué configuración falta confirmar y vuelve a consultar mientras está pendiente", async () => {
    jest.useFakeTimers();
    useLocation.mockReturnValue({ ubicaciones: [] });
    const cambio = { nodo_id: 9, sensor_id: 8, campo: "estado_sensor", texto: "Sensor sen0193-4: Operativo → En mantenimiento" };
    let consultasNodos = 0;
    fetchAuth.mockImplementation(async (url) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways: [{ gateway_id: 7, nombre: "Gateway de prueba", activo: 1 }] });
      if (/\/api\/gateway\/v1\/gateways\/7\/nodes$/.test(url)) {
        consultasNodos += 1;
        return respuesta({ assignments: [{
          asignacion_id: 1, nodo_id: 9, firmware_node_id: 4, nombre: "Nodo 4", activo: 1,
          gateway_sync_status: "CURRENT", manifest_sync_status: "OUT_OF_DATE",
          config_sync: { resumen: "PENDIENTE_GATEWAY", gateway: { estado: "OUT_OF_DATE", pendientes: [cambio] },
            nodo: { estado: "OUT_OF_DATE", pendientes: [cambio] } },
        }] });
      }
      if (/\/api\/gateway\/v1\/gateways\/7\/candidates$/.test(url)) return respuesta({ candidates: [] });
      if (/\/api\/gateway\/v1\/gateways\/7\/nodes\/9\/sensors$/.test(url)) return respuesta({ sensors: [] });
      throw new Error(`Solicitud inesperada: ${url}`);
    });
    fetchJson.mockResolvedValue([]);

    try {
      render(<GatewayAdmin />);
      expect(await screen.findByText("Sensor sen0193-4: Operativo → En mantenimiento")).toBeInTheDocument();
      expect(screen.getByText("Pendiente: esperando al gateway")).toBeInTheDocument();
      expect(screen.queryByText("El nodo reporta revisiones anteriores")).not.toBeInTheDocument();
      const antes = consultasNodos;
      jest.advanceTimersByTime(15000);
      await waitFor(() => expect(consultasNodos).toBeGreaterThan(antes));
    } finally {
      jest.useRealTimers();
    }
  });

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
    expect(screen.getByText("No hay gateways activos disponibles.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Registrar gateway" }));
    expect(await screen.findByRole("dialog", { name: "Registrar gateway" })).toBeInTheDocument();
    expect(screen.getByLabelText("Nombre descriptivo")).toBeInTheDocument();
    expect(screen.getByLabelText(/Dirección MAC del gateway/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Ubicación física/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Referencia de montaje/)).toBeInTheDocument();
  });

  test("muestra la MAC propia del gateway en el detalle y la permite guardar", async () => {
    useLocation.mockReturnValue({ ubicaciones: [] });
    fetchAuth.mockImplementation(async (url, options = {}) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways: [{
        gateway_id: 7, nombre: "Gateway C5", mac_address: "24:6F:28:AB:CD:EF", activo: 1,
      }] });
      if (/\/api\/gateway\/v1\/gateways\/7\/(nodes|candidates)$/.test(url)) {
        return respuesta(url.endsWith("/nodes") ? { assignments: [] } : { candidates: [] });
      }
      throw new Error(`Solicitud inesperada: ${url} ${options.method || "GET"}`);
    });
    fetchJson.mockResolvedValue([]);

    render(<GatewayAdmin />);
    expect(await screen.findByText("24:6F:28:AB:CD:EF")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ubicación y equipo" }));
    const macField = screen.getByLabelText(/Dirección MAC del gateway/);
    expect(macField).toHaveValue("24:6F:28:AB:CD:EF");
    fireEvent.change(macField, { target: { value: "02:AA:BB:CC:DD:12" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar datos" }));
    await waitFor(() => expect(fetchAuth).toHaveBeenCalledWith(
      "/api/gateway/v1/gateways/7",
      expect.objectContaining({ method: "PATCH", body: expect.stringContaining('"mac_address":"02:AA:BB:CC:DD:12"') }),
    ));
  });

  test("no confunde una respuesta 200 sin JSON con una lista vacía", async () => {
    prepararApiGateway({ ok: true, status: 200, json: async () => null });
    render(<GatewayAdmin />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "El servidor devolvió una respuesta vacía o no válida. Actualice e inténtelo de nuevo.",
    );
    expect(screen.queryByRole("button", { name: /gateway/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Registrar gateway" })).not.toBeInTheDocument();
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
    expect(screen.queryByRole("button", { name: "Registrar gateway" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reintentar conexión" }));
    expect(await screen.findByRole("button", { name: /Gateway de prueba/ })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("separa vínculos activos del historial y no gestiona sensores", async () => {
    useLocation.mockReturnValue({ ubicaciones: [] });
    fetchAuth.mockImplementation(async (url) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways: [{ gateway_id: 7, nombre: "Gateway de prueba", activo: 1 }] });
      if (/\/api\/gateway\/v1\/gateways\/7\/nodes$/.test(url)) return respuesta({ assignments: [
        { asignacion_id: 2, nodo_id: 9, nombre: "Nodo 4", activo: 1, firmware_node_id: 5, mac_address: "38:3E:51:70:78:2C" },
        { asignacion_id: 1, nodo_id: 9, nombre: "Nodo 4", activo: 0, firmware_node_id: 4, mac_address: "E0:8C:FE:5D:04:EC", vigente_hasta: "2026-12-10 10:00:00" },
      ] });
      if (/\/api\/gateway\/v1\/gateways\/7\/candidates$/.test(url)) return respuesta({ candidates: [] });
      throw new Error(`Solicitud inesperada: ${url}`);
    });
    fetchJson.mockResolvedValue([]);

    render(<GatewayAdmin />);
    expect(await screen.findByRole("button", { name: /Nodos vinculados 1/ })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Desvincular" })).toHaveLength(1);
    expect(screen.getByText("Historial de vínculos")).toBeInTheDocument();
    expect(screen.queryByText("Sensores del nodo")).not.toBeInTheDocument();
    expect(fetchAuth).not.toHaveBeenCalledWith(expect.stringContaining("/sensors"), expect.anything());
  });

  test("si falla el detalle del gateway no lo presenta como si no tuviera vínculos", async () => {
    useLocation.mockReturnValue({ ubicaciones: [] });
    let detailRequests = 0;
    fetchAuth.mockImplementation(async (url) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways: [{ gateway_id: 7, nombre: "Gateway de prueba", activo: 1 }] });
      if (/\/api\/gateway\/v1\/gateways\/7\/(nodes|candidates)$/.test(url)) {
        detailRequests += 1;
        if (detailRequests <= 2) throw new TypeError("Failed to fetch");
        if (url.endsWith("/nodes")) return respuesta({ assignments: [{ asignacion_id: 1, nodo_id: 9, activo: 1 }] });
        return respuesta({ candidates: [] });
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
    expect(await screen.findByRole("button", { name: "Desvincular" })).toBeInTheDocument();
    fireEvent.click(screen.getByText("Datos de identificación"));
    expect(screen.getByText("Registro web")).toBeInTheDocument();
    expect(screen.getByText("#9")).toBeInTheDocument();
    expect(screen.getByText("ID de placa")).toBeInTheDocument();
    expect(screen.getByText("MAC de radio")).toBeInTheDocument();
  });
});

describe("GatewayAdmin: lista paginada de equipos", () => {
  afterEach(() => jest.clearAllMocks());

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
});

describe("GatewayAdmin: intervalo informado por la red", () => {
  test("muestra el intervalo reportado sin ofrecer cambiarlo desde Monitorin", async () => {
    useLocation.mockReturnValue({ ubicaciones: [] });
    fetchJson.mockResolvedValue([]);
    fetchAuth.mockImplementation(async (url) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways: [{ gateway_id: 7, nombre: "Gateway de prueba", activo: 1 }] });
      if (url.endsWith("/api/gateway/v1/gateways/7/nodes")) return respuesta({ assignments: [{
        asignacion_id: 1, gateway_id: 7, nodo_id: 9, nombre: "Nodo 9", activo: 1, estado: "OPERATIVO",
        intervalo_lectura_segundos: 600, management_poll_interval_seconds: 120, manifest_sync_status: "UNKNOWN",
      }] });
      if (url.endsWith("/api/gateway/v1/gateways/7/candidates")) return respuesta({ candidates: [] });
      throw new Error(`Solicitud inesperada: ${url}`);
    });

    render(<GatewayAdmin />);
    expect(await screen.findByText("Nodo 9")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Datos de identificación"));
    const technicalDetails = screen.getByText("Datos de identificación").closest("details");
    expect(within(technicalDetails).getByText("600 s")).toBeInTheDocument();
    expect(within(technicalDetails).getByText("120 s")).toBeInTheDocument();
    expect(screen.queryByText(/Solicitar intervalo de lectura/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Enviar ajuste/i })).not.toBeInTheDocument();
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

    expect(await screen.findByText("Gateway eliminado.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("No hay gateways activos disponibles.")).toBeInTheDocument());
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
    fireEvent.click(screen.getByRole("button", { name: /Detectados/ }));
    fireEvent.click(screen.getByText("Vincular con los datos de la placa").closest("summary"));
    fireEvent.change(screen.getByLabelText("Nodo"), { target: { value: "12" } });

    expect(await screen.findByLabelText("MAC de radio")).toHaveValue("24:6F:28:AA:BB:CC");
    expect(screen.queryByLabelText("ID de placa")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Vincular nodo" }));
    await waitFor(() => expect(fetchAuth).toHaveBeenCalledWith(
      "/api/gateway/v1/gateways/4/nodes",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ nodo_id: 12, mac_address: "24:6F:28:AA:BB:CC" }),
      }),
    ));
  });

  test("una placa distinta a la ficha solo se vincula si se elige reemplazarla", async () => {
    useLocation.mockReturnValue({ ubicaciones: [{ id: 3, nombre: "Invernadero" }] });
    fetchJson.mockResolvedValue([{ id: 12, nombre: "Nodo 12", ubicacion_id: 3, zona: "Zona 2" }]);
    fetchAuth.mockImplementation(async (url, options = {}) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways: [{ gateway_id: 4, nombre: "Gateway principal", activo: 1 }] });
      if (url.endsWith("/api/gateway/v1/gateways/4/nodes") && options.method === "PUT") return respuesta({ asignacion_id: 9, placa_reemplazada: true, firmware_node_id: 70099, mac_address: "24:6F:28:AA:BB:99" }, 201);
      if (url.endsWith("/api/gateway/v1/gateways/4/nodes")) return respuesta({ assignments: [] });
      if (url.endsWith("/api/gateway/v1/gateways/4/candidates")) return respuesta({ candidates: [{ firmware_node_id: 70099, mac_address: "24:6F:28:AA:BB:99", estado_identidad: "NUEVA",
        nodo_misma_mac: null }] });
      if (url.endsWith("/api/dispositivos/nodos/12/configuracion")) return respuesta({ id: 12, firmware_node_id: 70012, mac_address: "24:6F:28:AA:BB:CC" });
      throw new Error(`Solicitud inesperada: ${url}`);
    });

    render(<GatewayAdmin />);
    await screen.findByRole("button", { name: /Gateway principal/ });
    fireEvent.click(screen.getByRole("button", { name: /Detectados/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Aceptar y vincular" }));
    fireEvent.change(screen.getByLabelText("Nodo al que pertenece"), { target: { value: "12" } });

    expect(await screen.findByText("La ficha tiene otra placa")).toBeInTheDocument();
    const submit = screen.getByRole("button", { name: "Reemplazar placa y vincular" });
    expect(submit).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /Usar la placa detectada para este nodo/ }));
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await waitFor(() => expect(fetchAuth).toHaveBeenCalledWith(
      "/api/gateway/v1/gateways/4/nodes",
      expect.objectContaining({ method: "PUT",
        body: JSON.stringify({ nodo_id: 12, mac_address: "24:6F:28:AA:BB:99", reemplazar_placa: true }) }),
    ));
  });

  test("rechaza una placa detectada y la puede restaurar", async () => {
    useLocation.mockReturnValue({ ubicaciones: [] });
    fetchJson.mockResolvedValue([]);
    let rechazada = false;
    fetchAuth.mockImplementation(async (url, options = {}) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways: [{ gateway_id: 4, nombre: "Gateway principal", activo: 1 }] });
      if (url.endsWith("/api/gateway/v1/gateways/4/nodes")) return respuesta({ assignments: [] });
      if (url.endsWith("/candidates/reject")) { rechazada = true; return respuesta({ rechazado: true }); }
      if (url.endsWith("/candidates/restore")) { rechazada = false; return respuesta({ rechazado: false }); }
      if (url.endsWith("/api/gateway/v1/gateways/4/candidates")) {
        const placa = { firmware_node_id: 4, mac_address: "E0:8C:FE:5D:04:EC", estado_identidad: "NUEVA", nodo_misma_mac: null };
        return respuesta(rechazada
          ? { candidates: [], rejected: [{ ...placa, rechazado_en: "2026-12-17T22:10:00Z" }] }
          : { candidates: [placa], rejected: [] });
      }
      throw new Error(`Solicitud inesperada: ${url}`);
    });

    render(<GatewayAdmin />);
    await screen.findByRole("button", { name: /Gateway principal/ });
    fireEvent.click(screen.getByRole("button", { name: /Detectados/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Rechazar" }));
    await waitFor(() => expect(fetchAuth).toHaveBeenCalledWith(
      "/api/gateway/v1/gateways/4/candidates/reject",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ mac_address: "E0:8C:FE:5D:04:EC" }) }),
    ));
    expect(await screen.findByText("Placas rechazadas (1)")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aceptar y vincular" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Restaurar" }));
    expect(await screen.findByRole("button", { name: "Aceptar y vincular" })).toBeInTheDocument();
  });

  test("reemplaza la placa de un nodo vinculado y ofrece moverlo si está en otro gateway", async () => {
    useLocation.mockReturnValue({ ubicaciones: [] });
    fetchJson.mockResolvedValue([]);
    const enviados = [];
    fetchAuth.mockImplementation(async (url, options = {}) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways: [{ gateway_id: 4, nombre: "Gateway principal", activo: 1 }] });
      if (url.endsWith("/api/gateway/v1/gateways/4/nodes") && options.method === "PUT") {
        const body = JSON.parse(options.body);
        enviados.push(body);
        if (!body.mover_gateway) return respuesta({ codigo: "VINCULADO_A_OTRO_GATEWAY", error: "El nodo ya está vinculado al gateway \"Gate norte\".", gateway_nombre: "Gate norte" }, 409);
        return respuesta({ asignacion_id: 10, movido_desde_gateway_id: 2 }, 201);
      }
      if (url.endsWith("/api/gateway/v1/gateways/4/nodes")) return respuesta({ assignments: [
        { asignacion_id: 3, nodo_id: 6, nombre: "Nodo 4", activo: 1, firmware_node_id: 4, mac_address: "E0:8C:FE:5D:04:EC" },
      ] });
      if (url.endsWith("/api/gateway/v1/gateways/4/candidates")) return respuesta({ candidates: [] });
      throw new Error(`Solicitud inesperada: ${url}`);
    });

    render(<GatewayAdmin />);
    fireEvent.click(await screen.findByRole("button", { name: "Reemplazar placa" }));
    fireEvent.change(screen.getByLabelText("MAC de radio nueva"), { target: { value: "38:3e:51:70:78:2c" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Reemplazar placa" }).at(-1));
    expect(screen.queryByLabelText("ID de placa nueva")).not.toBeInTheDocument();
    await waitFor(() => expect(enviados[0]).toEqual({ nodo_id: 6, mac_address: "38:3E:51:70:78:2C", reemplazar_placa: true }));

    fireEvent.click(await screen.findByRole("button", { name: "Mover a este gateway" }));
    await waitFor(() => expect(enviados[1]).toEqual({ nodo_id: 6, mac_address: "38:3E:51:70:78:2C", reemplazar_placa: true, mover_gateway: true }));
  });

  test("una MAC mal escrita se explica junto al formulario y no se envía", async () => {
    useLocation.mockReturnValue({ ubicaciones: [] });
    fetchJson.mockResolvedValue([]);
    const enviados = [];
    fetchAuth.mockImplementation(async (url, options = {}) => {
      if (url.endsWith("/api/gateway/v1/gateways")) return respuesta({ gateways: [{ gateway_id: 4, nombre: "Gateway principal", activo: 1 }] });
      if (url.endsWith("/api/gateway/v1/gateways/4/nodes") && options.method === "PUT") {
        enviados.push(JSON.parse(options.body));
        return respuesta({ asignacion_id: 11, placa_reemplazada: true, mac_address: "38:3E:51:70:78:2C" }, 201);
      }
      if (url.endsWith("/api/gateway/v1/gateways/4/nodes")) return respuesta({ assignments: [
        { asignacion_id: 3, nodo_id: 6, nombre: "Nodo 2", activo: 1, firmware_node_id: 2, mac_address: "E0:8C:FE:5D:04:EC" },
      ] });
      if (url.endsWith("/api/gateway/v1/gateways/4/candidates")) return respuesta({ candidates: [] });
      throw new Error(`Solicitud inesperada: ${url}`);
    });

    render(<GatewayAdmin />);
    fireEvent.click(await screen.findByRole("button", { name: "Reemplazar placa" }));
    const campo = screen.getByLabelText("MAC de radio nueva");
    fireEvent.change(campo, { target: { value: "12312312312312" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Reemplazar placa" }).at(-1));
    const error = await screen.findByRole("alert");
    expect(error).toHaveTextContent("“12312312312312” no es una MAC válida");
    expect(error.closest("form")).toHaveClass("gateway-replace-form");
    expect(campo).toHaveAttribute("aria-invalid", "true");
    expect(enviados).toHaveLength(0);

    fireEvent.change(campo, { target: { value: "E0:8C:FE:5D:04:EC" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Reemplazar placa" }).at(-1));
    expect(await screen.findByRole("alert")).toHaveTextContent("Esa es la MAC de la placa actual");
    expect(enviados).toHaveLength(0);

    fireEvent.change(campo, { target: { value: "383e5170782c" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Reemplazar placa" }).at(-1));
    await waitFor(() => expect(enviados[0]).toEqual({ nodo_id: 6, mac_address: "38:3E:51:70:78:2C", reemplazar_placa: true }));
    expect(await screen.findByText(/Nodo 2 vinculado: la ficha ahora usa la MAC 38:3E:51:70:78:2C/)).toHaveAttribute("role", "status");
  });

  test("validarMac acepta varios formatos y explica cada error", () => {
    expect(validarMac("38-3e-51-70-78-2c")).toEqual({ mac: "38:3E:51:70:78:2C" });
    expect(validarMac("", { opcional: true })).toEqual({ mac: null });
    expect(validarMac("").error).toBe("Escriba la MAC de radio de la placa.");
    expect(validarMac("01:00:5E:00:00:01").error).toMatch(/es de grupo/);
    expect(validarMac("00:00:00:00:00:00").error).toMatch(/no corresponde a ningún equipo/);
    expect(validarMac("38:3E:51:70:78").error).toMatch(/no es una MAC válida/);
  });
});
