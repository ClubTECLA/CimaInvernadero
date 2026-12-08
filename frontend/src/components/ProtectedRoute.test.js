import { render, screen } from "@testing-library/react";
import ProtectedRoute from "./ProtectedRoute";
import { useAuth } from "../context/AuthContext";

const mockUseLocation = jest.fn();
const mockNavigate = jest.fn();

jest.mock("react-router-dom", () => ({
  Navigate: (props) => {
    mockNavigate(props);
    return null;
  },
  useLocation: () => mockUseLocation(),
}), { virtual: true });
jest.mock("../context/AuthContext", () => ({ useAuth: jest.fn() }));

function renderRoute(authState) {
  useAuth.mockReturnValue(authState);
  mockUseLocation.mockReturnValue({ pathname: "/configuracion", search: "?tab=alertas", hash: "" });
  mockNavigate.mockClear();
  return render(<ProtectedRoute><h1>Configuración privada</h1></ProtectedRoute>);
}

test("redirige a inicio de sesión y conserva la ruta solicitada", () => {
  renderRoute({ isAuthenticated: false, isCheckingSession: false });

  expect(mockNavigate).toHaveBeenCalledWith(expect.objectContaining({
    to: "/login",
    replace: true,
    state: { from: { pathname: "/configuracion", search: "?tab=alertas", hash: "" } },
  }));
  expect(screen.queryByRole("heading", { name: "Configuración privada" })).not.toBeInTheDocument();
});

test("espera la validación del servidor antes de decidir si redirige", () => {
  renderRoute({ isAuthenticated: false, isCheckingSession: true });

  expect(screen.getByRole("status")).toHaveTextContent("Verificando sesión");
  expect(mockNavigate).not.toHaveBeenCalled();
});

test("muestra Configuración solo con una sesión validada", () => {
  renderRoute({ isAuthenticated: true, isCheckingSession: false });

  expect(screen.getByRole("heading", { name: "Configuración privada" })).toBeInTheDocument();
});
