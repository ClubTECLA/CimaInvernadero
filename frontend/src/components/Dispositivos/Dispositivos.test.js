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
      tipo_alimentacion: "CORRIENTE_DIRECTA",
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
    expect(screen.getByText("1 / 3")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Página siguiente de nodos" }));
    await waitFor(() => expect(screen.getByText("2 / 3")).toBeInTheDocument());
    expect(within(list).getByRole("group", { name: "Nodo 6" })).toBeInTheDocument();
    expect(within(list).getByRole("group", { name: "Nodo 10" })).toBeInTheDocument();
    expect(within(list).queryByRole("group", { name: "Nodo 5" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Página siguiente de nodos" }));
    await waitFor(() => expect(screen.getByText("3 / 3")).toBeInTheDocument());
    expect(within(list).getAllByRole("group")).toHaveLength(2);
    expect(within(list).getByRole("group", { name: "Nodo 12" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Página siguiente de nodos" })).toBeDisabled();
  });
});
