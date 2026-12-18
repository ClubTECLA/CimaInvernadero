import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import DispositivosForm from "./DispositivoForm";
import { useSiteDimensions } from "../../context/SiteDimensionsContext";
import { useLocation } from "../../context/LocationContext";
import { fetchAuth } from "../../utils/fetchAuth";

jest.mock("../../context/SiteDimensionsContext", () => ({ useSiteDimensions: jest.fn() }));
jest.mock("../../context/LocationContext", () => ({ useLocation: jest.fn() }));
jest.mock("../../utils/fetchAuth", () => ({ fetchAuth: jest.fn() }));

function respuesta(datos, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => datos };
}

describe("DispositivosForm: confirmación de cambios de inventario", () => {
  const fetchOriginal = global.fetch;

  beforeEach(() => {
    useSiteDimensions.mockReturnValue({ dimensions: { largo: 10, ancho: 8, altura: 4 }, loading: false });
    useLocation.mockReturnValue({
      ubicaciones: [{ id: 2, nombre: "Módulo", largo: 10, ancho: 8, altura: 4 }],
      ubicacionActual: { id: 2, nombre: "Módulo", largo: 10, ancho: 8, altura: 4 },
    });
    fetchAuth.mockImplementation(async (url, options = {}) => {
      if (url.endsWith("/api/dispositivos/nodos/7/configuracion")) return respuesta({ firmware_node_id: 70007 });
      if (url.endsWith("/api/dispositivos/nodos/7/componentes") && options.method === "POST") {
        return respuesta({ id: 5, tipo: "DHT22", categoria: "SENSOR", estado: "OPERATIVO" }, 201);
      }
      throw new Error(`Solicitud inesperada: ${url}`);
    });
    global.fetch = jest.fn(async (url) => {
      if (String(url).includes("/api/catalogos/zonas")) return respuesta([]);
      if (String(url).endsWith("/api/catalogos/tipos-dispositivo")) return respuesta([{ id: 1, nombre: "DHT22", categoria: "SENSOR" }]);
      if (String(url).endsWith("/api/dispositivos/nodos/7/componentes")) return respuesta([]);
      throw new Error(`Solicitud inesperada: ${url}`);
    });
  });

  afterEach(() => {
    global.fetch = fetchOriginal;
    jest.clearAllMocks();
  });

  test("después de agregar un componente distingue el guardado local de la recepción física", async () => {
    render(<DispositivosForm
      show
      onHide={jest.fn()}
      onGuardado={jest.fn()}
      dispositivo={{ id: 7, nombre: "Nodo 7", ubicacion_id: 2, estado: "OPERATIVO", tipo_alimentacion: "CORRIENTE_DIRECTA", largo: 1, ancho: 1, altura: 1 }}
    />);

    const tipo = await screen.findByRole("combobox", { name: "Tipo de dispositivo o actuador" });
    await screen.findByRole("option", { name: "DHT22 · Sensor" });
    fireEvent.change(tipo, { target: { value: "1" } });
    const addButton = screen.getByRole("button", { name: "Agregar" });
    await waitFor(() => expect(addButton).toBeEnabled());
    fireEvent.click(addButton);

    const confirmation = await screen.findByText(/Componente guardado\./);
    expect(confirmation).toHaveAttribute("role", "status");
    expect(confirmation).toHaveTextContent("Asígnele su ID de firmware para que el gateway lo publique");
    await waitFor(() => expect(fetchAuth).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/dispositivos\/nodos\/7\/componentes$/),
      expect.objectContaining({ method: "POST" }),
    ));
  });

  test("retira un sensor de la lista activa y conserva el historial", async () => {
    const confirm = jest.spyOn(window, "confirm").mockReturnValue(true);
    let retirado = false;
    fetchAuth.mockImplementation(async (url, options = {}) => {
      if (url.endsWith("/configuracion")) return respuesta({ firmware_node_id: 70007 });
      if (url.endsWith("/componentes/sensor/5") && options.method === "DELETE") {
        retirado = true;
        return respuesta({ message: "Sensor retirado" });
      }
      if (url.endsWith("/config-sync")) return respuesta({ nodos: [] });
      throw new Error("Solicitud inesperada");
    });
    global.fetch = jest.fn(async (url) => {
      if (String(url).includes("/api/catalogos/zonas")) return respuesta([]);
      if (String(url).endsWith("/api/catalogos/tipos-dispositivo")) return respuesta([{ id: 1, nombre: "DHT22", categoria: "SENSOR" }]);
      if (String(url).endsWith("/nodos/7/componentes")) return respuesta([
        { id: 5, tipo_id: 1, tipo: "DHT22", categoria: "SENSOR", estado: retirado ? "RETIRADO" : "OPERATIVO" },
      ]);
      throw new Error("Solicitud inesperada");
    });
    try {
      render(<DispositivosForm show onHide={jest.fn()} onGuardado={jest.fn()}
        dispositivo={{ id: 7, nombre: "Nodo 7", ubicacion_id: 2, estado: "OPERATIVO", tipo_alimentacion: "CORRIENTE_DIRECTA", largo: 1, ancho: 1, altura: 1 }} />);
      fireEvent.click(await screen.findByRole("button", { name: "Retirar DHT22" }));
      expect(await screen.findByText(/Sensor retirado de la lista activa/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Retirar DHT22" })).not.toBeInTheDocument();
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Sus lecturas se conservarán"));
    } finally {
      confirm.mockRestore();
    }
  });

  test("muestra qué estado de sensor sigue pendiente de confirmar por gateway y nodo", async () => {
    fetchAuth.mockImplementation(async (url) => {
      if (url.endsWith("/api/dispositivos/nodos/7/configuracion")) return respuesta({ firmware_node_id: 70007 });
      if (url.endsWith("/api/gateway/v1/nodes/7/config-sync")) return respuesta({ nodos: [{
        nodo_id: 7, gateway_id: 3, gateway_nombre: "Gate Inv", resumen: "PENDIENTE_GATEWAY",
        gateway: { estado: "OUT_OF_DATE", pendientes: [{ nodo_id: 7, sensor_id: 5, campo: "estado_sensor", antes: "OPERATIVO", despues: "EN MANTENIMIENTO", texto: "Sensor dht22-1: Operativo → En mantenimiento" }] },
        nodo: { estado: "OUT_OF_DATE", pendientes: [{ nodo_id: 7, sensor_id: 5, campo: "estado_sensor", antes: "OPERATIVO", despues: "EN MANTENIMIENTO", texto: "Sensor dht22-1: Operativo → En mantenimiento" }] },
      }] });
      throw new Error(`Solicitud inesperada: ${url}`);
    });
    global.fetch = jest.fn(async (url) => {
      if (String(url).includes("/api/catalogos/zonas")) return respuesta([]);
      if (String(url).endsWith("/api/catalogos/tipos-dispositivo")) return respuesta([{ id: 1, nombre: "DHT22", categoria: "SENSOR" }]);
      if (String(url).endsWith("/api/dispositivos/nodos/7/componentes")) return respuesta([{ id: 5, tipo_id: 1, tipo: "DHT22", categoria: "SENSOR", estado: "EN MANTENIMIENTO", nombre_personalizado: "Ambiente" }]);
      throw new Error(`Solicitud inesperada: ${url}`);
    });

    render(<DispositivosForm
      show
      onHide={jest.fn()}
      onGuardado={jest.fn()}
      dispositivo={{ id: 7, nombre: "Nodo 7", ubicacion_id: 2, estado: "OPERATIVO", tipo_alimentacion: "CORRIENTE_DIRECTA", largo: 1, ancho: 1, altura: 1 }}
    />);

    expect(await screen.findByText("Sensor dht22-1: Operativo → En mantenimiento (Ambiente)")).toBeInTheDocument();
    expect(screen.getByText("Pendiente: esperando al gateway")).toBeInTheDocument();
    const solicitado = screen.getByText((_, element) => element?.classList?.contains("config-sync-requested"));
    expect(solicitado).toHaveTextContent("Confirmado: Operativo · Solicitado: En mantenimiento · esperando al gateway");
    expect(screen.queryByText(/no se envían al gateway ni al nodo/)).not.toBeInTheDocument();
  });

  test("guarda el nodo y los nombres e ID de sus sensores con un solo botón", async () => {
    fetchAuth.mockImplementation(async (url) => {
      if (url.endsWith("/api/dispositivos/nodos/7/configuracion")) return respuesta({ firmware_node_id: 70007 });
      if (url.endsWith("/api/gateway/v1/nodes/7/sensors")) return respuesta({ sensores: [] });
      return respuesta({ id: 7 });
    });
    global.fetch = jest.fn(async (url) => {
      if (String(url).includes("/api/catalogos/zonas")) return respuesta([]);
      if (String(url).endsWith("/api/catalogos/tipos-dispositivo")) return respuesta([{ id: 1, nombre: "DHT22", categoria: "SENSOR" }]);
      if (String(url).endsWith("/api/dispositivos/nodos/7/componentes")) return respuesta([{ id: 5, tipo_id: 1, tipo: "DHT22", categoria: "SENSOR", estado: "OPERATIVO", nombre_personalizado: "Ambiente" }]);
      throw new Error(`Solicitud inesperada: ${url}`);
    });
    const onHide = jest.fn();

    render(<DispositivosForm
      show
      onHide={onHide}
      onGuardado={jest.fn()}
      dispositivo={{ id: 7, nombre: "Nodo 7", ubicacion_id: 2, estado: "OPERATIVO", tipo_alimentacion: "CORRIENTE_DIRECTA", largo: 1, ancho: 1, altura: 1 }}
    />);

    const nombreSensor = await screen.findByLabelText("Nombre para mostrar");
    fireEvent.change(nombreSensor, { target: { value: "Tomate norte" } });
    fireEvent.change(screen.getByLabelText("ID en el firmware"), { target: { value: "1" } });
    expect(screen.queryByRole("button", { name: "Guardar nombre" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Guardar ID" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(onHide).toHaveBeenCalled());
    expect(fetchAuth).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/dispositivos\/nodos\/7\/componentes\/sensor\/5$/),
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ nombre_personalizado: "Tomate norte" }) }),
    );
    expect(fetchAuth).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/gateway\/v1\/nodes\/7\/sensors$/),
      expect.objectContaining({ method: "PUT", body: JSON.stringify({ sensor_id: 5, sensor_firmware_id: "dht22-1" }) }),
    );
  });

  test("el ID en el firmware fija el prefijo del modelo, avisa de IDs viejos y no deja repetir el número", async () => {
    fetchAuth.mockImplementation(async (url) => {
      if (url.endsWith("/api/dispositivos/nodos/7/configuracion")) return respuesta({ firmware_node_id: 70007 });
      if (url.endsWith("/api/gateway/v1/nodes/7/sensors")) return respuesta({ sensores: [{ sensor_id: 5, sensor_firmware_id: "sen0193-1" }, { sensor_id: 6, sensor_firmware_id: "sen-6" }] });
      return respuesta({ id: 7 });
    });
    global.fetch = jest.fn(async (url) => {
      if (String(url).includes("/api/catalogos/zonas")) return respuesta([]);
      if (String(url).endsWith("/api/catalogos/tipos-dispositivo")) return respuesta([{ id: 1, nombre: "SEN0193", categoria: "SENSOR" }]);
      if (String(url).endsWith("/api/dispositivos/nodos/7/componentes")) return respuesta([
        { id: 5, tipo_id: 1, tipo: "SEN0193", categoria: "SENSOR", estado: "OPERATIVO", nombre_personalizado: "A0" },
        { id: 6, tipo_id: 1, tipo: "SEN0193", categoria: "SENSOR", estado: "OPERATIVO", nombre_personalizado: "A1" },
      ]);
      throw new Error(`Solicitud inesperada: ${url}`);
    });
    const onHide = jest.fn();

    render(<DispositivosForm
      show
      onHide={onHide}
      onGuardado={jest.fn()}
      dispositivo={{ id: 7, nombre: "Nodo 7", ubicacion_id: 2, estado: "OPERATIVO", tipo_alimentacion: "CORRIENTE_DIRECTA", largo: 1, ancho: 1, altura: 1 }}
    />);

    await waitFor(() => expect(document.getElementById("sensor-firmware-hint-5")).toHaveTextContent("SEN0193 en A0 · humedad del sustrato"));
    expect(document.getElementById("sensor-firmware-hint-6")).toHaveTextContent('Guardado como "sen-6": el firmware no lo reconoce');
    expect(screen.getAllByText("sen0193-")).toHaveLength(2);

    const segundo = document.getElementById("sensor-firmware-id-6");
    expect(segundo).toHaveValue("");
    expect(screen.getByRole("option", { name: "1 · canal A0 (en uso)" })).toBeDisabled();
    fireEvent.change(segundo, { target: { value: "2" } });
    expect(document.getElementById("sensor-firmware-hint-6")).toHaveTextContent("SEN0193 en A1 · humedad del sustrato");
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(onHide).toHaveBeenCalled());
    expect(fetchAuth).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/gateway\/v1\/nodes\/7\/sensors$/),
      expect.objectContaining({ method: "PUT", body: JSON.stringify({ sensor_id: 6, sensor_firmware_id: "sen0193-2" }) }),
    );
  });
});
