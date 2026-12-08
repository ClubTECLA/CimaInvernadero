import { useRef, useState } from "react";
import { getAssetUrl } from "../../utils/api";
import ilustracionTierra from "../../Assets/default-soil-illustration-v4.png";
import { etiquetaZona } from "../../utils/zonas";

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const MIN_ZONE_SIZE = 0.01;
const COLLISION_EPSILON = 0.000001;
const snapDown = (value) => Math.floor((value + COLLISION_EPSILON) * 100) / 100;
const snapUp = (value) => Math.ceil((value - COLLISION_EPSILON) * 100) / 100;

function numericBounds(values) {
  return {
    x0: Number(values.largo_inicio),
    x1: Number(values.largo_fin),
    y0: Number(values.ancho_inicio),
    y1: Number(values.ancho_fin),
  };
}

function toLimits(rect, siteLength, siteWidth) {
  return {
    largo_inicio: formatLimit(rect.x0, siteLength),
    largo_fin: formatLimit(rect.x1, siteLength),
    ancho_inicio: formatLimit(rect.y0, siteWidth),
    ancho_fin: formatLimit(rect.y1, siteWidth),
  };
}

function getObstacleBounds(zones) {
  return zones.map(numericBounds);
}

function avoidResizeCollisions(currentValues, nextValues, handle, obstacles, siteLength, siteWidth) {
  const current = numericBounds(currentValues);
  const next = numericBounds(nextValues);

  if (handle.includes("e")) {
    obstacles.forEach((obstacle) => {
      const overlapsY = next.y0 < obstacle.y1 - COLLISION_EPSILON && next.y1 > obstacle.y0 + COLLISION_EPSILON;
      if (overlapsY && current.x1 <= obstacle.x0 + COLLISION_EPSILON && next.x1 > obstacle.x0) {
        next.x1 = Math.min(next.x1, snapDown(obstacle.x0));
      }
    });
  }
  if (handle.includes("w")) {
    obstacles.forEach((obstacle) => {
      const overlapsY = next.y0 < obstacle.y1 - COLLISION_EPSILON && next.y1 > obstacle.y0 + COLLISION_EPSILON;
      if (overlapsY && current.x0 >= obstacle.x1 - COLLISION_EPSILON && next.x0 < obstacle.x1) {
        next.x0 = Math.max(next.x0, snapUp(obstacle.x1));
      }
    });
  }
  if (handle.includes("s")) {
    obstacles.forEach((obstacle) => {
      const overlapsX = next.x0 < obstacle.x1 - COLLISION_EPSILON && next.x1 > obstacle.x0 + COLLISION_EPSILON;
      if (overlapsX && current.y1 <= obstacle.y0 + COLLISION_EPSILON && next.y1 > obstacle.y0) {
        next.y1 = Math.min(next.y1, snapDown(obstacle.y0));
      }
    });
  }
  if (handle.includes("n")) {
    obstacles.forEach((obstacle) => {
      const overlapsX = next.x0 < obstacle.x1 - COLLISION_EPSILON && next.x1 > obstacle.x0 + COLLISION_EPSILON;
      if (overlapsX && current.y0 >= obstacle.y1 - COLLISION_EPSILON && next.y0 < obstacle.y1) {
        next.y0 = Math.max(next.y0, snapUp(obstacle.y1));
      }
    });
  }

  next.x0 = clamp(next.x0, 0, next.x1 - MIN_ZONE_SIZE);
  next.x1 = clamp(next.x1, next.x0 + MIN_ZONE_SIZE, siteLength);
  next.y0 = clamp(next.y0, 0, next.y1 - MIN_ZONE_SIZE);
  next.y1 = clamp(next.y1, next.y0 + MIN_ZONE_SIZE, siteWidth);
  if (next.x1 - next.x0 < MIN_ZONE_SIZE - COLLISION_EPSILON || next.y1 - next.y0 < MIN_ZONE_SIZE - COLLISION_EPSILON) return null;
  return toLimits(next, siteLength, siteWidth);
}

