import { useCallback, useEffect, useRef, useState } from "react";
import { API_URL } from "./api";
import { fetchAuth } from "./fetchAuth";

// Mientras haya algo pendiente se consulta seguido; si todo está al día, con menos frecuencia.
export const INTERVALO_SYNC_PENDIENTE_MS = 15000;
export const INTERVALO_SYNC_AL_DIA_MS = 60000;

export function hayPendientes(nodos) {
  return Array.isArray(nodos) && nodos.some((item) => item?.resumen && item.resumen !== "AL_DIA");
}

/**
 * Consulta el estado de confirmación de la configuración (solo con sesión administrativa).
 * Sin nodoId devuelve todos los nodos vinculados a un gateway.
 */
export function useConfigSync({ nodoId = null, enabled = true } = {}) {
  const [nodos, setNodos] = useState([]);
  const [error, setError] = useState("");
  const [cargado, setCargado] = useState(false);
  const temporizador = useRef(null);
  const solicitud = useRef(null);
  const activo = useRef(true);

  const consultar = useCallback(async () => {
    if (!enabled) return;
    if (temporizador.current) clearTimeout(temporizador.current);
    solicitud.current?.abort();
    const controller = new AbortController();
    solicitud.current = controller;
    let siguiente = INTERVALO_SYNC_AL_DIA_MS;
    try {
      const url = nodoId ? `${API_URL}/api/gateway/v1/nodes/${nodoId}/config-sync` : `${API_URL}/api/gateway/v1/config-sync`;
      const respuesta = await fetchAuth(url, { signal: controller.signal, cache: "no-store" });
      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok) throw new Error(datos?.error || "No fue posible consultar qué configuración está pendiente.");
      if (!activo.current) return;
      const lista = Array.isArray(datos?.nodos) ? datos.nodos : [];
      setNodos(lista);
      setError("");
      if (hayPendientes(lista)) siguiente = INTERVALO_SYNC_PENDIENTE_MS;
    } catch (err) {
      if (err?.name === "AbortError" || !activo.current) return;
      setError(err.message || "No fue posible consultar qué configuración está pendiente.");
    } finally {
      if (activo.current && solicitud.current === controller) {
        setCargado(true);
        temporizador.current = setTimeout(consultar, siguiente);
      }
    }
  }, [enabled, nodoId]);

  useEffect(() => {
    activo.current = true;
    setNodos([]);
    setCargado(false);
    if (enabled) consultar();
    return () => {
      activo.current = false;
      if (temporizador.current) clearTimeout(temporizador.current);
      solicitud.current?.abort();
    };
  }, [consultar, enabled]);

  return { nodos, error, cargado, refresh: consultar };
}

const ETIQUETA_ESTADO = {
  OPERATIVO: "Operativo",
  ACTIVO: "Operativo",
  INACTIVO: "Inactivo",
  "EN MANTENIMIENTO": "En mantenimiento",
  RETIRADO: "Retirado",
};

export function etiquetaEstadoConfig(valor) {
  return ETIQUETA_ESTADO[String(valor || "").toUpperCase()] || (valor ? String(valor) : "sin estado");
}

/**
 * Busca un cambio de estado guardado que aún no confirma el nodo.
 * `antes` es lo último que confirmó el gateway y `despues` lo solicitado.
 */
export function cambioPendiente(nodos, campo, sensorId = null) {
  for (const item of nodos || []) {
    if (!item || item.resumen === "AL_DIA") continue;
    const lista = item.resumen === "PENDIENTE_NODO" ? (item.nodo?.pendientes ?? []) : (item.gateway?.pendientes ?? []);
    const cambio = lista.find((change) => change?.campo === campo &&
      (sensorId === null || Number(change.sensor_id) === Number(sensorId)));
    if (cambio) return { ...cambio, esperando: item.resumen === "PENDIENTE_GATEWAY" ? "gateway" : "nodo" };
  }
  return null;
}
