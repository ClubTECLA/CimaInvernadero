export const ZONAS_POR_PAGINA = 5;

export function paginasDeZonas(cantidad) {
  return Math.max(1, Math.ceil(Math.max(0, Number(cantidad) || 0) / ZONAS_POR_PAGINA));
}

export function obtenerPaginaZonas(zonas, pagina) {
  if (!Array.isArray(zonas) || zonas.length === 0) return [];
  const paginas = paginasDeZonas(zonas.length);
  const paginaSegura = Math.min(paginas, Math.max(1, Math.floor(Number(pagina) || 1)));
  const inicio = (paginaSegura - 1) * ZONAS_POR_PAGINA;
  return zonas.slice(inicio, inicio + ZONAS_POR_PAGINA);
}
