import { etiquetaEstadoConfig } from "../../utils/configSync";

/** Muestra el estado ya confirmado por el nodo y el que se solicitó y sigue pendiente. */
export default function EstadoSolicitado({ cambio, mostrarConfirmado = true }) {
  if (!cambio) return null;
  return (
    <span className="config-sync-requested" role="status">
      {mostrarConfirmado && cambio.antes && <span>Confirmado: <strong>{etiquetaEstadoConfig(cambio.antes)}</strong> · </span>}
      <span>Solicitado: <strong>{etiquetaEstadoConfig(cambio.despues)}</strong></span>
      <span className="config-sync-requested-wait"> · esperando al {cambio.esperando === "gateway" ? "gateway" : "nodo"}</span>
    </span>
  );
}
