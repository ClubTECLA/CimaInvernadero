import { mostrarFecha } from "../../utils/dispositivoFormatters";

const RESUMEN = {
  AL_DIA: { texto: "Configuración aplicada", corto: "Al día", clase: "is-current" },
  PENDIENTE_GATEWAY: { texto: "Pendiente: falta que el gateway la reciba", corto: "Pendiente: gateway", clase: "is-pending" },
  PENDIENTE_NODO: { texto: "Pendiente: falta que el nodo la aplique", corto: "Pendiente: nodo", clase: "is-pending" },
};

function etiquetaCambio(change, nombresSensores) {
  const nombre = change?.sensor_id ? nombresSensores?.[change.sensor_id] : null;
  return nombre ? `${change.texto} (${nombre})` : change?.texto;
}

function pasoGateway(gateway) {
  if (gateway?.estado === "CURRENT") return { hecho: true, detalle: gateway.confirmado_at ? `Confirmó ${mostrarFecha(gateway.confirmado_at)}` : "Confirmado" };
  if (gateway?.estado === "OUT_OF_DATE") return { hecho: false, detalle: "Tiene una versión anterior; la descarga cada minuto si está en línea" };
  return { hecho: false, detalle: "Aún no confirma ninguna configuración" };
}

function pasoNodo(nodo) {
  if (nodo?.estado === "CURRENT") return { hecho: true, detalle: nodo.ultimo_reporte_at ? `Confirmó ${mostrarFecha(nodo.ultimo_reporte_at)}` : "Confirmado" };
  const proxima = nodo?.proxima_consulta_estimada_at ? ` · próxima consulta estimada: ${mostrarFecha(nodo.proxima_consulta_estimada_at)}` : "";
  if (nodo?.estado === "OUT_OF_DATE") return { hecho: false, detalle: `La recibirá cuando despierte y consulte al gateway${proxima}` };
  return { hecho: false, detalle: "El nodo aún no reporta qué configuración aplicó" };
}

/** Línea compacta para tarjetas y listas. */
export function ConfigSyncBadge({ sync }) {
  if (!sync) return null;
  const info = RESUMEN[sync.resumen] || RESUMEN.PENDIENTE_NODO;
  const total = (sync.nodo?.pendientes || []).length;
  return (
    <span className={`config-sync-badge ${info.clase}`} title={total ? `${total} cambio(s) sin confirmar` : info.texto}>
      {info.corto}
    </span>
  );
}

/** Indicador de tres pasos: guardado en Monitorin → recibido por el gateway → aplicado por el nodo. */
export default function ConfigSyncStatus({ sync, nombresSensores, titulo = "Confirmación de la configuración" }) {
  if (!sync) return null;
  const info = RESUMEN[sync.resumen] || RESUMEN.PENDIENTE_NODO;
  const gateway = pasoGateway(sync.gateway);
  const nodo = pasoNodo(sync.nodo);
  const pendientes = sync.nodo?.estado === "CURRENT" ? [] : (sync.nodo?.pendientes ?? sync.gateway?.pendientes);
  return (
    <section className={`config-sync ${info.clase}`} aria-label={titulo}>
      <div className="config-sync-heading">
        <strong>{titulo}</strong>
        <span className={`config-sync-badge ${info.clase}`} role="status">{info.texto}</span>
      </div>
      {sync.gateway_nombre && <small className="config-sync-gateway">Gateway: {sync.gateway_nombre}</small>}
      <ol className="config-sync-steps">
        <li className="is-done"><span>Guardado en Monitorin</span>{sync.cambio_detectado_at && <small>Versión vigente desde {mostrarFecha(sync.cambio_detectado_at)}</small>}</li>
        <li className={gateway.hecho ? "is-done" : "is-waiting"}><span>{gateway.hecho ? "Recibido por el gateway" : "Esperando al gateway"}</span><small>{gateway.detalle}</small></li>
        <li className={nodo.hecho ? "is-done" : "is-waiting"}><span>{nodo.hecho ? "Aplicado por el nodo" : "Esperando al nodo"}</span><small>{nodo.detalle}</small></li>
      </ol>
      {sync.resumen !== "AL_DIA" && (
        <div className="config-sync-pending">
          <strong>Qué está pendiente</strong>
          {pendientes === null || pendientes === undefined ? (
            sync.nodo?.estado === "UNKNOWN"
              ? <p>Todavía no hay una confirmación del nodo con la que comparar.</p>
              : <p>No se puede detallar: la última confirmación es anterior a este registro de cambios.</p>
          ) : pendientes.length ? (
            <ul>{pendientes.map((change, index) => <li key={`${change.campo}-${change.sensor_id || "nodo"}-${index}`}>{etiquetaCambio(change, nombresSensores)}</li>)}</ul>
          ) : sync.nodo?.solo_otros_nodos ? (
            <p>Este nodo no tiene cambios propios, pero cambió la configuración de otro nodo del mismo gateway. Mientras no se sincronice, el gateway descarta sus lecturas.</p>
          ) : (
            <p>Sin cambios propios de este nodo.</p>
          )}
        </div>
      )}
    </section>
  );
}
