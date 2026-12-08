import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import ZonasForm from "./ZonasForm";

jest.mock("react-bootstrap/Modal", () => {
  const Modal = ({ show, children }) => (show ? <div role="dialog">{children}</div> : null);
  Modal.Header = ({ children }) => <div>{children}</div>;
  Modal.Title = ({ children }) => <h2>{children}</h2>;
  Modal.Body = ({ children }) => <div>{children}</div>;
  Modal.Footer = ({ children }) => <div>{children}</div>;
  return Modal;
});
jest.mock("../../utils/fetchAuth", () => ({ fetchAuth: jest.fn() }));
jest.mock("../../utils/api", () => ({ API_URL: "", getAssetUrl: () => "" }));
jest.mock("./ZoneBoundsEditor", () => () => <div data-testid="zone-bounds-editor" />);

describe("ZonasForm: límites traslapados", () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = jest.fn();
  });

  test("mantiene disponible Cancelar y bloquea Guardar hasta corregir el traslape", async () => {
    const onHide = jest.fn();
    render(
      <ZonasForm
        show
        onHide={onHide}
        onGuardado={jest.fn()}
        componente={{ id: 5, zona: "Zona 5", largo_inicio: 1, largo_fin: 4, ancho_inicio: 1, ancho_fin: 4 }}
        zonas={[
          { id: 2, zona: "Zona 2", largo_inicio: 3, largo_fin: 5, ancho_inicio: 2, ancho_fin: 4 },
        ]}
        ubicacion={{ id: 1, largo: 10, ancho: 6, altura: 3 }}
      />,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(/se traslapan con "Zona 2"/i);
    const cancel = screen.getByRole("button", { name: "Cancelar" });
    expect(cancel).toBeEnabled();
    expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled();

    fireEvent.click(cancel);
    expect(onHide).toHaveBeenCalledTimes(1);
  });

  test("muestra el número asignado como solo lectura al editar la zona", () => {
    render(
      <ZonasForm
        show
        onHide={jest.fn()}
        onGuardado={jest.fn()}
        componente={{ id: 5, numero: 4, zona: "Pasillo central", largo_inicio: 1, largo_fin: 4, ancho_inicio: 1, ancho_fin: 4 }}
        zonas={[]}
        ubicacion={{ id: 1, largo: 10, ancho: 6, altura: 3 }}
      />,
    );

    expect(screen.getByText("Número")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.queryByLabelText("Número *")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Nombre de zona *")).toHaveValue("Pasillo central");
  });

  test("informa el número automático sin permitir editarlo", () => {
    render(
      <ZonasForm
        show
        onHide={jest.fn()}
        onGuardado={jest.fn()}
        zonas={[{ id: 1, numero: 1, zona: "Norte" }, { id: 2, numero: 2, zona: "Sur" }]}
        ubicacion={{ id: 1, largo: 10, ancho: 6, altura: 3 }}
      />,
    );

    expect(screen.getByText("Siguiente")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.queryByLabelText("Número *")).not.toBeInTheDocument();
  });

  test("presenta juntos el plano y las medidas, sin cambiar de modo", () => {
    render(
      <ZonasForm
        show
        onHide={jest.fn()}
        onGuardado={jest.fn()}
        zonas={[]}
        ubicacion={{ id: 1, largo: 10, ancho: 6, altura: 3 }}
      />,
    );

    expect(screen.getByTestId("zone-bounds-editor")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Dibujar en el plano" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Escribir medidas" })).not.toBeInTheDocument();
  });
});
