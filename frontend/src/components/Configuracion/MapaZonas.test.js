import React from "react";
import { render, screen } from "@testing-library/react";
import MapaZonas from "./MapaZonas";

jest.mock("../../utils/api", () => ({ getAssetUrl: (path) => path || "" }));

test("muestra el número de zona en el plano sin duplicar su nombre", () => {
  render(
    <MapaZonas
      zonas={[
        { id: 1, numero: 1, zona: "Zona de cultivo", largo_inicio: 0, largo_fin: 4, ancho_inicio: 0, ancho_fin: 3 },
      ]}
      seleccionadaId={null}
      onSeleccionar={jest.fn()}
      dimensiones={{ largo: 10, ancho: 6 }}
    />,
  );

  expect(screen.getByRole("button", { name: /Zona 1, Zona de cultivo/ })).toBeInTheDocument();
  expect(screen.getByText("1", { selector: ".zone-map-number" })).toBeInTheDocument();
  expect(screen.queryByText("Zona de cultivo")).not.toBeInTheDocument();
});
