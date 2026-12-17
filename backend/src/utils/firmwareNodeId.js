// Reserva el siguiente ID de placa libre. El ID lo asigna la plataforma; la placa
// se identifica por su MAC y el gateway le entrega este ID.
export async function siguienteFirmwareNodeId(connection) {
  for (let intento = 0; intento < 100; intento += 1) {
    const [reserva] = await connection.query("INSERT INTO firmware_node_id_allocator () VALUES ()");
    const firmwareNodeId = Number(reserva.insertId);
    if (!Number.isInteger(firmwareNodeId) || firmwareNodeId < 1 || firmwareNodeId > 4294967295) {
      throw new Error("Se agotaron los ID disponibles para placas");
    }
    const [ocupado] = await connection.query(
      "SELECT id FROM dispositivo WHERE firmware_node_id = ? LIMIT 1",
      [firmwareNodeId],
    );
    if (!ocupado.length) return firmwareNodeId;
  }
  throw new Error("No fue posible reservar un ID de placa disponible");
}
