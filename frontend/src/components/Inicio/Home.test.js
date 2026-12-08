import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import Home from "./Home";
import { useLocation } from "../../context/LocationContext";
import { useSiteDimensions } from "../../context/SiteDimensionsContext";
import { calcularPromediosPorTipo, demoHomeFixture, getDemoAveragesForLocation, getDemoNodesForLocation } from "../../demo/monitorinHomeFixture";

jest.mock("../../context/LocationContext", () => ({ useLocation: jest.fn() }));
jest.mock("../../context/SiteDimensionsContext", () => ({ useSiteDimensions: jest.fn() }));

const emptyAverageText = "No hay lecturas suficientes de esta ubicación durante los últimos 60 minutos para calcular promedios.";
const nodeErrorText = "No se pudo actualizar el estado de los nodos. Compruebe la conexión; los datos visibles podrían estar desactualizados.";
const averageErrorText = "No fue posible cargar las lecturas de esta ubicación. Compruebe su conexión e inténtelo de nuevo.";

function respuestaJson(datos) {
  return { ok: true, status: 200, json: async () => datos };
}

function prepararContextos() {
  const ubicacion = {
    id: 1,
    nombre: "Invernadero",
    largo: 10,
    ancho: 7,
    altura: 3,
  };
  useLocation.mockReturnValue({
    ubicaciones: [ubicacion],
    ubicacionId: "1",
    ubicacionActual: ubicacion,
    seleccionarUbicacion: jest.fn(),
    recargarUbicaciones: jest.fn(),
    loading: false,
    error: null,
  });
  useSiteDimensions.mockReturnValue({ dimensions: { largo: 10, ancho: 7, altura: 3 } });
}

