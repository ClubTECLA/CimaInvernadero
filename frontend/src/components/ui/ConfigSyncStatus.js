import { useEffect, useRef, useState } from "react";
import { mostrarFecha } from "../../utils/dispositivoFormatters";
import { parsearFechaHora } from "../../utils/fechaHora";

// Tras completarse, el aviso de "aplicado" se muestra unos segundos y luego desaparece.
export const AVISO_APLICADO_MS = 8000;

// Si el gateway no reporta en este tiempo, se avisa que los cambios esperarán a que vuelva.
export const GATEWAY_SIN_CONTACTO_MS = 5 * 60 * 1000;

const RESUMEN = {
  AL_DIA: { texto: "Aplicado por el gateway", corto: "Al día", clase: "is-current" },
  PENDIENTE_GATEWAY: { texto: "Pendiente: esperando al gateway", corto: "Pendiente: gateway", clase: "is-pending" },
  // Reservado para actuadores, que sí necesitan que el nodo confirme el nuevo comportamiento.
  PENDIENTE_NODO: { texto: "Pendiente: esperando al nodo", corto: "Pendiente: nodo", clase: "is-pending" },
};

function etiquetaCambio(change, nombresSensores) {
  const nombre = change?.sensor_id ? nombresSensores?.[change.sensor_id] : null;
  return nombre ? `${change.texto} (${nombre})` : change?.texto;
}

export function gatewaySinContacto(sync, ahora = Date.now()) {
  const contacto = parsearFechaHora(sync?.gateway?.ultimo_contacto_at);
  return !contacto || ahora - contacto.getTime() > GATEWAY_SIN_CONTACTO_MS;
}

function detalleGateway(sync) {
  const gateway = sync?.gateway;
  if (gateway?.estado === "CURRENT") {
    return gateway.confirmado_at ? `Confirmó ${mostrarFecha(gateway.confirmado_at)}` : "Confirmado";
  }
  if (gatewaySinContacto(sync)) {
    return gateway?.ultimo_contacto_at
      ? `El gateway no se conecta desde ${mostrarFecha(gateway.ultimo_contacto_at)}. Se aplicará cuando vuelva a conectarse.`
      : "El gateway aún no se ha conectado. Se aplicará cuando se conecte.";
  }
  return "El gateway está en línea; descarga la configuración en menos de un minuto.";
}

/** Línea compacta para tarjetas y listas. */
export function ConfigSyncBadge({ sync }) {
  if (!sync) return null;
  const info = RESUMEN[sync.resumen] || RESUMEN.PENDIENTE_GATEWAY;
  const total = (sync.gateway?.pendientes || []).length;
  return (
    <span className={`config-sync-badge ${info.clase}`} title={total ? `${total} cambio(s) sin confirmar` : info.texto}>
      {info.corto}
    </span>
  );
}

function resumenPendientes(pendientes) {
  if (!Array.isArray(pendientes)) return "";
  if (pendientes.length === 1) return "1 cambio";
  return pendientes.length ? `${pendientes.length} cambios` : "";
}

/**
 * Línea compacta con los colores del tema: punto ámbar "Pendiente · esperando al gateway" y,
 * al tocarla, qué cambió. Solo aparece mientras hay algo pendiente y, unos segundos, al aplicarse.
 */
export default function ConfigSyncStatus({ sync, nombresSensores, titulo = "Confirmación de la configuración" }) {
  const resumen = sync?.resumen;
  const anterior = useRef(resumen);
  const [recienAplicado, setRecienAplicado] = useState(false);
  useEffect(() => {
    const previo = anterior.current;
    anterior.current = resumen;
    if (resumen === "AL_DIA" && previo && previo !== "AL_DIA") {
      setRecienAplicado(true);
      const timer = setTimeout(() => setRecienAplicado(false), AVISO_APLICADO_MS);
      return () => clearTimeout(timer);
    }
    if (resumen !== "AL_DIA") setRecienAplicado(false);
    return undefined;
  }, [resumen]);
  if (!sync) return null;
  if (resumen === "AL_DIA") {
    if (!recienAplicado) return null;
    return (
      <div className="config-sync is-current" aria-label={titulo}>
        <span className="config-sync-line" role="status"><span className="config-sync-dot" aria-hidden="true" />{RESUMEN.AL_DIA.texto}</span>
      </div>
    );
  }
  const info = RESUMEN[sync.resumen] || RESUMEN.PENDIENTE_GATEWAY;
  const pendientes = sync.gateway?.pendientes;
  const sinContacto = gatewaySinContacto(sync);
  const contexto = [resumenPendientes(pendientes), sinContacto ? "gateway sin conexión" : ""].filter(Boolean).join(" · ");
  return (
    <details className={`config-sync ${info.clase}${sinContacto ? " is-offline" : ""}`} aria-label={titulo}>
      <summary className="config-sync-line">
        <span className="config-sync-dot" aria-hidden="true" />
        <span role="status">{info.texto}</span>
        {contexto && <span className="config-sync-context">{contexto}</span>}
      </summary>
      <div className="config-sync-body">
        {pendientes === null || pendientes === undefined ? (
          <p>No se puede detallar: el gateway confirmó por última vez antes de que existiera este registro de cambios.</p>
        ) : pendientes.length ? (
          <ul>{pendientes.map((change, index) => <li key={`${change.campo}-${change.sensor_id || "nodo"}-${index}`}>{etiquetaCambio(change, nombresSensores)}</li>)}</ul>
        ) : (
          <p>Sin cambios propios de este nodo; el gateway aún no descarga la versión actual.</p>
        )}
        <p className="config-sync-detail">{sync.gateway_nombre ? `${sync.gateway_nombre}: ` : ""}{detalleGateway(sync)}</p>
        {sync.cambio_detectado_at && <p className="config-sync-detail">Guardado en Monitorin {mostrarFecha(sync.cambio_detectado_at)}.</p>}
      </div>
    </details>
  );
}
