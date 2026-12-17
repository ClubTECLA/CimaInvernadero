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

/** Indicador: guardado en Monitorin → recibido y aplicado por el gateway. */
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
  // Con todo al día no hay nada que mostrar, salvo un aviso breve justo después de completarse.
  if (resumen === "AL_DIA" && !recienAplicado) return null;
  const info = RESUMEN[sync.resumen] || RESUMEN.PENDIENTE_GATEWAY;
  const listo = sync.gateway?.estado === "CURRENT";
  const pendientes = listo ? [] : sync.gateway?.pendientes;
  return (
    <section className={`config-sync ${info.clase}`} aria-label={titulo}>
      <div className="config-sync-heading">
        <strong>{titulo}</strong>
        <span className={`config-sync-badge ${info.clase}`} role="status">{info.texto}</span>
      </div>
      {sync.gateway_nombre && <small className="config-sync-gateway">Gateway: {sync.gateway_nombre}</small>}
      <ol className="config-sync-steps">
        <li className="is-done"><span>Guardado en Monitorin</span>{sync.cambio_detectado_at && <small>Versión vigente desde {mostrarFecha(sync.cambio_detectado_at)}</small>}</li>
        <li className={listo ? "is-done" : "is-waiting"}><span>{listo ? "Recibido y aplicado por el gateway" : "Esperando al gateway"}</span><small>{detalleGateway(sync)}</small></li>
      </ol>
      {!listo && (
        <div className="config-sync-pending">
          <strong>Qué está pendiente</strong>
          {pendientes === null || pendientes === undefined ? (
            <p>No se puede detallar: el gateway confirmó por última vez antes de que existiera este registro de cambios. Desde el próximo cambio se mostrará aquí.</p>
          ) : pendientes.length ? (
            <ul>{pendientes.map((change, index) => <li key={`${change.campo}-${change.sensor_id || "nodo"}-${index}`}>{etiquetaCambio(change, nombresSensores)}</li>)}</ul>
          ) : (
            <p>Sin cambios propios de este nodo.</p>
          )}
        </div>
      )}
      <small className="config-sync-note">El gateway aplica el estado de los sensores y del nodo: decide qué pedir y qué publicar. El nodo solo mide lo que se le pide.</small>
    </section>
  );
}
