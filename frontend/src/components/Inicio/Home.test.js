import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import Home from "./Home";
import { useLocation } from "../../context/LocationContext";
import { useSiteDimensions } from "../../context/SiteDimensionsContext";

jest.mock("../../context/LocationContext", () => ({ useLocation: jest.fn() }));
jest.mock("../../context/SiteDimensionsContext", () => ({ useSiteDimensions: jest.fn() }));

const emptyAverageText = "No hay lecturas suficientes de esta ubicación durante los últimos 60 minutos para calcular promedios.";
const nodeErrorText = "Los nodos no están disponibles en este momento. Compruebe su conexión e inténtelo de nuevo.";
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
    jest.restoreAllMocks();
  });

  test("distingue una falla de conexión de una respuesta sin lecturas y permite reintentar", async () => {
    let intentosNodos = 0;
    let intentosPromedio = 0;
    jest.spyOn(global, "fetch").mockImplementation((url) => {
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
    expect(await screen.findByText("No hay nodos registrados para esta ubicación.")).toBeInTheDocument();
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

    expect(await screen.findByText("No hay nodos registrados para esta ubicación.")).toBeInTheDocument();
    expect(await screen.findByText(emptyAverageText)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("no cubre el plano con un aviso cuando los nodos aún no tienen posición válida", async () => {
    jest.spyOn(global, "fetch").mockImplementation((url) => (
      String(url).includes("/api/dispositivos")
        ? Promise.resolve(respuestaJson([{ id: 9, nombre: "Nodo sin posición", ubicacion_id: 1, largo: null, ancho: null, altura: null }]))
        : Promise.resolve(respuestaJson({ global: { datos: [] } }))
    ));

    const { container } = render(<Home />);

    await waitFor(() => expect(container.querySelectorAll(".home-node-marker")).toHaveLength(0));
    expect(screen.queryByText("Hay nodos registrados, pero todavía no tienen una posición válida en el plano.")).not.toBeInTheDocument();
    expect(screen.queryByText("No hay nodos registrados para esta ubicación.")).not.toBeInTheDocument();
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
});
