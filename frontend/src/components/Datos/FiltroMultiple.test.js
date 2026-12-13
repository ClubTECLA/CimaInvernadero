import React, { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import FiltroMultiple from "./FiltroMultiple";

function FiltroControlado() {
  const [seleccionados, setSeleccionados] = useState([]);
  return (
    <FiltroMultiple
      id="tipo_dato"
      etiqueta="Tipo de dato"
      etiquetaTodos="Todos los tipos"
      opciones={[{ id: 1, nombre: "Temperatura" }, { id: 2, nombre: "Humedad" }]}
      seleccionados={seleccionados}
      onChange={setSeleccionados}
    />
  );
}

describe("FiltroMultiple: selección de todas las opciones", () => {
  it("al volver a pulsar Todos los tipos, desmarca todo y permite activarlo de nuevo", () => {
    render(<FiltroControlado />);

    fireEvent.click(screen.getByRole("button", { name: "Tipo de dato: Todos los tipos" }));
    const todos = screen.getByRole("checkbox", { name: /Todos los tipos/ });
    expect(todos).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Temperatura" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Humedad" })).toBeChecked();

    fireEvent.click(todos);
    expect(screen.getByRole("button", { name: "Tipo de dato: Ninguno seleccionado" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Todos los tipos/ })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Temperatura" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Humedad" })).not.toBeChecked();

    fireEvent.click(screen.getByRole("checkbox", { name: /Todos los tipos/ }));
    expect(screen.getByRole("button", { name: "Tipo de dato: Todos los tipos" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Temperatura" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Humedad" })).toBeChecked();
  });

  it("permite desmarcar la única opción seleccionada", () => {
    render(<FiltroControlado />);

    fireEvent.click(screen.getByRole("button", { name: "Tipo de dato: Todos los tipos" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Todos los tipos/ }));

    const temperatura = screen.getByRole("checkbox", { name: "Temperatura" });
    fireEvent.click(temperatura);
    expect(temperatura).toBeChecked();

    fireEvent.click(temperatura);
    expect(screen.getByRole("button", { name: "Tipo de dato: Ninguno seleccionado" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Temperatura" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Humedad" })).not.toBeChecked();
  });
});
