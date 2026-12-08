import { fireEvent, render, screen } from "@testing-library/react";
import TiposForm from "./TiposForm";
import { fetchJson } from "../../utils/api";

jest.mock("../../utils/api", () => ({
  API_URL: "",
  fetchJson: jest.fn(),
}));
jest.mock("../../utils/fetchAuth", () => ({ fetchAuth: jest.fn() }));
jest.mock("react-bootstrap/Modal", () => {
  const Modal = ({ show, children }) => show ? <div role="dialog">{children}</div> : null;
  Modal.Header = ({ children }) => <div>{children}</div>;
  Modal.Title = ({ children }) => <h2>{children}</h2>;
  Modal.Body = ({ children }) => <div>{children}</div>;
  Modal.Footer = ({ children }) => <div>{children}</div>;
  return Modal;
});

test("explica que el registro crea un tipo reutilizable y adapta las variables a sensores", async () => {
  fetchJson.mockResolvedValue([
    { id: 1, nombre: "Temperatura", unidad: "°C" },
    { id: 2, nombre: "Humedad", unidad: "%" },
  ]);

  render(<TiposForm show onHide={jest.fn()} onGuardado={jest.fn()} componente={null} />);

  expect(await screen.findByRole("heading", { name: "Registrar tipo de sensor" })).toBeInTheDocument();
  expect(screen.getByText(/Cree un tipo reutilizable del catálogo/)).toBeInTheDocument();
  expect(screen.getByText("Variables que puede medir *")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("checkbox", { name: "Temperatura (°C)" }));
  expect(screen.getByText("1 seleccionada")).toBeInTheDocument();
  expect(screen.getByText("Humedad")).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Tipo de componente *"), { target: { value: "ACTUADOR" } });
  expect(screen.getByRole("heading", { name: "Registrar tipo de actuador" })).toBeInTheDocument();
  expect(screen.queryByText("Variables que puede medir *")).not.toBeInTheDocument();
  expect(screen.getByText(/Un actuador ejecuta acciones/)).toBeInTheDocument();
});
