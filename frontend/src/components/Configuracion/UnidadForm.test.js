import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import UnidadForm from "./UnidadForm";
import { fetchAuth } from "../../utils/fetchAuth";

jest.mock("../../utils/fetchAuth", () => ({ fetchAuth: jest.fn() }));
jest.mock("react-bootstrap/Modal", () => {
  const Modal = ({ show, children }) => show ? <div role="dialog">{children}</div> : null;
  Modal.Header = ({ children }) => <div>{children}</div>;
  Modal.Title = ({ children }) => <h2>{children}</h2>;
  Modal.Body = ({ children }) => <div>{children}</div>;
  Modal.Footer = ({ children }) => <div>{children}</div>;
  return Modal;
});

describe("UnidadForm icon selection", () => {
  beforeEach(() => fetchAuth.mockReset());

  test("offers the icon library and saves the selected icon with the type", async () => {
    fetchAuth.mockResolvedValue({ ok: true });
    render(<UnidadForm show onHide={jest.fn()} onGuardado={jest.fn()} componente={null} />);

    fireEvent.change(screen.getByPlaceholderText("Ej: Temperatura"), { target: { value: "Calidad del aire" } });
    fireEvent.change(screen.getByPlaceholderText("Ej: Cº"), { target: { value: "ppm" } });
    fireEvent.click(screen.getByRole("button", { name: "CO₂" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(fetchAuth).toHaveBeenCalled());
    expect(JSON.parse(fetchAuth.mock.calls[0][1].body)).toEqual({ nombre: "Calidad del aire", unidad: "ppm", icono: "cloud" });
  });

  test("keeps automatic icon selection for legacy types without a saved icon", () => {
    render(<UnidadForm show onHide={jest.fn()} onGuardado={jest.fn()} componente={{ id: 3, nombre: "Humedad", unidad: "%" }} />);
    expect(screen.getByRole("button", { name: "Automático" })).toHaveAttribute("aria-pressed", "true");
  });
});