function avoidFieldCollision(values, field, rawValue, obstacles) {
  if (rawValue === "" || !Number.isFinite(Number(rawValue))) return { ...values, [field]: rawValue };
  const current = numericBounds(values);
  const next = numericBounds({ ...values, [field]: rawValue });
  const isHorizontal = field.startsWith("largo");
  const orthogonalStart = isHorizontal ? "y0" : "x0";
  const orthogonalEnd = isHorizontal ? "y1" : "x1";
  const movingStart = field.endsWith("inicio");
  const startKey = isHorizontal ? "x0" : "y0";
  const endKey = isHorizontal ? "x1" : "y1";
  let boundedValue = next[movingStart ? startKey : endKey];

  for (const obstacle of obstacles) {
    const obstacleOrthogonalStart = obstacle[isHorizontal ? "y0" : "x0"];
    const obstacleOrthogonalEnd = obstacle[isHorizontal ? "y1" : "x1"];
    const overlapsOtherAxis = next[orthogonalStart] < obstacleOrthogonalEnd - COLLISION_EPSILON &&
      next[orthogonalEnd] > obstacleOrthogonalStart + COLLISION_EPSILON;
    if (!overlapsOtherAxis) continue;
    const obstacleStart = obstacle[startKey];
    const obstacleEnd = obstacle[endKey];
    if (!movingStart && current[endKey] <= obstacleStart + COLLISION_EPSILON && next[endKey] > obstacleStart) {
      boundedValue = Math.min(boundedValue, snapDown(obstacleStart));
    } else if (movingStart && current[startKey] >= obstacleEnd - COLLISION_EPSILON && next[startKey] < obstacleEnd) {
      boundedValue = Math.max(boundedValue, snapUp(obstacleEnd));
    }
  }

  const min = movingStart ? 0 : current[startKey] + MIN_ZONE_SIZE;
  const max = movingStart ? current[endKey] - MIN_ZONE_SIZE : Number.POSITIVE_INFINITY;
  return { ...values, [field]: clamp(boundedValue, min, max).toFixed(2) };
}

function avoidMoveCollisions(currentValues, nextValues, obstacles, siteLength, siteWidth) {
  const current = numericBounds(currentValues);
  const next = numericBounds(nextValues);
  const width = current.x1 - current.x0;
  const height = current.y1 - current.y0;

  obstacles.forEach((obstacle) => {
    const overlapsY = next.y0 < obstacle.y1 - COLLISION_EPSILON && next.y1 > obstacle.y0 + COLLISION_EPSILON;
    if (overlapsY && current.x1 <= obstacle.x0 + COLLISION_EPSILON && next.x1 > obstacle.x0) {
      next.x0 = Math.min(next.x0, snapDown(obstacle.x0 - width));
      next.x1 = next.x0 + width;
    } else if (overlapsY && current.x0 >= obstacle.x1 - COLLISION_EPSILON && next.x0 < obstacle.x1) {
      next.x0 = Math.max(next.x0, snapUp(obstacle.x1));
      next.x1 = next.x0 + width;
    }
  });

  obstacles.forEach((obstacle) => {
    const overlapsX = next.x0 < obstacle.x1 - COLLISION_EPSILON && next.x1 > obstacle.x0 + COLLISION_EPSILON;
    if (overlapsX && current.y1 <= obstacle.y0 + COLLISION_EPSILON && next.y1 > obstacle.y0) {
      next.y0 = Math.min(next.y0, snapDown(obstacle.y0 - height));
      next.y1 = next.y0 + height;
    } else if (overlapsX && current.y0 >= obstacle.y1 - COLLISION_EPSILON && next.y0 < obstacle.y1) {
      next.y0 = Math.max(next.y0, snapUp(obstacle.y1));
      next.y1 = next.y0 + height;
    }
  });

  next.x0 = clamp(next.x0, 0, siteLength - width);
  next.x1 = next.x0 + width;
  next.y0 = clamp(next.y0, 0, siteWidth - height);
  next.y1 = next.y0 + height;
  return toLimits(next, siteLength, siteWidth);
}

function formatLimit(value, max) {
  return Math.min(Math.floor(max * 100) / 100, Math.round(value * 100) / 100).toFixed(2);
}