describe("respuesta de Inicio ante fallas y datos ausentes", () => {
  beforeEach(() => {
    prepararContextos();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("distingue una falla de conexión de una respuesta sin lecturas y permite reintentar", async () => {
    let intentosNodos = 0;
    let intentosPromedio = 0;
    jest.spyOn(global, "fetch").mockImplementation((url) => {
      if (String(url).includes("/api/dispositivos/actuadores")) return Promise.resolve(respuestaJson([]));
      if (String(url).includes("/api/dispositivos")) {
        intentosNodos += 1;
        return intentosNodos === 1
          ? Promise.reject(new TypeError("Failed to fetch"))
          : Promise.resolve(respuestaJson([]));
      }
      if (String(url).includes("/api/lecturas/promedio")) {
        intentosPromedio += 1;
        return intentosPromedio === 1
          ? Promise.reject(new TypeError("Failed to fetch"))
          : Promise.resolve(respuestaJson({ global: { datos: [] } }));
      }
      return Promise.reject(new Error("Solicitud no esperada"));
    });

    render(<Home />);

    expect(await screen.findByText(nodeErrorText)).toBeInTheDocument();
    expect(await screen.findByText(averageErrorText)).toBeInTheDocument();
    expect(screen.queryByText(emptyAverageText)).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "Reintentar" })[0]);
    expect(await screen.findByRole("heading", { name: "Aún no hay nodos" })).toBeInTheDocument();
    expect(screen.getByText(/Cuando registre nodos para esta ubicación/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(nodeErrorText)).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText(emptyAverageText)).toBeInTheDocument();
    expect(screen.queryByText(averageErrorText)).not.toBeInTheDocument();
    expect(intentosNodos).toBe(2);
    expect(intentosPromedio).toBe(2);
  });

  test("explica con claridad cuando la conexión funciona pero todavía no hay nodos ni lecturas", async () => {
    jest.spyOn(global, "fetch").mockImplementation((url) => (
      String(url).includes("/api/dispositivos")
        ? Promise.resolve(respuestaJson([]))
        : Promise.resolve(respuestaJson({ global: { datos: [] } }))
    ));

    render(<Home />);

    expect(await screen.findByRole("heading", { name: "Aún no hay nodos" })).toBeInTheDocument();
    expect(await screen.findByText(emptyAverageText)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(document.querySelector(".monitorin-home__main-grid")).toHaveClass("monitorin-home__main-grid--empty");
    expect(document.querySelector(".monitorin-home__map")).toHaveClass("is-empty");
    expect(document.querySelector(".home-map-empty")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Aún no se ha agregado una imagen para este sitio" })).toBeInTheDocument();
    expect(document.querySelector(".monitorin-home__map").style.backgroundImage).toContain("default-soil-illustration-v4.png");
  });

  test("actualiza el estado y el detalle del nodo cuando vence el plazo de comunicación", async () => {
    jest.useFakeTimers();
    let consultasNodos = 0;
    jest.spyOn(global, "fetch").mockImplementation((url) => {
      if (String(url).includes("/api/dispositivos/actuadores")) return Promise.resolve(respuestaJson([]));
      if (String(url).includes("/api/dispositivos")) {
        consultasNodos += 1;
        return Promise.resolve(respuestaJson([{
          id: 7,
          nombre: "Nodo norte",
          ubicacion_id: 1,
          largo: 2,
          ancho: 3,
          altura: 1,
          estado: consultasNodos === 1 ? "OPERATIVO" : "FALLANDO",
          ultima_comunicacion: consultasNodos === 1 ? "2026-12-07T01:00:00Z" : "2026-12-07T05:00:00Z",
        }]));
      }
      if (String(url).includes("/api/lecturas/promedio")) return Promise.resolve(respuestaJson({ global: { datos: [] } }));
      if (String(url).includes("/api/lecturas/ultimas")) return Promise.resolve(respuestaJson({ datos: [] }));
      return Promise.reject(new Error("Solicitud no esperada"));
    });

    render(<Home />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const marker = screen.getByRole("button", { name: /Nodo norte\. Operativo\./ });
    fireEvent.click(marker);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getAllByText("Operativo").length).toBeGreaterThan(0);

    await act(async () => {
      jest.advanceTimersByTime(15000);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(consultasNodos).toBe(2);
    expect(screen.getByRole("button", { name: /Nodo norte\. Sin respuesta reciente\./ })).toBeInTheDocument();
    expect(screen.getAllByText("Sin respuesta reciente").length).toBeGreaterThan(0);
  });

  test("no cubre el plano con un aviso cuando los nodos aún no tienen posición válida", async () => {
    jest.spyOn(global, "fetch").mockImplementation((url) => (
      String(url).includes("/api/dispositivos")
        ? Promise.resolve(respuestaJson([{ id: 9, nombre: "Nodo sin posición", ubicacion_id: 1, largo: null, ancho: null, altura: null }]))
        : Promise.resolve(respuestaJson({ global: { datos: [] } }))
    ));

    const { container } = render(<Home />);

    expect(await screen.findByRole("heading", { name: "Explore sus nodos" })).toBeInTheDocument();
    await waitFor(() => expect(container.querySelectorAll(".home-node-marker")).toHaveLength(0));
    expect(screen.queryByText("Hay nodos registrados, pero todavía no tienen una posición válida en el plano.")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Aún no hay nodos" })).not.toBeInTheDocument();
  });

  test("mantiene el marcador en su punto y permite seleccionar y deseleccionar con toques repetidos", async () => {
    jest.spyOn(global, "fetch").mockImplementation((url) => {
      if (String(url).includes("/api/dispositivos")) {
        return Promise.resolve(respuestaJson([{ id: 7, nombre: "Nodo norte", ubicacion_id: 1, largo: 2, ancho: 3, altura: 1, estado: "OPERATIVO" }]));
      }
      if (String(url).includes("/api/lecturas/promedio")) return Promise.resolve(respuestaJson({ global: { datos: [] } }));
      if (String(url).includes("/api/lecturas/ultimas")) return Promise.resolve(respuestaJson({ datos: [] }));
      return Promise.reject(new Error("Solicitud no esperada"));
    });

    const { container } = render(<Home />);
    const marker = await screen.findByRole("button", { name: /Nodo norte/ });
    const initialPosition = { left: marker.style.left, top: marker.style.top };

    fireEvent.click(marker);
    expect(marker).toHaveClass("selected");
    expect(marker).toHaveClass("home-node-marker-label-right");
    expect(marker.style.left).toBe(initialPosition.left);
    expect(marker.style.top).toBe(initialPosition.top);
    expect(marker).not.toHaveAttribute("title");

    fireEvent.click(marker);
    await waitFor(() => expect(marker).not.toHaveClass("selected"));
    expect(container.querySelectorAll(".home-node-marker")).toHaveLength(1);
  });

  test("separa sensores con el mismo tipo de lectura e incluye la paginación", async () => {
    jest.spyOn(global, "fetch").mockImplementation((url) => {
      if (String(url).includes("/api/dispositivos/actuadores")) return Promise.resolve(respuestaJson([]));
      if (String(url).includes("/api/dispositivos")) return Promise.resolve(respuestaJson([
        { id: 7, nombre: "Nodo norte", ubicacion_id: 1, largo: 2, ancho: 3, altura: 1, estado: "OPERATIVO" },
      ]));
      if (String(url).includes("/api/lecturas/promedio")) return Promise.resolve(respuestaJson({ global: { datos: [] } }));
      if (String(url).includes("/api/lecturas/ultimas")) return Promise.resolve(respuestaJson({ datos: [
        { id: 1, sensor_id: 31, sensor: "SCD41", tipo_dato_id: 4, tipo_dato: "Humedad", dato: "58", unidad: "%", captured_at: "2026-12-06T12:00:00Z" },
        { id: 2, sensor_id: 32, sensor: "SCD41", tipo_dato_id: 4, tipo_dato: "Humedad", dato: "59", unidad: "%", captured_at: "2026-12-06T12:00:00Z" },
        { id: 3, sensor_id: 33, sensor: "Sensor de suelo", tipo_dato_id: 5, tipo_dato: "Humedad del suelo", dato: "34", unidad: "%", captured_at: "2026-12-06T12:00:00Z" },
        { id: 4, sensor_id: 34, sensor: "SCD41", tipo_dato_id: 6, tipo_dato: "Temperatura", dato: "24.6", unidad: "°C", captured_at: "2026-12-06T12:00:00Z" },
      ] }));
      return Promise.reject(new Error("Solicitud no esperada"));
    });

    const { container } = render(<Home />);
    fireEvent.click(await screen.findByRole("button", { name: /Nodo norte/ }));

    expect(await screen.findByText("SCD41 #31")).toBeInTheDocument();
    expect(screen.getByText("SCD41 #32")).toBeInTheDocument();
    expect(screen.queryByText("Punto 1")).not.toBeInTheDocument();
    expect(screen.queryByText("Punto 2")).not.toBeInTheDocument();
    expect(container.querySelectorAll(".monitorin-home__reading")).toHaveLength(3);
    expect(container.querySelector(".monitorin-home__pager-range").textContent.replace(/\s+/g, " ").trim()).toBe("1–3 de 4");

    fireEvent.click(screen.getByRole("button", { name: "Más lecturas" }));
    expect(await screen.findByText("SCD41 #34")).toBeInTheDocument();
    expect(container.querySelectorAll(".monitorin-home__reading")).toHaveLength(1);
    expect(container.querySelector(".monitorin-home__pager-range").textContent.replace(/\s+/g, " ").trim()).toBe("4–4 de 4");
  });

  test("muestra un promedio por tipo de dato usando el agregado global de la ubicación", async () => {
    jest.spyOn(global, "fetch").mockImplementation((url) => {
      if (String(url).includes("/api/dispositivos")) return Promise.resolve(respuestaJson([]));
      if (String(url).includes("/api/lecturas/promedio")) return Promise.resolve(respuestaJson({
        global: { scope: "promedio global por tipo_dato en esta ubicación", datos: [
          { tipo_dato_id: 2, tipo_dato: "Humedad", promedio: "58.50", unidad: "%", cantidad_lecturas: 2 },
          { tipo_dato_id: 1, tipo_dato: "Temperatura", promedio: "24.50", unidad: "°C", cantidad_lecturas: 2 },
        ] },
        por_sensor: { datos: [
          { dispositivo_id: 1, dispositivo: "Nodo 1", sensor_id: 10, sensor: "SCD41", tipo_dato_id: 2, tipo_dato: "Humedad", promedio: "55.00", unidad: "%" },
          { dispositivo_id: 2, dispositivo: "Nodo 2", sensor_id: 11, sensor: "DHT22", tipo_dato_id: 2, tipo_dato: "Humedad", promedio: "62.00", unidad: "%" },
        ] },
      }));
      return Promise.reject(new Error("Solicitud no esperada"));
    });

    const { container } = render(<Home />);

    await waitFor(() => expect(container.querySelectorAll(".home-average-card")).toHaveLength(2));
    expect(screen.getByText("Por tipo de dato · esta ubicación · últimos 60 min")).toBeInTheDocument();
    const tiposPresentados = [...container.querySelectorAll(".home-average-card h3")].map((heading) => heading.textContent);
    expect(tiposPresentados).toEqual(["Humedad", "Temperatura"]);
    expect(container.querySelectorAll(".home-average-card")).toHaveLength(2);
    expect(screen.getByText("58.50", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("24.50", { exact: false })).toBeInTheDocument();
    expect(screen.queryByText(/Nodo 1|Nodo 2|SCD41|DHT22/)).not.toBeInTheDocument();
  });

  test("no usa datos por sensor como sustituto si falta el agregado global", async () => {
    jest.spyOn(global, "fetch").mockImplementation((url) => (
      String(url).includes("/api/dispositivos")
        ? Promise.resolve(respuestaJson([]))
        : Promise.resolve(respuestaJson({ por_sensor: { datos: [
          { dispositivo_id: 1, sensor_id: 10, tipo_dato_id: 2, tipo_dato: "Humedad", promedio: "55.00", unidad: "%" },
          { dispositivo_id: 2, sensor_id: 11, tipo_dato_id: 2, tipo_dato: "Humedad", promedio: "62.00", unidad: "%" },
        ] } }))
    ));

    render(<Home />);

    expect(await screen.findByText("El servicio no devolvió promedios por tipo de dato para esta ubicación.")).toBeInTheDocument();
    expect(screen.queryByText("55.00", { exact: false })).not.toBeInTheDocument();
  });
});

describe("correspondencia de ubicaciones en el preview", () => {
  test("cada sitio demo devuelve sus nodos y posiciones dentro de las dimensiones del plano", () => {
    expect(demoHomeFixture.locations).toHaveLength(2);

    demoHomeFixture.locations.forEach((location) => {
      const siteNodes = getDemoNodesForLocation(location.id);
      expect(siteNodes.length).toBeGreaterThan(0);
      expect(siteNodes.every((node) => String(node.ubicacion_id) === String(location.id))).toBe(true);
      expect(siteNodes.every((node) => Number(node.largo) >= 0 && Number(node.largo) <= location.largo)).toBe(true);
      expect(siteNodes.every((node) => Number(node.ancho) >= 0 && Number(node.ancho) <= location.ancho)).toBe(true);
    });

    expect(getDemoNodesForLocation(demoHomeFixture.locations[0].id)).toHaveLength(6);
    expect(getDemoNodesForLocation(demoHomeFixture.locations[1].id)).toHaveLength(3);
    expect(getDemoNodesForLocation("unknown-site")).toHaveLength(0);
  });

  test("combina lecturas del mismo tipo entre nodos de la ubicación sin mezclar tipos ni sitios", () => {
    const now = Date.parse("2026-12-06T20:00:00.000Z");
    const readings = [
      { ubicacion_id: "site-a", dispositivo_id: 1, sensor_id: 11, tipo_dato_id: 2, tipo_dato: "Humedad", unidad: "%", dato: "40", captured_at: new Date(now - 5 * 60_000).toISOString() },
      { ubicacion_id: "site-a", dispositivo_id: 2, sensor_id: 22, tipo_dato_id: 2, tipo_dato: "Humedad", unidad: "%", dato: "60", captured_at: new Date(now - 10 * 60_000).toISOString() },
      { ubicacion_id: "site-a", dispositivo_id: 2, sensor_id: 23, tipo_dato_id: 1, tipo_dato: "Temperatura", unidad: "°C", dato: "24", captured_at: new Date(now - 10 * 60_000).toISOString() },
      { ubicacion_id: "site-b", dispositivo_id: 3, sensor_id: 31, tipo_dato_id: 2, tipo_dato: "Humedad", unidad: "%", dato: "99", captured_at: new Date(now - 5 * 60_000).toISOString() },
      { ubicacion_id: "site-a", dispositivo_id: 4, sensor_id: 41, tipo_dato_id: 2, tipo_dato: "Humedad", unidad: "%", dato: "100", captured_at: new Date(now - 61 * 60_000).toISOString() },
      { ubicacion_id: "site-a", dispositivo_id: 5, sensor_id: 51, tipo_dato_id: 2, tipo_dato: "Humedad", unidad: "%", dato: "sin dato", captured_at: new Date(now - 5 * 60_000).toISOString() },
      { ubicacion_id: "site-a", dispositivo_id: 6, sensor_id: 61, tipo_dato_id: 2, tipo_dato: "Humedad", unidad: "%", dato: "", captured_at: new Date(now - 5 * 60_000).toISOString() },
      { ubicacion_id: "site-a", dispositivo_id: 7, sensor_id: 71, tipo_dato_id: 2, tipo_dato: "Humedad", unidad: "%", dato: null, captured_at: new Date(now - 5 * 60_000).toISOString() },
    ];

    const averages = calcularPromediosPorTipo(readings, "site-a", now);
    expect(averages).toHaveLength(2);
    expect(averages.find((average) => average.tipo_dato === "Humedad")).toMatchObject({ promedio: "50.00", unidad: "%", cantidad_lecturas: 2 });
    expect(averages.find((average) => average.tipo_dato === "Temperatura")).toMatchObject({ promedio: "24.00", unidad: "°C", cantidad_lecturas: 1 });
    expect(averages.some((average) => "dispositivo_id" in average || "sensor_id" in average)).toBe(false);

    const demoHumidity = getDemoAveragesForLocation("review-site-main").filter((average) => average.tipo_dato === "Humedad");
    expect(demoHumidity).toHaveLength(1);
    expect(demoHumidity[0].cantidad_lecturas).toBeGreaterThan(1);
  });
});
