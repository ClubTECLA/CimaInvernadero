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

// Antigüedad en palabras cortas ("hace 4 días") para que una lectura vieja no parezca actual.
export function mostrarAntiguedad(fecha, ahora = Date.now()) {
  const instante = parsearFechaHora(fecha);
  if (!instante) return "";
  const segundos = Math.max(0, Math.round((Number(ahora) - instante.getTime()) / 1000));
  if (segundos < 60) return "hace un momento";
  const minutos = Math.floor(segundos / 60);
  if (minutos < 60) return `hace ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `hace ${horas} h`;
  const dias = Math.floor(horas / 24);
  return `hace ${dias} ${dias === 1 ? "día" : "días"}`;
}

// Una medición deja de ser actual tras dos intervalos sin otra nueva (mínimo 2 min).
// El intervalo lo decide el gateway, así que se usa el observado entre reportes del nodo.
export function plazoMedicionActualSegundos(dispositivo) {
  const observado = Number(dispositivo?.intervalo_calculado_segundos);
  const intervalo = observado > 0 ? observado : 30;
  return Math.max(120, intervalo * 2);
}

export function esMedicionVieja(fecha, dispositivo, ahora = Date.now()) {
  const instante = parsearFechaHora(fecha);
  if (!instante) return true;
  return (Number(ahora) - instante.getTime()) / 1000 > plazoMedicionActualSegundos(dispositivo);
}

// Conserva valores pequeños sin mostrar largas expansiones decimales.
export function formatearValorLectura(valor) {
  if (valor === null || valor === undefined || String(valor).trim() === "") return "Sin lectura";
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return String(valor);
  const magnitud = Math.abs(numero);
  return new Intl.NumberFormat("es-MX", {
    useGrouping: false,
    ...(magnitud > 0 && magnitud < 0.01
      ? { maximumSignificantDigits: 2 }
      : { maximumFractionDigits: 2 }),
  }).format(numero);
}
