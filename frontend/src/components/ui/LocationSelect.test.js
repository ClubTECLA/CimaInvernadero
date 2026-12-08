import { fireEvent, render, screen } from "@testing-library/react";
import LocationSelect from "./LocationSelect";

const mockSeleccionarUbicacion = jest.fn();
jest.mock("../../context/LocationContext", () => ({
  useLocation: () => ({
    ubicaciones: [
      { id: 1, nombre: "Invernadero" },
      { id: 2, nombre: "Vivero" },
    ],
    ubicacionId: 1,
    loading: false,
    error: null,
    seleccionarUbicacion: mockSeleccionarUbicacion,
    recargarUbicaciones: jest.fn(),
  }),
}));

describe("LocationSelect", () => {
  beforeEach(() => mockSeleccionarUbicacion.mockClear());

  it("renderiza un único control etiquetado con sus opciones", () => {
    render(<LocationSelect id="location" />);

    const select = screen.getByLabelText("Ubicación");
    expect(select).toBeInTheDocument();
    expect(select).toHaveValue("1");
    expect(screen.getAllByRole("option")).toHaveLength(2);
    expect(select.parentElement).toHaveClass("location-select-input");
  });

  it("conserva el cambio de ubicación y sincroniza el contexto", () => {
    const onChange = jest.fn();
    render(<LocationSelect id="location" onChange={onChange} />);

    fireEvent.change(screen.getByLabelText("Ubicación"), { target: { value: "2" } });

    expect(mockSeleccionarUbicacion).toHaveBeenCalledWith("2");
    expect(onChange).toHaveBeenCalledWith("2");
  });

  it("bloquea el selector cuando solo hay una ubicación", () => {
    render(<LocationSelect id="location" ubicacionesOverride={[{ id: 1, nombre: "Invernadero" }]} />);

    expect(screen.getByLabelText("Ubicación")).toBeDisabled();
  });

  it("permite abrir el selector de forma consistente cuando hay varias ubicaciones", () => {
    render(<LocationSelect id="location" />);

    expect(screen.getByLabelText("Ubicación")).toBeEnabled();
  });
});
