import { useCallback, useEffect, useState } from "react";
import { API_URL, fetchJson } from "../../utils/api";
import { gatewayApi, gatewayJson } from "./gatewayApi";

export default function GatewaySensorManager({ gatewayId, nodeId, onSaved }) {
  const [sensors, setSensors] = useState([]);
  const [mappings, setMappings] = useState([]);
  const [sensorId, setSensorId] = useState("");
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [firmwareSensorId, setFirmwareSensorId] = useState("");
  const [channel, setChannel] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const base = `${gatewayApi}/gateways/${gatewayId}/nodes/${nodeId}/sensors`;
  const existingMapping = mappings.find((mapping) => String(mapping.sensor_id) === String(sensorId));

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [componentRows, mappingResponse] = await Promise.all([
        fetchJson(`${API_URL}/api/dispositivos/nodos/${nodeId}/componentes`),
        gatewayJson(base),
      ]);
      if (!Array.isArray(componentRows) || !Array.isArray(mappingResponse?.sensores)) {
        throw new Error("El servidor devolvió datos incompletos de sensores. Vuelva a intentarlo.");
      }
      setSensors(componentRows.filter((item) => item.categoria === "SENSOR" && item.estado !== "RETIRADO"));
      setMappings(mappingResponse.sensores);
      setError("");
    } catch (err) {
      setError(err.message || "No fue posible cargar los mapeos de sensores.");
    } finally {
      setLoading(false);
    }
  }, [base, nodeId]);

  useEffect(() => { refresh(); }, [refresh]);

  async function assignSensor(event) {
    event.preventDefault();
    if (!sensorId || !firmwareSensorId.trim() || !channel.trim()) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await gatewayJson(base, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sensor_id: Number(sensorId), sensor_firmware_id: firmwareSensorId.trim(), canal: channel.trim() }),
      });
      setNotice("Mapeo guardado; queda sujeto a la sincronización del manifiesto del gateway.");
      setSensorId("");
      setConfirmReplace(false);
      setFirmwareSensorId("");
      setChannel("");
      await refresh();
      onSaved?.();
    } catch (err) {
      setError(err.message || "No fue posible guardar el mapeo.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="gateway-sensor-manager">
      <div className="gateway-sensor-heading">
        <strong>Sensores del nodo</strong>
        <span>{loading ? "Consultando…" : error ? "No disponible" : `${mappings.length} mapeados`}</span>
      </div>

      {loading ? (
        <p className="gateway-help">Consultando sensores…</p>
      ) : error ? (
        <div className="gateway-sensor-unavailable" role="status">
          <span>No se pudieron cargar los sensores de este nodo.</span>
          <button type="button" onClick={refresh} disabled={loading || saving}>Reintentar</button>
        </div>
      ) : (
        <>
          {notice && <p className="gateway-feedback gateway-feedback-success" role="status">{notice}</p>}

          {mappings.length > 0 ? (
            <ul className="gateway-sensor-list">
              {mappings.map((mapping) => (
                <li key={mapping.asignacion_sensor_id}>
                  <strong>{mapping.nombre}</strong>
                  <span>{mapping.tipo_sensor} · Sensor SQL #{mapping.sensor_id}</span>
                  <code>ID firmware {mapping.sensor_firmware_id} · Canal {mapping.canal}</code>
                </li>
              ))}
            </ul>
          ) : (
            <p className="gateway-help">No hay sensores mapeados actualmente.</p>
          )}

          {sensors.length ? (
            <form className="gateway-sensor-form" onSubmit={assignSensor}>
              <div className="gateway-sensor-field">
                <label htmlFor={`gateway-sensor-${gatewayId}-${nodeId}`}>Sensor instalado</label>
                <select
                  id={`gateway-sensor-${gatewayId}-${nodeId}`}
                  value={sensorId}
                  onChange={(event) => {
                    setSensorId(event.target.value);
                    setConfirmReplace(false);
                  }}
                  required
                >
                  <option value="">Seleccione un sensor</option>
                  {sensors.map((sensor) => (
                    <option key={sensor.id} value={sensor.id}>
                      #{sensor.id} · {sensor.nombre || sensor.tipo}
                    </option>
                  ))}
                </select>
              </div>
              <div className="gateway-sensor-field">
                <label htmlFor={`gateway-sensor-fw-${gatewayId}-${nodeId}`}>ID del sensor en firmware</label>
                <input
                  id={`gateway-sensor-fw-${gatewayId}-${nodeId}`}
                  value={firmwareSensorId}
                  onChange={(event) => setFirmwareSensorId(event.target.value)}
                  maxLength={100}
                  pattern="[A-Za-z0-9._:-]+"
                  required
                />
              </div>
              <div className="gateway-sensor-field">
                <label htmlFor={`gateway-sensor-channel-${gatewayId}-${nodeId}`}>Canal reportado</label>
                <input
                  id={`gateway-sensor-channel-${gatewayId}-${nodeId}`}
                  value={channel}
                  onChange={(event) => setChannel(event.target.value)}
                  maxLength={100}
                  pattern="[A-Za-z0-9._:-]+"
                  required
                />
              </div>
              {existingMapping && (
                <label className="gateway-confirm-check">
                  <input
                    type="checkbox"
                    checked={confirmReplace}
                    onChange={(event) => setConfirmReplace(event.target.checked)}
                    required
                  />
                  Confirmo que deseo sustituir el mapeo actual.
                </label>
              )}
              <button type="submit" disabled={saving || Boolean(existingMapping && !confirmReplace)}>
                {saving ? "Guardando…" : "Guardar mapeo"}
              </button>
            </form>
          ) : (
            <p className="gateway-help">Este nodo no tiene sensores activos para mapear.</p>
          )}
        </>
      )}
    </div>
  );
}
