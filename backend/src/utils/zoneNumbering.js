export function siguienteNumeroZona(numeros) {
  const ocupados = new Set(numeros.map(Number).filter((numero) => Number.isSafeInteger(numero) && numero > 0));
  let siguiente = 1;
  while (ocupados.has(siguiente)) siguiente += 1;
  return siguiente;
}

export async function compactarNumerosZona(connection, ubicacionId, numeroEliminado) {
  if (!Number.isSafeInteger(Number(numeroEliminado)) || Number(numeroEliminado) < 1) return;

  const [zonasPosteriores] = await connection.query(
    "SELECT id, numero FROM zona WHERE ubicacion_id = ? AND numero > ? ORDER BY numero ASC FOR UPDATE",
    [ubicacionId, numeroEliminado],
  );

  for (const zona of zonasPosteriores) {
    await connection.query("UPDATE zona SET numero = ? WHERE id = ?", [Number(zona.numero) - 1, zona.id]);
  }
}
