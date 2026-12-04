import { FiActivity, FiCloud, FiDroplet, FiFeather, FiSun, FiThermometer, FiWind } from "react-icons/fi";

export const ICONOS_TIPO_DATO = [
  { id: "thermometer", nombre: "Temperatura", Icono: FiThermometer },
  { id: "droplet", nombre: "Gota", Icono: FiDroplet },
  { id: "sun", nombre: "Luz", Icono: FiSun },
  { id: "cloud", nombre: "CO₂", Icono: FiCloud },
  { id: "leaf", nombre: "Planta", Icono: FiFeather },
  { id: "wind", nombre: "Aire", Icono: FiWind },
  { id: "activity", nombre: "Medición", Icono: FiActivity },
];

export function iconoTipoDato(id, nombre = "") {
  const clave = id || iconoPredeterminadoTipoDato(nombre);
  return ICONOS_TIPO_DATO.find((opcion) => opcion.id === clave)?.Icono || FiActivity;
}

export function iconoPredeterminadoTipoDato(nombre = "") {
  const tipo = String(nombre).toLowerCase();
  if (tipo.includes("temperatura")) return "thermometer";
  if (tipo.includes("humedad del sustrato")) return "leaf";
  if (tipo.includes("humedad")) return "droplet";
  if (tipo.includes("luz") || tipo.includes("ilumin")) return "sun";
  if (tipo.includes("carbon") || tipo.includes("co₂") || tipo.includes("co2")) return "cloud";
  if (tipo.includes("vpd") || tipo.includes("vapor")) return "wind";
  return "activity";
}
