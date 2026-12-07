import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { API_URL, fetchJson } from "../utils/api";
import { DEMO_HOME, demoHomeFixture } from "../demo/monitorinHomeFixture";

const LocationContext = createContext(null);

export function LocationProvider({ children }) {
  const [ubicaciones, setUbicaciones] = useState(() => DEMO_HOME ? demoHomeFixture.locations : []);
  const [ubicacionId, setUbicacionId] = useState(() => DEMO_HOME ? String(demoHomeFixture.locations[0].id) : localStorage.getItem("invernadero-ubicacion-id") || "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const cargarUbicaciones = useCallback(async (signal) => {
    setLoading(true);
    try {
      const datos = await fetchJson(`${API_URL}/api/catalogos/ubicaciones`, { signal });
      const ubicacionesPreparadas = DEMO_HOME
        ? datos.map((ubicacion, indice) => ({
          ...ubicacion,
          demo_image_path: demoHomeFixture.locations[indice]?.image_path || null,
          demo_map_image_path: demoHomeFixture.locations[indice]?.map_image_path || null,
        }))
        : datos;
      setUbicaciones(ubicacionesPreparadas);
      setUbicacionId((actual) => {
        const existe = ubicacionesPreparadas.some((ubicacion) => String(ubicacion.id) === String(actual));
        const siguiente = existe ? String(actual) : String(ubicacionesPreparadas[0]?.id || "");
        if (siguiente) localStorage.setItem("invernadero-ubicacion-id", siguiente);
        else localStorage.removeItem("invernadero-ubicacion-id");
        return siguiente;
      });
      setError(null);
      return ubicacionesPreparadas;
    } catch (fetchError) {
      if (fetchError.name !== "AbortError") {
        if (DEMO_HOME) setUbicaciones(demoHomeFixture.locations);
        setError(fetchError.message || "No fue posible cargar las ubicaciones");
      }
      return [];
    } finally {
      if (signal?.aborted !== true) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    cargarUbicaciones(controller.signal);
    return () => controller.abort();
  }, [cargarUbicaciones]);

  const seleccionarUbicacion = useCallback((id) => {
    const siguiente = String(id || "");
    setUbicacionId(siguiente);
    if (!DEMO_HOME) {
      if (siguiente) localStorage.setItem("invernadero-ubicacion-id", siguiente);
      else localStorage.removeItem("invernadero-ubicacion-id");
    }
  }, []);

  const ubicacionActual = useMemo(
    () => ubicaciones.find((ubicacion) => String(ubicacion.id) === String(ubicacionId)) || ubicaciones[0] || null,
    [ubicaciones, ubicacionId],
  );

  const value = useMemo(() => ({
    ubicaciones,
    ubicacionId: ubicacionActual?.id ? String(ubicacionActual.id) : "",
    ubicacionActual,
    loading,
    error,
    seleccionarUbicacion,
    recargarUbicaciones: cargarUbicaciones,
  }), [ubicaciones, ubicacionActual, loading, error, seleccionarUbicacion, cargarUbicaciones]);

  return <LocationContext.Provider value={value}>{children}</LocationContext.Provider>;
}

export function useLocation() {
  const context = useContext(LocationContext);
  if (!context) throw new Error("useLocation debe utilizarse dentro de LocationProvider");
  return context;
}
