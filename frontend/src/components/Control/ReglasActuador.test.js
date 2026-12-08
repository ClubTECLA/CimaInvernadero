import { render, screen } from "@testing-library/react";
import ReglasActuador from "./ReglasActuador";

test("distingue una regla habilitada de su ejecución pausada por estado del nodo", () => {
  render(
    <ReglasActuador
      nodo={{ id: 2, nombre: "Nodo 1", estado: "FALLANDO" }}
      actuador={{ id: 9, nombre: "Riego", tipo: "Riego", estado: "OPERATIVO", control_automatico_activo: true }}
      sensores={[{ id: 1, tipo_id: 2, tipo: "DHT22", estado: "OPERATIVO" }]}
      tiposDispositivo={[{ id: 2, tipo_dato_ids: [3] }]}
      tiposDato={[{ id: 3, nombre: "Humedad", unidad: "%" }]}
      reglasIniciales={[{ id: 11, sensor_id: 1, tipo_dato_id: 3, valor_minimo: 30, valor_maximo: 50, modo: "ACTIVAR_DEBAJO" }]}
      isAuthenticated
      onSaved={jest.fn()}
    />,
  );

  expect(screen.getByText("Regla habilitada; ejecución pausada")).toBeInTheDocument();
  expect(screen.getByText("Tarea pausada por estado del nodo")).toBeInTheDocument();
  expect(screen.getByRole("switch", { name: "Pausar tarea automática de Riego" })).toBeChecked();
});
