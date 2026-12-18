import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import AlertSubscriptions from "./AlertSubscriptions";
import { fetchAuth } from "../../utils/fetchAuth";

const mockUseLocation = jest.fn();
jest.mock("../../context/LocationContext", () => ({
  useLocation: () => mockUseLocation(),
}));
jest.mock("../../utils/api", () => ({ API_URL: "" }));
jest.mock("../../utils/fetchAuth", () => ({ fetchAuth: jest.fn() }));

const initialConfig = {
  ubicacion: { id: 1, nombre: "Sitio norte" },
  nodos: [
    { id: 7, nombre: "Nodo 7", zona: "Centro", estado: "OPERATIVO", estado_administrativo: "OPERATIVO", estado_comunicacion: "RECIBIENDO", tipo_alimentacion: "BATERIA" },
    { id: 8, nombre: "Nodo 8", zona: "Sur", estado: "EN MANTENIMIENTO", estado_administrativo: "EN MANTENIMIENTO", estado_comunicacion: "ATRASADO", tipo_alimentacion: "CORRIENTE_DIRECTA" },
  ],
  correos: ["admin@example.com"],
  eventos: [
    { event_type: "SIN_COMUNICACION", enabled: true, node_ids: [7], battery_threshold: 20 },
    { event_type: "BATERIA_BAJA", enabled: true, node_ids: [7], battery_threshold: 20 },
  ],
  alertas_activas: [],
  correo_configurado: false,
};

function ok(data) {
  return { ok: true, json: async () => data };
}

