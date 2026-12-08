import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import Login from "./Login";

const mockLogin = jest.fn();
const mockNavigate = jest.fn();
const mockUseLocation = jest.fn();

jest.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ login: mockLogin }),
}));

jest.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => mockUseLocation(),
}), { virtual: true });

beforeEach(() => {
  mockLogin.mockReset();
  mockNavigate.mockReset();
  mockUseLocation.mockReturnValue({ state: null });
});

afterEach(() => jest.restoreAllMocks());

test("permite mostrar y ocultar la contraseña sin borrar el valor", () => {
  render(<Login />);
  const password = screen.getByLabelText("Contraseña");

  fireEvent.change(password, { target: { value: "clave-de-prueba" } });
  expect(password).toHaveAttribute("type", "password");

  fireEvent.click(screen.getByRole("button", { name: "Mostrar contraseña" }));
  expect(password).toHaveAttribute("type", "text");
  expect(password).toHaveValue("clave-de-prueba");

  fireEvent.click(screen.getByRole("button", { name: "Ocultar contraseña" }));
  expect(password).toHaveAttribute("type", "password");
  expect(password).toHaveValue("clave-de-prueba");
});

test("regresa a la ruta protegida después de iniciar sesión", async () => {
  mockUseLocation.mockReturnValue({
    state: { from: { pathname: "/configuracion", search: "?tab=alertas", hash: "#correo" } },
  });
  jest.spyOn(global, "fetch").mockResolvedValue({
    ok: true,
    json: async () => ({ token: "jwt-de-prueba" }),
  });
  render(<Login />);

  fireEvent.change(screen.getByLabelText("Usuario"), { target: { value: "admin" } });
  fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "clave" } });
  fireEvent.click(screen.getByRole("button", { name: "Entrar" }));

  await waitFor(() => expect(mockLogin).toHaveBeenCalledWith("jwt-de-prueba"));
  expect(mockNavigate).toHaveBeenCalledWith("/configuracion?tab=alertas#correo", { replace: true });
});
