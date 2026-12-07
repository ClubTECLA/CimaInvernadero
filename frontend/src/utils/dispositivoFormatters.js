import { parsearFechaHora } from "./fechaHora";

export const estadoClases = {
  OPERATIVO: "estado-operativo",
  INACTIVO: "estado-inactivo",
  "EN MANTENIMIENTO": "estado-mantenimiento",
  FALLANDO: "estado-fallando",
  "SIN INICIALIZAR": "estado-sin-inicializar",
};

export const estadoEtiquetas = {
  OPERATIVO: "Operativo",
  INACTIVO: "Inactivo",
  "EN MANTENIMIENTO": "Mantenimiento",
  FALLANDO: "Sin respuesta reciente",
  "SIN INICIALIZAR": "Sin inicializar",
};

export const estadosLeyendaMapa = [
  { key: "OPERATIVO", label: "Operativo", className: "estado-operativo" },
  { key: "INACTIVO", label: "Inactivo", className: "estado-inactivo" },
  { key: "EN MANTENIMIENTO", label: "En mantenimiento", className: "estado-mantenimiento" },
  { key: "SIN INICIALIZAR", label: "Sin inicializar", className: "estado-sin-inicializar" },
  { key: "FALLANDO", label: "Sin respuesta reciente", className: "estado-fallando" },
];

export function obtenerEstadosLeyendaMapa(nodos = []) {
  const estadosPresentes = new Set(
    nodos.map((nodo) => String(nodo?.estado || "").trim().toUpperCase()),
  );
  return estadosLeyendaMapa.filter(({ key }) => estadosPresentes.has(key));
}

export const propositoClases = {
  General: "estado-operativo",
  Mantenimiento: "estado-mantenimiento",
  Otro: "estado-inactivo",
};

export function mostrarPorcentajeBateria(valor) {
  if (valor === null || valor === undefined || valor === "") return "Porcentaje aún no recibido";
  const porcentaje = Number(valor);
  if (!Number.isFinite(porcentaje)) return "Porcentaje aún no recibido";
  return `${porcentaje.toFixed(1)}%`;
}

export function mostrarIntervaloLectura(segundos) {
  if (segundos === null || segundos === undefined || segundos === "") {
    return "Sin dato";
  }

  const valor = Number(segundos);
  if (!Number.isFinite(valor) || valor <= 0) return "Sin dato";
  if (valor < 60) {
    const segundosRedondeados = Math.round(valor);
    return `${segundosRedondeados} ${segundosRedondeados === 1 ? "segundo" : "segundos"}`;
  }
  const minutosTotales = Math.max(1, Math.round(valor / 60));
  if (minutosTotales < 60) {
    return `${minutosTotales} ${minutosTotales === 1 ? "minuto" : "minutos"}`;
  }

  const horas = Math.floor(minutosTotales / 60);
  const minutosRestantes = minutosTotales % 60;
  const textoHoras = `${horas} ${horas === 1 ? "hora" : "horas"}`;
  return minutosRestantes
    ? `${textoHoras} ${minutosRestantes} ${minutosRestantes === 1 ? "minuto" : "minutos"}`
    : textoHoras;
}

export function mostrarIntervaloConfigurado(dispositivo) {
  const intervaloObservado = dispositivo?.intervalo_calculado_segundos;
  return intervaloObservado === null || intervaloObservado === undefined || intervaloObservado === ""
    ? "Pendiente de lectura válida"
    : mostrarIntervaloLectura(intervaloObservado);
}

export function mostrarFecha(valor) {
  if (!valor) return "Sin comunicación";
  const fecha = parsearFechaHora(valor);
  return fecha ? fecha.toLocaleString("es-MX", { timeZone: "America/Tijuana" }) : "Sin comunicación";
}