export function limitesRectanguloDesdePuntos(start, end, siteLength = Infinity, siteWidth = Infinity) {
  if (!start || !end) return null;
  const limits = {
    largo_inicio: formatLimit(Math.min(start.x, end.x), siteLength),
    largo_fin: formatLimit(Math.max(start.x, end.x), siteLength),
    ancho_inicio: formatLimit(Math.min(start.y, end.y), siteWidth),
    ancho_fin: formatLimit(Math.max(start.y, end.y), siteWidth),
  };
  if (Number(limits.largo_inicio) >= Number(limits.largo_fin) || Number(limits.ancho_inicio) >= Number(limits.ancho_fin)) return null;
  return limits;
}

export function trasladarLimitesZona(values, delta, siteLength, siteWidth) {
  const width = Number(values.largo_fin) - Number(values.largo_inicio);
  const height = Number(values.ancho_fin) - Number(values.ancho_inicio);
  const x0 = clamp(Number(values.largo_inicio) + delta.x, 0, siteLength - width);
  const y0 = clamp(Number(values.ancho_inicio) + delta.y, 0, siteWidth - height);
  return {
    largo_inicio: formatLimit(x0, siteLength),
    largo_fin: formatLimit(x0 + width, siteLength),
    ancho_inicio: formatLimit(y0, siteWidth),
    ancho_fin: formatLimit(y0 + height, siteWidth),
  };
}

export function redimensionarLimitesZona(values, handle, point, siteLength, siteWidth) {
  const next = {
    x0: Number(values.largo_inicio),
    x1: Number(values.largo_fin),
    y0: Number(values.ancho_inicio),
    y1: Number(values.ancho_fin),
  };
  if (handle.includes("w")) next.x0 = clamp(point.x, 0, next.x1 - MIN_ZONE_SIZE);
  if (handle.includes("e")) next.x1 = clamp(point.x, next.x0 + MIN_ZONE_SIZE, siteLength);
  if (handle.includes("n")) next.y0 = clamp(point.y, 0, next.y1 - MIN_ZONE_SIZE);
  if (handle.includes("s")) next.y1 = clamp(point.y, next.y0 + MIN_ZONE_SIZE, siteWidth);
  return {
    largo_inicio: formatLimit(next.x0, siteLength),
    largo_fin: formatLimit(next.x1, siteLength),
    ancho_inicio: formatLimit(next.y0, siteWidth),
    ancho_fin: formatLimit(next.y1, siteWidth),
  };
}

