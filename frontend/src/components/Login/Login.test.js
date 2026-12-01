import { fireEvent, render, screen } from "@testing-library/react";
import Login from "./Login";

jest.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ login: jest.fn() }),
}));

jest.mock("react-router-dom", () => ({
  useNavigate: () => jest.fn(),
}), { virtual: true });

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
