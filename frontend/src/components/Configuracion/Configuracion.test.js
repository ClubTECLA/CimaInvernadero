import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

let mockIsAuthenticated = true;
let mockUbicaciones = [{ id: 1, nombre: "Invernadero", largo: 10, ancho: 6, altura: 3 }];
jest.mock("../../context/AuthContext", () => ({ useAuth: () => ({ isAuthenticated: mockIsAuthenticated }) }));
jest.mock("../../context/LocationContext", () => ({
  useLocation: () => ({
    ubicaciones: mockUbicaciones,
    ubicacionId: 1,
    recargarUbicaciones: jest.fn(),
  }),
}));
jest.mock("../../utils/api", () => ({
  API_URL: "",
  getAssetUrl: (path) => path,
  fetchJson: jest.fn((url) => Promise.resolve(url.includes("/zonas") ? [] : [])),
}));
jest.mock("../../utils/fetchAuth", () => ({ fetchAuth: jest.fn() }));
jest.mock("react-bootstrap/Modal", () => {
  const Modal = ({ show, children }) => show ? <div role="dialog">{children}</div> : null;
  Modal.Header = ({ children }) => <div>{children}</div>;
  Modal.Title = ({ children, id }) => <h2 id={id}>{children}</h2>;
  Modal.Body = ({ children }) => <div>{children}</div>;
  Modal.Footer = ({ children }) => <div>{children}</div>;
  return Modal;
});
jest.mock("./ZonasForm", () => (props) => props.show ? <div data-testid="form-zona" /> : null);
jest.mock("./UbicacionesForm", () => (props) => props.show ? <div data-testid="form-ubicacion" /> : null);
jest.mock("./TiposForm", () => (props) => props.show ? <div data-testid="form-dispositivo" /> : null);
jest.mock("./UnidadForm", () => (props) => props.show ? <div data-testid="form-dato" /> : null);
jest.mock("./MapaZonas", () => ({ __esModule: true, default: () => <div />, zonasConLimites: () => [] }));
jest.mock("./GatewayAdmin", () => () => <div />);
jest.mock("../ui/LocationSelect", () => () => <div />);

import Configuracion from "./Configuracion";
import { fetchJson } from "../../utils/api";
import { fetchAuth } from "../../utils/fetchAuth";

async function renderConfiguracion() {
  const view = render(<Configuracion />);
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  return view;
}

describe("acciones de catálogos en Configuración", () => {
  beforeEach(() => {
    mockIsAuthenticated = true;
    mockUbicaciones = [{ id: 1, nombre: "Invernadero", largo: 10, ancho: 6, altura: 3 }];
    fetchJson.mockResolvedValue([]);
    fetchAuth.mockReset();
  });

  test("muestra una guía clara cuando el sitio todavía no tiene imagen", async () => {
    await renderConfiguracion();

    expect(screen.getByRole("img", { name: "Aún no hay imagen del sitio Invernadero" })).toBeInTheDocument();
    expect(screen.getByText("Cuando agregue una fotografía, aparecerá aquí.")).toBeInTheDocument();
  });

  test("reemplaza la imagen rota por el placeholder del sitio", async () => {
    mockUbicaciones = [{ id: 1, nombre: "Invernadero", largo: 10, ancho: 6, altura: 3, image_path: "/uploads/site.webp" }];
    await renderConfiguracion();
    const image = screen.getByRole("img", { name: "Imagen de Invernadero" });

    fireEvent.error(image);

    expect(screen.getByRole("img", { name: "Aún no hay imagen del sitio Invernadero" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Imagen de Invernadero" })).not.toBeInTheDocument();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("los botones para agregar abren sus formularios dentro de la página", async () => {
    await renderConfiguracion();

    fireEvent.click(screen.getByRole("button", { name: "Agregar ubicación" }));
    expect(screen.getByTestId("form-ubicacion")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Agregar zona" }));
    expect(screen.getByTestId("form-zona")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Tipos de dispositivo" }));
    fireEvent.click(screen.getByRole("button", { name: "Agregar tipo de dispositivo" }));
    expect(screen.getByTestId("form-dispositivo")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Tipos de datos" }));
    fireEvent.click(screen.getByRole("button", { name: "Agregar tipo de dato" }));
    expect(screen.getByTestId("form-dato")).toBeInTheDocument();
  });

  test("muestra cuando no hay tipos de dato y conserva la acción para agregar", async () => {
    await renderConfiguracion();
    fireEvent.click(screen.getByRole("button", { name: "Tipos de datos" }));

    expect(screen.getByRole("status")).toHaveTextContent("No hay tipos de dato registrados");
    expect(screen.getByRole("status")).toHaveTextContent("Use el botón + para agregar el primero.");
    expect(screen.getByRole("button", { name: "Agregar tipo de dato" })).toBeEnabled();
  });

  test("conserva etiquetas de columna por registro para la tabla adaptable de dispositivos", async () => {
    fetchJson.mockImplementation((url) => Promise.resolve(
      url.includes("tipos-dispositivo")
        ? [{ id: 7, nombre: "SEN0193", categoria: "SENSOR", tipo_dato_ids: [] }]
        : [],
    ));
    await renderConfiguracion();
    fireEvent.click(screen.getByRole("button", { name: "Tipos de dispositivo" }));

    const row = screen.getByRole("row", { name: /SEN0193/ });
    expect(row.querySelector('[data-label="ID"]')).toHaveTextContent("7");
    expect(row.querySelector('[data-label="Categoría"]')).toHaveTextContent("Sensor");
    expect(row.querySelector('[data-label="Datos asociados"]')).toHaveTextContent("Sin datos asociados");
    expect(row.querySelector('[data-label="Acciones"]')).toBeInTheDocument();
  });

  test("Gateways aparece solo para la sesión administrativa", async () => {
    mockIsAuthenticated = false;
    await renderConfiguracion();

    expect(screen.queryByRole("button", { name: "Gateways" })).not.toBeInTheDocument();
    expect(screen.queryByText("Nodos vinculados")).not.toBeInTheDocument();
  });

  test("eliminar ubicación pide confirmación en la página y muestra errores en ella", async () => {
    const confirmSpy = jest.spyOn(window, "confirm");
    fetchAuth.mockResolvedValue({
      ok: false,
      json: async () => ({ error: "La ubicación tiene elementos asociados." }),
    });
    await renderConfiguracion();

    fireEvent.click(screen.getByRole("button", { name: "Eliminar Invernadero" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Confirmar eliminación");
    expect(screen.getByRole("dialog")).toHaveTextContent("¿Desea eliminar Invernadero?");
    expect(confirmSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Eliminar" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("La ubicación tiene elementos asociados."));
  });

  test("cancelar evita la eliminación y confirmar ejecuta la acción elegida", async () => {
    fetchAuth.mockResolvedValue({ ok: true });
    await renderConfiguracion();

    fireEvent.click(screen.getByRole("button", { name: "Eliminar Invernadero" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(fetchAuth).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Eliminar Invernadero" }));
    fireEvent.click(screen.getByRole("button", { name: "Eliminar" }));
    await waitFor(() => expect(fetchAuth).toHaveBeenCalledWith("/api/catalogos/ubicaciones/1", { method: "DELETE" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
