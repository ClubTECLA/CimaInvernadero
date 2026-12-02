import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import GatewayAdmin from "./GatewayAdmin";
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

    fireEvent.click(screen.getByRole("button", { name: "Actualizar" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(screen.getByRole("option", { name: "No hay gateways activos" })).toBeInTheDocument();
    expect(screen.getByText("Registrar un gateway").closest("details")).toHaveAttribute("open");
  });

  test("no confunde una respuesta 200 sin JSON con una lista vacía", async () => {
    prepararApiGateway({ ok: true, status: 200, json: async () => null });
    render(<GatewayAdmin />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "El servidor devolvió una respuesta vacía o no válida. Actualice e inténtelo de nuevo.",
    );
    expect(screen.getByRole("option", { name: "No fue posible cargar los gateways" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "No hay gateways activos" })).not.toBeInTheDocument();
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
});