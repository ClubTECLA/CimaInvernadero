import { useEffect, useState } from "react";
import nodeIllustration from "../../Assets/default-node-illustration.png";

export default function FallbackImage({ src, alt, className = "", showLabel = true }) {
  const [usingFallback, setUsingFallback] = useState(!src);

  useEffect(() => setUsingFallback(!src), [src]);

  return (
    <div
      className={`fallback-image${usingFallback ? " fallback-image--generic" : ""}`}
      role="img"
      aria-label={usingFallback ? `${alt}. Ilustración genérica de un nodo de monitoreo; no es una foto del equipo instalado.` : alt}
    >
      <img
        className={className}
        src={usingFallback ? nodeIllustration : src}
        alt=""
        aria-hidden="true"
        loading="lazy"
        onError={() => setUsingFallback(true)}
      />
      {usingFallback && showLabel && <span className="fallback-image-label">Imagen de referencia</span>}
    </div>
  );
}
