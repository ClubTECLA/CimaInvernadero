import { act, render, screen } from "@testing-library/react";
import ConfigSyncStatus, { AVISO_APLICADO_MS, ConfigSyncBadge } from "./ConfigSyncStatus";
import { cambioPendiente } from "../../utils/configSync";

const cambioSensor = { nodo_id: 4, sensor_id: 8, campo: "estado_sensor", antes: "OPERATIVO", despues: "EN MANTENIMIENTO",
  texto: "Sensor sen0193-4: Operativo → En mantenimiento" };
const reciente = () => new Date(Date.now() - 30000).toISOString();

const pendiente = (extra = {}) => ({
  resumen: "PENDIENTE_GATEWAY", gateway_nombre: "Gate Inv",
  gateway: { estado: "OUT_OF_DATE", ultimo_contacto_at: reciente(), pendientes: [cambioSensor], ...extra },
  nodo: { estado: "OUT_OF_DATE", pendientes: [cambioSensor] },
});
const alDia = { resumen: "AL_DIA", gateway: { estado: "CURRENT", confirmado_at: reciente(), pendientes: [] }, nodo: { estado: "CURRENT", pendientes: [] } };

test("muestra qué cambio espera al gateway y no pide confirmación al nodo", () => {
  render(<ConfigSyncStatus sync={pendiente()} nombresSensores={{ 8: "Sustrato A3" }} />);
  expect(screen.getByRole("status")).toHaveTextContent("Pendiente: esperando al gateway");
  expect(screen.getByText("Esperando al gateway")).toBeInTheDocument();
  expect(screen.getByText(/descarga la configuración en menos de un minuto/)).toBeInTheDocument();
  expect(screen.queryByText(/Esperando al nodo/)).not.toBeInTheDocument();
  expect(screen.getByText("Sensor sen0193-4: Operativo → En mantenimiento (Sustrato A3)")).toBeInTheDocument();
});

test("avisa cuando el gateway lleva tiempo sin conectarse", () => {
  render(<ConfigSyncStatus sync={pendiente({ ultimo_contacto_at: "2026-12-13 17:26:36" })} />);
  expect(screen.getByText(/El gateway no se conecta desde .*Se aplicará cuando vuelva a conectarse/)).toBeInTheDocument();
});

test("al día no muestra nada", () => {
  const { container } = render(<ConfigSyncStatus sync={alDia} />);
  expect(container).toBeEmptyDOMElement();
});

test("al completarse muestra el aviso unos segundos y luego lo oculta", () => {
  jest.useFakeTimers();
  try {
    const { rerender, container } = render(<ConfigSyncStatus sync={pendiente()} />);
    rerender(<ConfigSyncStatus sync={alDia} />);
    expect(screen.getByRole("status")).toHaveTextContent("Aplicado por el gateway");
    act(() => { jest.advanceTimersByTime(AVISO_APLICADO_MS + 10); });
    expect(container).toBeEmptyDOMElement();
  } finally {
    jest.useRealTimers();
  }
});

test("la insignia compacta resume el paso pendiente", () => {
  render(<ConfigSyncBadge sync={pendiente()} />);
  expect(screen.getByText("Pendiente: gateway")).toHaveAttribute("title", "1 cambio(s) sin confirmar");
});

test("cambioPendiente devuelve el estado confirmado y el solicitado", () => {
  const nodos = [{ resumen: "PENDIENTE_GATEWAY", nodo: { pendientes: [] },
    gateway: { pendientes: [{ campo: "estado_nodo", sensor_id: null, antes: "OPERATIVO", despues: "INACTIVO" }] } }];
  expect(cambioPendiente(nodos, "estado_nodo")).toMatchObject({ antes: "OPERATIVO", despues: "INACTIVO", esperando: "gateway" });
  expect(cambioPendiente([{ ...nodos[0], resumen: "AL_DIA" }], "estado_nodo")).toBeNull();
});
