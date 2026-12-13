import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import Datos from "./Datos";
import { useLocation } from "../../context/LocationContext";

jest.mock("../../context/LocationContext", () => ({ useLocation: jest.fn() }));

function respuestaJson(datos) {
  return { ok: true, status: 200, json: async () => datos };
}

function prepararApi(lecturas = []) {
  jest.spyOn(global, "fetch").mockImplementation((url) => {
    const ruta = String(url);
    if (ruta.includes("/api/dispositivos")) return Promise.resolve(respuestaJson([
      { id: 1, nombre: "Nodo 1", zona_id: 1 },
      { id: 2, nombre: "Nodo 2", zona_id: 1 },
    ]));
    if (ruta.includes("/api/catalogos/tipos-dato")) return Promise.resolve(respuestaJson([
      { id: 1, nombre: "Temperatura" },
      { id: 2, nombre: "Humedad" },
    ]));
    if (ruta.includes("/api/catalogos/zonas")) return Promise.resolve(respuestaJson([{ id: 1, zona: "Zona 1", ubicacion_id: 1 }]));
    if (ruta.includes("/api/lecturas")) return Promise.resolve(respuestaJson({ datos: lecturas, total_paginas: 1, total: lecturas.length }));
    return Promise.reject(new Error("Solicitud no esperada"));
  });
}

describe("botón para restablecer filtros del historial", () => {
  beforeEach(() => {
    useLocation.mockReturnValue({
      ubicacionId: "1",
      ubicaciones: [{ id: 1, nombre: "Invernadero" }],
      loading: false,
      error: null,
      seleccionarUbicacion: jest.fn(),
      recargarUbicaciones: jest.fn(),
    });
    prepararApi();
  });

  afterEach(() => jest.restoreAllMocks());

  test("oculta el botón después de limpiar el periodo y los demás filtros", async () => {
    render(<Datos />);
    const fechaInicio = await screen.findByRole("textbox", { name: /Fecha y hora inicial/ });
    const fechaFin = screen.getByRole("textbox", { name: /Fecha y hora final/ });
    const inicioPredeterminado = fechaInicio.value;
    const finPredeterminado = fechaFin.value;

    expect(inicioPredeterminado).not.toBe("");
    expect(finPredeterminado).not.toBe("");
    expect(screen.getByRole("button", { name: "Limpiar filtros" })).toBeInTheDocument();

    fireEvent.change(fechaInicio, { target: { value: "01/12/2026 08:30" } });
    expect(await screen.findByRole("button", { name: "Limpiar filtros" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Limpiar filtros" })).not.toBeInTheDocument());
    expect(fechaInicio).toHaveValue("");
    expect(fechaFin).toHaveValue("");
    await waitFor(() => {
      const consultaSinFechas = global.fetch.mock.calls.some(([url]) => {
        const consulta = String(url);
        return consulta.includes("/api/lecturas?") && !consulta.includes("fecha_inicio=") && !consulta.includes("fecha_fin=");
      });
      expect(consultaSinFechas).toBe(true);
    });

    fireEvent.change(fechaInicio, { target: { value: "02/12/2026 09:15" } });
    expect(await screen.findByRole("button", { name: "Limpiar filtros" })).toBeInTheDocument();
  });

  test("mantiene el botón visible si se filtra por nodo y después de restaurarlo", async () => {
    render(<Datos />);
    const nodo = await screen.findByRole("button", { name: "Nodo: Todos los nodos" });
    fireEvent.click(nodo);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Nodo 1" }));
    expect(await screen.findByRole("button", { name: "Limpiar filtros" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }));

    await waitFor(() => expect(screen.queryByRole("button", { name: "Limpiar filtros" })).not.toBeInTheDocument());
    expect(await screen.findByRole("button", { name: "Nodo: Todos los nodos" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /Fecha y hora inicial/ })).toHaveValue("");
    expect(screen.getByRole("textbox", { name: /Fecha y hora final/ })).toHaveValue("");
  });

  test("quitar todos los tipos de dato produce una consulta sin resultados y se puede revertir", async () => {
    render(<Datos />);
    fireEvent.click(await screen.findByRole("button", { name: "Tipo de dato: Todos los tipos" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Todos los tipos/ }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Tipo de dato: Ninguno seleccionado" })).toBeInTheDocument();
      expect(global.fetch.mock.calls.some(([url]) => String(url).includes("tipo_dato_id=-1"))).toBe(true);
    });

    fireEvent.click(screen.getByRole("checkbox", { name: /Todos los tipos/ }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Tipo de dato: Todos los tipos" })).toBeInTheDocument();
      expect(global.fetch.mock.calls.some(([url]) => String(url).includes("/api/lecturas?") && !String(url).includes("tipo_dato_id="))).toBe(true);
    });
  });

  test("la tabla de lecturas conserva nodo, sensor, medición y fecha completa en su estructura móvil", async () => {
    prepararApi([{
      id: 42,
      dispositivo: "Nodo 4",
      sensor: "SEN0193",
      sensor_id: 6,
      tipo_dato: "Humedad del sustrato",
      dato: 36.73,
      unidad: "%",
      zona: "Zona demo D",
      created_at: "2026-12-08T13:15:00.000Z",
    }]);
    render(<Datos />);

    const row = await screen.findByText("Nodo 4").then((node) => node.closest("tr"));
    expect(row.querySelector('[data-label="Sensor"]')).toHaveTextContent("SEN0193");
    expect(row.querySelector('[data-label="Medición"]')).toHaveTextContent("Humedad del sustrato");
    expect(row.querySelector('[data-label="Medición"]')).toHaveTextContent("36.73 %");
    expect(row.querySelector('[data-label="Fecha y hora"]')).toHaveTextContent("dic");
    expect(row.querySelector('[data-label="Fecha y hora"]')).toHaveTextContent("05:15");
    expect(row.querySelector(".reading-zone")).toHaveClass("d-none");
    expect(row.querySelector(".reading-source-detail")).not.toBeInTheDocument();
  });

  test("redondea los valores del historial a dos decimales sin perder valores pequeños", async () => {
    prepararApi([
      { id: 71, dispositivo: "Nodo 1", sensor: "SEN0193", tipo_dato: "Humedad del sustrato", dato: 0.493056, unidad: "%", zona: "Zona 1", created_at: "2026-12-08T13:15:00.000Z" },
      { id: 72, dispositivo: "Nodo 1", sensor: "SEN0193", tipo_dato: "Humedad del sustrato", dato: 0.00720461, unidad: "%", zona: "Zona 1", created_at: "2026-12-08T13:16:00.000Z" },
    ]);
    render(<Datos />);

    expect(await screen.findByText("0.49 %")).toBeInTheDocument();
    expect(screen.getByText("0.01 %")).toBeInTheDocument();
  });
});