describe("configuración de alertas por ubicación", () => {
  beforeEach(() => {
    fetchAuth.mockReset();
    mockUseLocation.mockReturnValue({
      ubicaciones: [{ id: 1, nombre: "Sitio norte" }, { id: 2, nombre: "Sitio sur" }],
      ubicacionId: 1,
    });
    fetchAuth.mockResolvedValue(ok(initialConfig));
  });

  test("mantiene fija la ubicación cuando solo hay una opción", async () => {
    mockUseLocation.mockReturnValue({ ubicaciones: [{ id: 1, nombre: "Sitio norte" }], ubicacionId: 1 });
    render(<AlertSubscriptions />);

    expect(await screen.findByText("Sitio norte", { selector: ".alert-subscriptions__location-fixed" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Seleccionar ubicación")).not.toBeInTheDocument();
  });

  test("carga nodos y destinatarios y excluye nodos de corriente directa de la alerta de batería", async () => {
    render(<AlertSubscriptions />);
    const communicationSection = await screen.findByRole("group", { name: "Nodo sin comunicación" });
    const batterySection = screen.getByRole("group", { name: "Nodo con batería baja" });
    expect(within(communicationSection).getByLabelText(/Nodo 7/)).toBeChecked();
    expect(within(communicationSection).queryByText("Centro")).not.toBeInTheDocument();
    expect(within(communicationSection).queryByText("Sur")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Correo destinatario 1")).toHaveValue("admin@example.com");
    expect(within(batterySection).getByLabelText(/Nodo 7/)).toBeChecked();
    const directNode = within(batterySection).getByLabelText(/Nodo 8/);
    expect(directNode).toBeDisabled();
    expect(within(batterySection).getByText("Sin respuesta reciente")).toBeInTheDocument();
  });

  test("muestra por destinatario los eventos y nodos compartidos y permite deshabilitar sus correos", async () => {
    fetchAuth.mockResolvedValue(ok({
      ...initialConfig,
      destinatarios: [{ email: "admin@example.com", enabled: true }, { email: "pausa@example.com", enabled: false }],
    }));
    render(<AlertSubscriptions />);

    expect(await screen.findByText("Destinatarios de Sitio norte")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Recibe estos avisos" })).toBeInTheDocument();
    expect(screen.getAllByText("Nodo sin comunicación")).toHaveLength(3);
    expect(screen.getAllByText("Nodo con batería baja")).toHaveLength(3);
    expect(screen.getByLabelText("Habilitar alertas para el correo 2")).not.toBeChecked();

    fireEvent.click(screen.getByLabelText("Habilitar alertas para el correo 1"));
    fireEvent.click(screen.getByRole("button", { name: "Guardar suscripciones" }));
    await waitFor(() => expect(fetchAuth).toHaveBeenCalledWith("/api/alertas/configuracion/1", expect.objectContaining({ method: "PUT" })));
    const payload = JSON.parse(fetchAuth.mock.calls.find(([, options]) => options?.method === "PUT")[1].body);
    expect(payload.destinatarios).toEqual([
      { email: "admin@example.com", enabled: false },
      { email: "pausa@example.com", enabled: false },
    ]);
  });

  test("pagina las listas de nodos de cada evento de forma independiente", async () => {
    const manyNodes = Array.from({ length: 5 }, (_, index) => ({
      id: index + 1,
      nombre: `Nodo ${index + 1}`,
      zona: `Zona ${index + 1}`,
      estado: "OPERATIVO",
      estado_administrativo: "OPERATIVO",
      estado_comunicacion: "RECIBIENDO",
      tipo_alimentacion: "BATERIA",
    }));
    fetchAuth.mockResolvedValue(ok({ ...initialConfig, nodos: manyNodes }));
    render(<AlertSubscriptions />);

    const communication = await screen.findByRole("group", { name: "Nodo sin comunicación" });
    const battery = screen.getByRole("group", { name: "Nodo con batería baja" });
    expect(await within(communication).findByText("Nodo 1")).toBeInTheDocument();
    expect(within(communication).getByText("1–3 de 5")).toBeInTheDocument();
    expect(within(communication).queryByText("Nodo 4")).not.toBeInTheDocument();

    fireEvent.click(within(communication).getByRole("button", { name: "Página siguiente" }));

    expect(within(communication).getByText("4–5 de 5")).toBeInTheDocument();
    expect(within(communication).getByText("Nodo 4")).toBeInTheDocument();
    expect(within(battery).getByText("1–3 de 5")).toBeInTheDocument();
    expect(within(battery).queryByText("Nodo 4")).not.toBeInTheDocument();
  });

  test("selecciona o quita todos los nodos compatibles aunque estén en otras páginas", async () => {
    const manyNodes = Array.from({ length: 5 }, (_, index) => ({
      id: index + 1,
      nombre: `Nodo ${index + 1}`,
      zona: `Zona ${index + 1}`,
      estado: "OPERATIVO",
      estado_administrativo: "OPERATIVO",
      estado_comunicacion: "RECIBIENDO",
      tipo_alimentacion: index === 4 ? "CORRIENTE_DIRECTA" : "BATERIA",
    }));
    fetchAuth.mockResolvedValue(ok({ ...initialConfig, nodos: manyNodes }));
    render(<AlertSubscriptions />);

    const communication = await screen.findByRole("group", { name: "Nodo sin comunicación" });
    fireEvent.click(within(communication).getByRole("button", { name: "Seleccionar todos" }));
    expect(within(communication).getByRole("checkbox", { name: /Nodo 1/ })).toBeChecked();
    fireEvent.click(within(communication).getByRole("button", { name: "Página siguiente" }));
    expect(within(communication).getByRole("checkbox", { name: /Nodo 4/ })).toBeChecked();
    expect(within(communication).getByRole("button", { name: "Quitar todos" })).toBeInTheDocument();

    fireEvent.click(within(communication).getByRole("button", { name: "Quitar todos" }));
    expect(within(communication).getByRole("checkbox", { name: /Nodo 4/ })).not.toBeChecked();
    fireEvent.click(within(communication).getByRole("button", { name: "Página anterior" }));
    expect(within(communication).getByRole("checkbox", { name: /Nodo 1/ })).not.toBeChecked();

    const battery = screen.getByRole("group", { name: "Nodo con batería baja" });
    fireEvent.click(within(battery).getByRole("button", { name: "Seleccionar todos" }));
    fireEvent.click(within(battery).getByRole("button", { name: "Página siguiente" }));
    expect(within(battery).getByRole("checkbox", { name: /Nodo 4/ })).toBeChecked();
    expect(within(battery).getByRole("checkbox", { name: /Nodo 5/ })).toBeDisabled();
    expect(within(battery).getByText("4 de 4")).toBeInTheDocument();
  });

  test("guarda destinatarios y selección de nodos de la ubicación elegida", async () => {
    fetchAuth.mockImplementation(async (url, options = {}) => {
      if (options.method === "PUT") return ok({ ok: true });
      return ok(initialConfig);
    });
    render(<AlertSubscriptions />);
    await screen.findAllByText("Nodo 7");
    const emailInput = screen.getByLabelText("Correo destinatario 1");
    expect(emailInput).toHaveAttribute("readonly");
    fireEvent.click(screen.getByRole("button", { name: "Editar correo destinatario 1" }));
    fireEvent.change(emailInput, { target: { value: "operador@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar correo destinatario 1" }));
    await waitFor(() => expect(fetchAuth).toHaveBeenCalledWith("/api/alertas/configuracion/1", expect.objectContaining({ method: "PUT" })));
    const saveCall = fetchAuth.mock.calls.find(([, options]) => options?.method === "PUT");
    expect(JSON.parse(saveCall[1].body).correos).toEqual(["operador@example.com"]);
    expect(await screen.findByRole("status")).toHaveTextContent("Suscripciones guardadas");
  });

  test("pagina los correos destinatarios en grupos de cinco", async () => {
    const destinatarios = Array.from({ length: 6 }, (_, index) => ({ email: `persona${index + 1}@example.com`, enabled: true }));
    fetchAuth.mockResolvedValue(ok({ ...initialConfig, correos: destinatarios.map(({ email }) => email), destinatarios }));
    render(<AlertSubscriptions />);

    expect(await screen.findByLabelText("Correo destinatario 1")).toHaveValue("persona1@example.com");
    expect(screen.getByLabelText("Correo destinatario 5")).toHaveValue("persona5@example.com");
    expect(screen.queryByLabelText("Correo destinatario 6")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Más correos" }));
    expect(await screen.findByLabelText("Correo destinatario 6")).toHaveValue("persona6@example.com");
    expect(screen.queryByLabelText("Correo destinatario 1")).not.toBeInTheDocument();
  });

  test("permite añadir y quitar correos destinatarios individualmente", async () => {
    render(<AlertSubscriptions />);
    await screen.findAllByText("Nodo 7");

    fireEvent.click(screen.getByRole("button", { name: "Añadir correo" }));
    expect(screen.getByLabelText("Correo destinatario 2")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Correo destinatario 2"), { target: { value: "operador@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Quitar correo destinatario 1" }));

    expect(screen.queryByLabelText("Correo destinatario 2")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Correo destinatario 1")).toHaveValue("operador@example.com");
  });

  test("oculta el correo de prueba y conserva los interruptores de estado", async () => {
    render(<AlertSubscriptions />);
    await screen.findAllByText("Nodo 7");
    expect(screen.queryByLabelText("Destinatario de prueba")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Enviar prueba/ })).not.toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Habilitar alertas para el correo 1" })).toBeChecked();
    expect(screen.getAllByText("Aviso activo")).toHaveLength(2);
    expect(screen.queryByText("OPERATIVO")).not.toBeInTheDocument();
    expect(screen.getByText("En mantenimiento · Sin batería")).toBeInTheDocument();
  });

  test("permite reintentar entregas fallidas de una alerta activa", async () => {
    const config = { ...initialConfig, correo_configurado: true, alertas_activas: [{
      id: 42, event_type: "SIN_COMUNICACION", dispositivo: "Nodo 7", zona: "Centro",
      opened_at: "2026-12-07T12:00:00.000Z", correo_estado: "FAILED",
    }] };
    fetchAuth.mockImplementation(async (url) => url.includes("/reintentar") ? ok({ ok: true, reintentos: 1 }) : ok(config));
    render(<AlertSubscriptions />);
    expect(await screen.findByText("No se pudo enviar el correo")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar correo" }));
    await waitFor(() => expect(fetchAuth).toHaveBeenCalledWith("/api/alertas/activas/42/reintentar", expect.objectContaining({ method: "POST" })));
    expect(await screen.findByRole("status")).toHaveTextContent("Correo puesto nuevamente en la cola");
  });

  test("ignora respuestas tardías al cambiar de ubicación", async () => {
    let resolveFirst;
    const firstResponse = new Promise((resolve) => { resolveFirst = resolve; });
    fetchAuth.mockImplementation((url) => {
      if (url.includes("ubicacion_id=1")) return firstResponse;
      const secondConfig = {
        ...initialConfig,
        ubicacion: { id: 2, nombre: "Sitio sur" },
        correos: ["sur@example.com"],
        nodos: [{ ...initialConfig.nodos[0], id: 14, nombre: "Nodo 14" }],
      };
      return Promise.resolve(ok(secondConfig));
    });
    render(<AlertSubscriptions />);
    fireEvent.change(screen.getByLabelText("Ubicación"), { target: { value: "2" } });
    expect(await screen.findAllByText("Nodo 14")).toHaveLength(2);
    resolveFirst(ok(initialConfig));
    await waitFor(() => expect(screen.getAllByText("Nodo 14")).toHaveLength(2));
    expect(screen.getByLabelText("Correo destinatario 1")).toHaveValue("sur@example.com");
  });
});