function ZoneBoundsEditor({ dimensions, zones, excludedZoneId, values, onChange, imagePath, zoneName, zoneNumber, campoError = "" }) {
  const canvasRef = useRef(null);
  const interaction = useRef(null);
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

  function startInteraction(event) {
    if (!hasDimensions || event.isPrimary === false || (event.button !== undefined && event.button !== 0)) return;
    const point = toPoint(event);
    if (!point) return;
    event.preventDefault();
    const canvas = canvasRef.current;
    canvas?.setPointerCapture?.(event.pointerId);
    const handle = event.target.closest?.("[data-zone-handle]")?.dataset.zoneHandle;
    const insideDraft = event.target.closest?.("[data-zone-draft]");
    const valuesComplete = Object.values(values).every((value) => value !== "" && Number.isFinite(Number(value)));
    const startLimits = valuesComplete ? { ...values } : null;
    interaction.current = {
      pointerId: event.pointerId,
      point,
      startLimits,
      mode: handle && startLimits ? "resize" : insideDraft && startLimits ? "move" : "draw",
      handle,
    };
    setDragLimits(null);
    setDragPreview(insideDraft || handle ? null : { left: `${point.left}%`, top: `${point.top}%`, width: "0%", height: "0%" });
  }

  function moveInteraction(event) {
    if (!interaction.current || interaction.current.pointerId !== event.pointerId) return;
    const point = toPoint(event);
    if (!point) return;
    const active = interaction.current;
    if (active.mode === "draw") {
      let limits = limitesRectanguloDesdePuntos(active.point, point, siteLength, siteWidth);
      if (limits) {
        const handle = `${point.x < active.point.x ? "w" : "e"}${point.y < active.point.y ? "n" : "s"}`;
        const anchor = toLimits({ x0: active.point.x, x1: active.point.x, y0: active.point.y, y1: active.point.y }, siteLength, siteWidth);
        limits = avoidResizeCollisions(anchor, limits, handle, getObstacleBounds(existingZones), siteLength, siteWidth);
      }
      setDragLimits(limits);
      setDragPreview({
        left: limits ? `${(Number(limits.largo_inicio) / siteLength) * 100}%` : `${active.point.left}%`,
        top: limits ? `${(Number(limits.ancho_inicio) / siteWidth) * 100}%` : `${active.point.top}%`,
        width: limits ? `${((Number(limits.largo_fin) - Number(limits.largo_inicio)) / siteLength) * 100}%` : "0%",
        height: limits ? `${((Number(limits.ancho_fin) - Number(limits.ancho_inicio)) / siteWidth) * 100}%` : "0%",
      });
      return;
    }
    const proposed = active.mode === "move"
      ? trasladarLimitesZona(active.startLimits, { x: point.x - active.point.x, y: point.y - active.point.y }, siteLength, siteWidth)
      : redimensionarLimitesZona(active.startLimits, active.handle, point, siteLength, siteWidth);
    const obstacles = getObstacleBounds(existingZones);
    const next = active.mode === "move"
      ? avoidMoveCollisions(active.startLimits, proposed, obstacles, siteLength, siteWidth)
      : avoidResizeCollisions(active.startLimits, proposed, active.handle, obstacles, siteLength, siteWidth);
    if (next) onChange(next);
  }

  function endInteraction(event) {
    if (!interaction.current || interaction.current.pointerId !== event.pointerId) return;
    const active = interaction.current;
    const end = toPoint(event);
    interaction.current = null;
    setDragPreview(null);
    setDragLimits(null);
    if (active.mode === "draw" && end) {
      let limits = limitesRectanguloDesdePuntos(active.point, end, siteLength, siteWidth);
      if (limits) {
        const handle = `${end.x < active.point.x ? "w" : "e"}${end.y < active.point.y ? "n" : "s"}`;
        const anchor = toLimits({ x0: active.point.x, x1: active.point.x, y0: active.point.y, y1: active.point.y }, siteLength, siteWidth);
        limits = avoidResizeCollisions(anchor, limits, handle, getObstacleBounds(existingZones), siteLength, siteWidth);
      }
      if (limits) onChange(limits);
    } else if (active.mode === "move" && end) {
      const proposed = trasladarLimitesZona(active.startLimits, { x: end.x - active.point.x, y: end.y - active.point.y }, siteLength, siteWidth);
      onChange(avoidMoveCollisions(active.startLimits, proposed, getObstacleBounds(existingZones), siteLength, siteWidth));
    } else if (active.mode === "resize" && end) {
      const proposed = redimensionarLimitesZona(active.startLimits, active.handle, end, siteLength, siteWidth);
      onChange(avoidResizeCollisions(active.startLimits, proposed, active.handle, getObstacleBounds(existingZones), siteLength, siteWidth));
    }
  }

  function cancelInteraction(event) {
    if (interaction.current?.pointerId !== event.pointerId) return;
    const active = interaction.current;
    interaction.current = null;
    if (active.mode !== "draw" && active.startLimits) onChange(active.startLimits);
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
      <p className="zone-bounds-instructions">Dibuje un área en el plano o ajuste sus medidas. Después puede arrastrarla o cambiar su tamaño desde los bordes y las esquinas.</p>
      {hasDimensions ? (
        <div className="zone-bounds-layout">
          <div
            ref={canvasRef}
            className="zone-bounds-canvas"
            style={{ aspectRatio: `${siteLength} / ${siteWidth}`, backgroundImage }}
            onPointerDown={startInteraction}
            onPointerMove={moveInteraction}
            onPointerUp={endInteraction}
            onPointerCancel={cancelInteraction}
            role="group"
            aria-label={`Editor del plano para una zona de ${siteLength.toFixed(2)} por ${siteWidth.toFixed(2)} metros`}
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
                <span>{Number(zone.numero) || zones.indexOf(zone) + 1}</span>
              </div>
            ))}
            {previewRectangle && (
              <div className="zone-bounds-draft" data-zone-draft="true" style={previewRectangle}>
                <span>{zoneNumber || ""}</span>
                {["nw", "n", "ne", "e", "se", "s", "sw", "w"].map((handle) => (
                  <button
                    key={handle}
                    type="button"
                    className={`zone-bounds-handle zone-bounds-handle--${handle}`}
                    data-zone-handle={handle}
                    aria-label={`Ajustar borde ${({ nw: "superior izquierdo", n: "superior", ne: "superior derecho", e: "derecho", se: "inferior derecho", s: "inferior", sw: "inferior izquierdo", w: "izquierdo" })[handle]}`}
                      tabIndex={0}
                    onKeyDown={(event) => {
                      if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
                      event.preventDefault();
                      const step = event.shiftKey ? 0.1 : MIN_ZONE_SIZE;
                      const horizontalEdge = handle.includes("w") ? Number(values.largo_inicio) : Number(values.largo_fin);
                      const verticalEdge = handle.includes("n") ? Number(values.ancho_inicio) : Number(values.ancho_fin);
                      const point = {
                        x: event.key === "ArrowLeft" ? horizontalEdge - step : event.key === "ArrowRight" ? horizontalEdge + step : horizontalEdge,
                        y: event.key === "ArrowUp" ? verticalEdge - step : event.key === "ArrowDown" ? verticalEdge + step : verticalEdge,
                      };
                      const proposed = redimensionarLimitesZona(values, handle, point, siteLength, siteWidth);
                      const next = avoidResizeCollisions(values, proposed, handle, getObstacleBounds(existingZones), siteLength, siteWidth);
                      if (next) onChange(next);
                    }}
                  />
                ))}
              </div>
            )}
          </div>
          <div className="zone-bounds-measures">
            <div className="zone-form-axis-grid">
              {[
                { title: "Largo desde la entrada", axis: "largo", start: "largo_inicio", end: "largo_fin" },
                { title: "Ancho desde el lado izquierdo", axis: "ancho", start: "ancho_inicio", end: "ancho_fin" },
              ].map(({ title, axis, start, end }) => (
                <fieldset className="zone-form-axis" key={axis}>
                  <legend>{title}</legend>
                  {[[start, "Comienza en"], [end, "Termina en"]].map(([field, label]) => (
                    <div key={field}>
                      <label className="form-label" htmlFor={`zone-${field}`}>{label} (m) *</label>
                      <input
                        id={`zone-${field}`}
                        type="number"
                        step="0.01"
                        min="0"
                        max={axis === "largo" ? siteLength : siteWidth}
                        className={`form-control${campoError === field || campoError === "dimensiones" ? " is-invalid" : ""}`}
                        aria-invalid={campoError === field || campoError === "dimensiones"}
                        value={values[field]}
                        onChange={(event) => onChange(avoidFieldCollision(values, field, event.target.value, getObstacleBounds(existingZones)))}
                        required
                      />
                    </div>
                  ))}
                </fieldset>
              ))}
            </div>
            <p className="zone-bounds-help">Los campos y el rectángulo se actualizan entre sí.</p>
          </div>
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
            {etiquetaZona(zone, zones.indexOf(zone) + 1)}
            </span>
          )) : <span className="zone-bounds-legend-empty">Aún no hay otras zonas delimitadas.</span>}
          <span className="zone-bounds-legend-item">
            <span className="zone-bounds-legend-swatch is-draft" aria-hidden="true" />
            {zoneNumber ? `${zoneNumber} · ` : ""}{zoneName?.trim() || "Zona nueva o en edición"}
          </span>
        </div>
      )}
      <p className="zone-bounds-overlap-note">Al dibujar, mover o ajustar una zona, el plano detiene el rectángulo al llegar al límite de otra zona.</p>
      {readoutLimits && (
        <p className="zone-bounds-readout" aria-live="polite">
          Largo: {Number(readoutLimits.largo_inicio).toFixed(2)}–{Number(readoutLimits.largo_fin).toFixed(2)} m · Ancho: {Number(readoutLimits.ancho_inicio).toFixed(2)}–{Number(readoutLimits.ancho_fin).toFixed(2)} m
        </p>
      )}
    </div>
  );
}

export default ZoneBoundsEditor;
