const FECHA_SQL_SIN_ZONA = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?)$/;

export function parsearFechaHora(valor) {
  if (valor === null || valor === undefined || valor === "") return null;
  if (valor instanceof Date) {
    return Number.isNaN(valor.getTime()) ? null : valor;
  }

  const texto = typeof valor === "string" ? valor.trim() : valor;
  const fechaSql = typeof texto === "string" ? FECHA_SQL_SIN_ZONA.exec(texto) : null;
  const fecha = new Date(fechaSql ? `${fechaSql[1]}T${fechaSql[2]}Z` : texto);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}
