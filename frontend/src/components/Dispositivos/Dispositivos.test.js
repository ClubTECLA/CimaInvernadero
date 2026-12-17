import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import Dispositivos from "./Dispositivos";
import { useAuth } from "../../context/AuthContext";
import { useLocation } from "../../context/LocationContext";
import { fetchJson } from "../../utils/api";
import { fetchAuth } from "../../utils/fetchAuth";

jest.mock("../../context/AuthContext", () => ({ useAuth: jest.fn() }));
jest.mock("../../context/LocationContext", () => ({ useLocation: jest.fn() }));
jest.mock("../../utils/api", () => ({ API_URL: "", fetchJson: jest.fn(), getAssetUrl: () => "" }));
jest.mock("../../utils/fetchAuth", () => ({ fetchAuth: jest.fn() }));
jest.mock("./DispositivoForm", () => () => null);
jest.mock("../ui/LocationSelect", () => () => <div>Ubicación</div>);
jest.mock("../ui/FallbackImage", () => ({ alt }) => <img alt={alt} />);

describe("Dispositivos: paginación de la lista", () => {
  beforeEach(() => {
    useAuth.mockReturnValue({ isAuthenticated: false });
    useLocation.mockReturnValue({ ubicacionId: "1" });
    fetchJson.mockResolvedValue(Array.from({ length: 12 }, (_, index) => ({
      id: index + 1,
      nombre: `Nodo ${index + 1}`,
      ubicacion_id: 1,
      estado: "OPERATIVO",
      tipo_alimentacion: index === 1 ? "BATERIA" : "CORRIENTE_DIRECTA",
      bateria_porcentaje: index === 1 ? 42 : null,
      zona: "Zona A",
    })));
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  test("actualiza el estado de comunicación sin recargar la página", async () => {
    jest.useFakeTimers();
    let consultasNodos = 0;
    const nodo = (estado) => [{
      id: 1,
      nombre: "Nodo 1",
      ubicacion_id: 1,
      estado,
      tipo_alimentacion: "CORRIENTE_DIRECTA",
      bateria_porcentaje: null,
      zona: "Zona A",
    }];
    fetchJson.mockImplementation((url) => {
      if (url === "/api/dispositivos") {
        consultasNodos += 1;
        return Promise.resolve(nodo(consultasNodos === 1 ? "OPERATIVO" : "FALLANDO"));
      }
      if (url.includes("/api/lecturas/ultimas")) return Promise.resolve({ datos: [] });
      if (url === "/api/dispositivos/actuadores") return Promise.resolve([]);
      return Promise.resolve([]);
    });

    render(<Dispositivos />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(screen.getAllByText("Operativo").length).toBeGreaterThan(0);

    await act(async () => {
      jest.advanceTimersByTime(15000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(consultasNodos).toBe(2);
    expect(screen.getAllByText("Sin respuesta reciente").length).toBeGreaterThan(0);
  });

  test("con sesión muestra el estado confirmado y el solicitado mientras el nodo no confirma", async () => {
    useAuth.mockReturnValue({ isAuthenticated: true });
    fetchJson.mockImplementation((url) => {
      if (url === "/api/dispositivos") return Promise.resolve([{ id: 4, nombre: "Nodo 4", ubicacion_id: 1, estado: "EN MANTENIMIENTO",
        tipo_alimentacion: "CORRIENTE_DIRECTA", zona: "Zona A" }]);
      if (url.includes("/api/lecturas/ultimas")) return Promise.resolve({ datos: [] });
      return Promise.resolve([]);
    });
    fetchAuth.mockImplementation(async (url) => {
      if (url.endsWith("/api/gateway/v1/config-sync")) return { ok: true, status: 200, json: async () => ({ nodos: [{
        nodo_id: 4, gateway_id: 1, resumen: "PENDIENTE_GATEWAY",
        nodo: { estado: "OUT_OF_DATE", pendientes: [] },
        gateway: { estado: "OUT_OF_DATE", pendientes: [{ nodo_id: 4, sensor_id: null, campo: "estado_nodo", antes: "OPERATIVO", despues: "EN MANTENIMIENTO", texto: "Estado del nodo: Operativo → En mantenimiento" }] },
      }] }) };
      return { ok: true, status: 200, json: async () => [] };
    });

    render(<Dispositivos />);

    const list = await screen.findByRole("region", { name: "Nodos disponibles" });
    const card = await within(list).findByRole("group", { name: "Nodo 4" });
    await waitFor(() => expect(within(card).getByText("Operativo")).toBeInTheDocument());
    expect(within(card).getByText((_, el) => el?.classList?.contains("config-sync-requested"))).toHaveTextContent("Solicitado: En mantenimiento · esperando al gateway");
  });

  test("muestra cinco nodos por página y permite recorrer los restantes", async () => {
    render(<Dispositivos />);

    const list = await screen.findByRole("region", { name: "Nodos disponibles" });
    await waitFor(() => expect(within(list).getAllByRole("group")).toHaveLength(5));
    expect(within(list).getByRole("group", { name: "Nodo 1" })).toBeInTheDocument();
    expect(within(list).getByRole("group", { name: "Nodo 5" })).toBeInTheDocument();
    expect(within(list).queryByRole("group", { name: "Nodo 6" })).not.toBeInTheDocument();
    const paginacion = screen.getByRole("navigation", { name: "Paginación de nodos" });
    const paginaActual = () => paginacion.querySelector('[aria-live="polite"]').textContent.replace(/\s+/g, " ").trim();
    expect(paginaActual()).toContain("1 / 3");

    fireEvent.click(screen.getByRole("button", { name: "Página siguiente de nodos" }));
    await waitFor(() => expect(paginaActual()).toContain("2 / 3"));
    expect(within(list).getByRole("group", { name: "Nodo 6" })).toBeInTheDocument();
    expect(within(list).getByRole("group", { name: "Nodo 10" })).toBeInTheDocument();
    expect(within(list).queryByRole("group", { name: "Nodo 5" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Página siguiente de nodos" }));
    await waitFor(() => expect(paginaActual()).toContain("3 / 3"));
    expect(within(list).getAllByRole("group")).toHaveLength(2);
    expect(within(list).getByRole("group", { name: "Nodo 12" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Página siguiente de nodos" })).toBeDisabled();
  });

  test("mantiene la lista breve y deja la zona y los datos completos en el detalle", async () => {
    render(<Dispositivos />);

    const list = await screen.findByRole("region", { name: "Nodos disponibles" });
    const nodoDos = within(list).getByRole("group", { name: "Nodo 2" });
    expect(within(nodoDos).getByText("42%")).toBeInTheDocument();
    expect(within(nodoDos).queryByText(/Zona:/)).not.toBeInTheDocument();
    expect(within(nodoDos).queryByText(/Intervalo entre lecturas/)).not.toBeInTheDocument();
    expect(within(nodoDos).queryByText(/ID del nodo/)).not.toBeInTheDocument();

    fireEvent.click(within(nodoDos).getByRole("button"));
    expect(await screen.findByText("Zona A")).toBeInTheDocument();
    expect(screen.getByText(/Intervalo entre lecturas/)).toBeInTheDocument();
    expect(screen.getByText(/Última comunicación/)).toBeInTheDocument();
  });

  test("muestra el identificador solo en el detalle de administración", async () => {
    useAuth.mockReturnValue({ isAuthenticated: true });
    render(<Dispositivos />);

    const list = await screen.findByRole("region", { name: "Nodos disponibles" });
    expect(within(list).queryByText(/ID del nodo/)).not.toBeInTheDocument();
    expect(await screen.findByText("ID del nodo: 1")).toBeInTheDocument();
  });

  test("muestra solo la cantidad de mediciones y agrega el ID al origen sin nombre", async () => {
    fetchJson.mockImplementation((url) => {
      if (url === "/api/dispositivos") return Promise.resolve([{
        id: 41,
        nombre: "Nodo 41",
        ubicacion_id: 1,
        estado: "OPERATIVO",
        tipo_alimentacion: "CORRIENTE_DIRECTA",
        zona: "Zona A",
      }]);
      if (url.includes("/api/lecturas/ultimas")) return Promise.resolve({ datos: [{
        id: 9,
        tipo_dato_id: 2,
        tipo_dato: "Humedad",
        dato: 56,
        unidad: "%",
        sensor: "Dispositivo sin identificar",
        sensor_catalog_id: 4102,
        dispositivo_id: 41,
      }] });
      return Promise.resolve([]);
    });

    render(<Dispositivos />);

    const contador = await screen.findByLabelText("1 sensor con medición");
    expect(contador).toHaveTextContent("1");
    expect(contador).not.toHaveTextContent("mediciones");
    expect(await screen.findByText("Sensor #4102")).toBeInTheDocument();
  });
});
