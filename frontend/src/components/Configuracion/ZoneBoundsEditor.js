import { useRef, useState } from "react";
import { getAssetUrl } from "../../utils/api";
import ilustracionTierra from "../../Assets/default-soil-illustration-v4.png";

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function limitesRectanguloDesdePuntos(start, end) {
  if (!start || !end) return null;
  const limits = {
    largo_inicio: Math.min(start.x, end.x).toFixed(2),
    largo_fin: Math.max(start.x, end.x).toFixed(2),
    ancho_inicio: Math.min(start.y, end.y).toFixed(2),
    ancho_fin: Math.max(start.y, end.y).toFixed(2),
  };
  if (Number(limits.largo_inicio) >= Number(limits.largo_fin) || Number(limits.ancho_inicio) >= Number(limits.ancho_fin)) return null;
  return limits;
}

function ZoneBoundsEditor({ dimensions, zones, excludedZoneId, values, onChange, imagePath, zoneName }) {
  const canvasRef = useRef(null);
  const dragStart = useRef(null);
  const [dragPreview, setDragPreview] = useState(null);
  const [dragLimits, setDragLimits] = useState(null);
  const siteLength = Number(dimensions?.largo);
  const siteWidth = Number(dimensions?.ancho);
  const hasDimensions = Number.isFinite(siteLength) && siteLength > 0 && Number.isFinite(siteWidth) && siteWidth > 0;
  const imageUrl = getAssetUrl(imagePath);
  const backgroundImage = imageUrl ? `url("${imageUrl}"), url("${ilustracionTierra}")` : `url("${ilustracionTierra}")`;

  function toPoint(event) {
    const canvas = canvasRef.current;
    const bounds = canvas?.getBoundingClientRect();
    const width = canvas?.clientWidth || bounds?.width;
    const height = canvas?.clientHeight || bounds?.height;
    if (!bounds || !width || !height || !hasDimensions) return null;
    const left = bounds.left + (canvas.clientLeft || 0);
    const top = bounds.top + (canvas.clientTop || 0);
    const x = clamp((event.clientX - left) / width, 0, 1);
    const y = clamp((event.clientY - top) / height, 0, 1);
    return { x: x * siteLength, y: y * siteWidth, left: x * 100, top: y * 100 };
  }

  function startDrawing(event) {
    if (!hasDimensions || event.isPrimary === false || (event.button !== undefined && event.button !== 0)) return;
    const point = toPoint(event);
    if (!point) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragStart.current = { point, pointerId: event.pointerId };
    setDragLimits(null);
    setDragPreview({ left: `${point.left}%`, top: `${point.top}%`, width: "0%", height: "0%" });
  }

  function moveDrawing(event) {
    if (!dragStart.current || dragStart.current.pointerId !== event.pointerId) return;
    const point = toPoint(event);
    if (!point) return;
    const start = dragStart.current.point;
    const limits = limitesRectanguloDesdePuntos(start, point);
    setDragLimits(limits);
    setDragPreview({
      left: `${Math.min(start.left, point.left)}%`,
      top: `${Math.min(start.top, point.top)}%`,
      width: `${Math.abs(start.left - point.left)}%`,
      height: `${Math.abs(start.top - point.top)}%`,
    });
  }

  function endDrawing(event) {
    if (!dragStart.current || dragStart.current.pointerId !== event.pointerId) return;
    const start = dragStart.current.point;
    const end = toPoint(event);
    dragStart.current = null;
    setDragPreview(null);
    const limits = limitesRectanguloDesdePuntos(start, end);
    setDragLimits(null);
    if (limits) onChange(limits);
  }

  function cancelDrawing(event) {
    if (dragStart.current?.pointerId !== event.pointerId) return;
    dragStart.current = null;
    setDragPreview(null);
    setDragLimits(null);
  }

  const previewRectangle = dragPreview
    ? (Number.parseFloat(dragPreview.width) > 0 && Number.parseFloat(dragPreview.height) > 0 ? dragPreview : null)
    : (() => {
    if (!hasDimensions || Object.values(values).some((value) => value === "" || !Number.isFinite(Number(value)))) return null;
    const x0 = Number(values.largo_inicio);
    const x1 = Number(values.largo_fin);
    const y0 = Number(values.ancho_inicio);
    const y1 = Number(values.ancho_fin);
    if (x0 < 0 || y0 < 0 || x1 <= x0 || y1 <= y0 || x1 > siteLength || y1 > siteWidth) return null;
    return {
      left: `${(x0 / siteLength) * 100}%`,
      top: `${(y0 / siteWidth) * 100}%`,
      width: `${((x1 - x0) / siteLength) * 100}%`,
      height: `${((y1 - y0) / siteWidth) * 100}%`,
    };
  })();

  const readoutLimits = dragPreview ? dragLimits : (
    previewRectangle && Object.values(values).every((value) => value !== "")
      ? values
      : null
  );

  const existingZones = zones.filter((zone) =>
    Number(zone.id) !== Number(excludedZoneId) &&
    [zone.largo_inicio, zone.largo_fin, zone.ancho_inicio, zone.ancho_fin].every((value) => value !== null && value !== undefined && value !== "") &&
    Number(zone.largo_inicio) >= 0 && Number(zone.ancho_inicio) >= 0 &&
    Number(zone.largo_fin) <= siteLength && Number(zone.ancho_fin) <= siteWidth &&
    Number(zone.largo_fin) > Number(zone.largo_inicio) && Number(zone.ancho_fin) > Number(zone.ancho_inicio),
  );

  return (
    <div className="zone-bounds-editor">
      <p className="zone-bounds-instructions">Arrastre sobre el plano para dibujar el área de esta zona. Las medidas se convertirán a metros según el tamaño registrado del lugar.</p>
      {hasDimensions ? (
        <div
          ref={canvasRef}
          className="zone-bounds-canvas"
          style={{ aspectRatio: `${siteLength} / ${siteWidth}`, backgroundImage }}
          onPointerDown={startDrawing}
          onPointerMove={moveDrawing}
          onPointerUp={endDrawing}
          onPointerCancel={cancelDrawing}
          role="img"
          aria-label={`Plano para dibujar una zona de ${siteLength.toFixed(2)} por ${siteWidth.toFixed(2)} metros`}
        >
          {existingZones.map((zone, index) => (
            <div
              key={zone.id}
              className={`zone-bounds-existing zone-color-${index % 5}`}
              style={{
                left: `${(Number(zone.largo_inicio) / siteLength) * 100}%`,
                top: `${(Number(zone.ancho_inicio) / siteWidth) * 100}%`,
                width: `${((Number(zone.largo_fin) - Number(zone.largo_inicio)) / siteLength) * 100}%`,
                height: `${((Number(zone.ancho_fin) - Number(zone.ancho_inicio)) / siteWidth) * 100}%`,
              }}
              aria-hidden="true"
            >
              <span>{zone.zona}</span>
            </div>
          ))}
          {previewRectangle && (
            <div className="zone-bounds-draft" style={previewRectangle} aria-hidden="true">
              <span>{zoneName?.trim() || "Esta zona"}</span>
            </div>
          )}
        </div>
      ) : (
        <p className="alert alert-warning mb-0">Registre primero las medidas de largo y ancho del lugar.</p>
      )}
      {hasDimensions && (
        <div className="zone-bounds-legend" aria-label="Leyenda de zonas del plano">
          <strong>Zonas en el plano</strong>
          {existingZones.length ? existingZones.map((zone, index) => (
            <span className="zone-bounds-legend-item" key={zone.id}>
              <span className={`zone-bounds-legend-swatch zone-color-${index % 5}`} aria-hidden="true" />
              {zone.zona}
            </span>
          )) : <span className="zone-bounds-legend-empty">Aún no hay otras zonas delimitadas.</span>}
          <span className="zone-bounds-legend-item">
            <span className="zone-bounds-legend-swatch is-draft" aria-hidden="true" />
            {zoneName?.trim() || "Zona nueva o en edición"}
          </span>
        </div>
      )}
      <p className="zone-bounds-overlap-note">Las zonas existentes se muestran para ayudarle a evitar cruces. Si el rectángulo se traslapa con otra zona, no se podrá guardar.</p>
      {readoutLimits && (
        <p className="zone-bounds-readout" aria-live="polite">
          Largo: {Number(readoutLimits.largo_inicio).toFixed(2)}–{Number(readoutLimits.largo_fin).toFixed(2)} m · Ancho: {Number(readoutLimits.ancho_inicio).toFixed(2)}–{Number(readoutLimits.ancho_fin).toFixed(2)} m
        </p>
      )}
    </div>
  );
}

export default ZoneBoundsEditor;
