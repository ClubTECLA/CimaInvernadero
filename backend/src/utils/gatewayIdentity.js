export function normalizarMacGateway(value) {
  const mac = String(value || "").trim().toUpperCase();
  if (!/^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac)) return null;
  const octets = mac.split(":").map((octet) => Number.parseInt(octet, 16));
  if (octets.every((octet) => octet === 0) || (octets[0] & 1) !== 0) return null;
  return mac;
}
