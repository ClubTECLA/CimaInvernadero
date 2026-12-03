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
jest.mock("./ZoneBoundsEditor", () => () => <div />);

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
});
