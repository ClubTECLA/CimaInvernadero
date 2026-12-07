import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import Dispositivos from "./Dispositivos";
import { useAuth } from "../../context/AuthContext";
import { useLocation } from "../../context/LocationContext";
import { fetchJson } from "../../utils/api";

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

  afterEach(() => jest.clearAllMocks());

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
});
