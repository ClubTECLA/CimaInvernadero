import { render, screen } from "@testing-library/react";
import ConfigSyncStatus, { ConfigSyncBadge } from "./ConfigSyncStatus";

const cambioSensor = { nodo_id: 4, sensor_id: 8, campo: "estado_sensor", antes: "OPERATIVO", despues: "EN MANTENIMIENTO",
  texto: "Sensor sen0193-4: Operativo → En mantenimiento" };

test("muestra qué cambio espera al gateway", () => {
  render(<ConfigSyncStatus sync={{
    resumen: "PENDIENTE_GATEWAY", gateway_nombre: "Gate Inv",
    gateway: { estado: "OUT_OF_DATE", confirmado_at: "2026-12-13 13:20:00", pendientes: [cambioSensor] },
    nodo: { estado: "OUT_OF_DATE", pendientes: [cambioSensor] },
  }} nombresSensores={{ 8: "Sustrato A3" }} />);
  expect(screen.getByRole("status")).toHaveTextContent("Pendiente: falta que el gateway la reciba");
  expect(screen.getByText("Esperando al gateway")).toBeInTheDocument();
  expect(screen.getByText("Esperando al nodo")).toBeInTheDocument();
  expect(screen.getByText("Sensor sen0193-4: Operativo → En mantenimiento (Sustrato A3)")).toBeInTheDocument();
});

test("separa la recepción del gateway de la aplicación por el nodo", () => {
  render(<ConfigSyncStatus sync={{
    resumen: "PENDIENTE_NODO",
    gateway: { estado: "CURRENT", confirmado_at: "2026-12-13 13:25:59", pendientes: [] },
    nodo: { estado: "OUT_OF_DATE", proxima_consulta_estimada_at: "2026-12-13 13:35:00", pendientes: [cambioSensor] },
  }} />);
  expect(screen.getByText("Recibido por el gateway")).toBeInTheDocument();
  expect(screen.getByText("Esperando al nodo")).toBeInTheDocument();
  expect(screen.getByText(/próxima consulta estimada/)).toBeInTheDocument();
});

test("avisa cuando solo cambiaron otros nodos del gateway", () => {
  render(<ConfigSyncStatus sync={{
    resumen: "PENDIENTE_NODO",
    gateway: { estado: "CURRENT", pendientes: [] },
    nodo: { estado: "OUT_OF_DATE", pendientes: [], solo_otros_nodos: true },
  }} />);
  expect(screen.getByText(/cambió la configuración de otro nodo/)).toBeInTheDocument();
});

test("al día no muestra lista de pendientes", () => {
  render(<ConfigSyncStatus sync={{ resumen: "AL_DIA", gateway: { estado: "CURRENT", pendientes: [] }, nodo: { estado: "CURRENT", pendientes: [] } }} />);
  expect(screen.getByText("Aplicado por el nodo")).toBeInTheDocument();
  expect(screen.queryByText("Qué está pendiente")).not.toBeInTheDocument();
});

test("la insignia compacta resume el paso pendiente", () => {
  render(<ConfigSyncBadge sync={{ resumen: "PENDIENTE_NODO", nodo: { pendientes: [cambioSensor] } }} />);
  expect(screen.getByText("Pendiente: nodo")).toHaveAttribute("title", "1 cambio(s) sin confirmar");
});

test("cambioPendiente devuelve el estado confirmado y el solicitado", () => {
  const { cambioPendiente } = require("../../utils/configSync");
  const nodos = [{ resumen: "PENDIENTE_NODO", gateway: { pendientes: [] },
    nodo: { pendientes: [{ campo: "estado_nodo", sensor_id: null, antes: "OPERATIVO", despues: "INACTIVO" }] } }];
  expect(cambioPendiente(nodos, "estado_nodo")).toMatchObject({ antes: "OPERATIVO", despues: "INACTIVO", esperando: "nodo" });
  expect(cambioPendiente([{ ...nodos[0], resumen: "AL_DIA" }], "estado_nodo")).toBeNull();
});
