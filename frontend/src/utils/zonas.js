export function etiquetaZona(zona, numeroAlternativo) {
  if (!zona || String(zona.zona || "").trim().toLowerCase() === "sin zona") {
    return zona?.zona || "Sin zona";
  }
  const numero = Number(zona.numero) || Number(numeroAlternativo);
  return numero > 0 ? `${numero} · ${zona.zona}` : zona.zona;
}
