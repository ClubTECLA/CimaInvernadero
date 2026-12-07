import { useEffect, useRef, useState } from "react";
import Modal from "react-bootstrap/Modal";
import { FiImage, FiTrash2, FiUpload } from "react-icons/fi";

import { API_URL, getAssetUrl } from "../../utils/api";
import { fetchAuth } from "../../utils/fetchAuth";

async function leerRespuesta(respuesta, mensaje) {
  const datos = await respuesta.json().catch(() => null);
  if (!respuesta.ok) throw new Error(datos?.error || mensaje);
  return datos;
}

function medidaVisual(valor) {
  if (valor === "" || valor === null || valor === undefined) return "";
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero.toFixed(2) : String(valor);
}

function medidaNormalizada(valor) {
  if (valor === "") return "";
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero.toFixed(2) : valor;
}

function SelectorImagen({ id, titulo, ayuda, archivo, rutaGuardada, alt, vacio, etiquetaQuitar, onChange, onClear }) {
  const [vistaPrevia, setVistaPrevia] = useState("");

  useEffect(() => {
    if (!archivo) {
      setVistaPrevia("");
      return undefined;
    }
    const url = URL.createObjectURL(archivo);
    setVistaPrevia(url);
    return () => URL.revokeObjectURL(url);
  }, [archivo]);

  const rutaVista = vistaPrevia || (rutaGuardada ? getAssetUrl(rutaGuardada) : "");

  return (
    <section className="location-image-field" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="location-image-title">{titulo}</h3>
      <div className="location-image-picker">
        <input
          id={id}
          className="visually-hidden location-image-input"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-describedby={`${id}-help ${id}-filename`}
          onChange={(event) => onChange(event.target.files?.[0] || null)}
        />
        <label className="location-image-button" htmlFor={id}>
          <FiUpload aria-hidden="true" />
          {archivo ? "Elegir otra imagen" : "Seleccionar imagen"}
        </label>
        <span id={`${id}-filename`} className="location-image-filename" title={archivo?.name || undefined} aria-live="polite">
          {archivo?.name || (rutaGuardada ? "Se conservará la imagen actual" : "Ningún archivo seleccionado")}
        </span>
        {(archivo || rutaGuardada) && <button type="button" className="location-image-clear" onClick={onClear}>
          <FiTrash2 aria-hidden="true" />{etiquetaQuitar}
        </button>}
      </div>
      <p id={`${id}-help`} className="location-image-help">{ayuda}</p>
      {rutaVista ? (
        <figure className="location-image-preview">
          <img src={rutaVista} alt={alt} />
          <figcaption>{archivo ? "Vista previa de la nueva imagen" : "Imagen actual"}</figcaption>
        </figure>
      ) : (
        <div className="location-image-empty">
          <FiImage aria-hidden="true" />
          <span>{vacio}</span>
        </div>
      )}
    </section>
  );
}

function UbicacionesForm({ show, onHide, onGuardado, componente }) {
  const [formulario, setFormulario] = useState({ nombre: "", largo: "", ancho: "", altura: "", descripcion: "", image_path: "", map_image_path: "" });
  const [imagen, setImagen] = useState(null);
  const [imagenPlano, setImagenPlano] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [campoError, setCampoError] = useState("");
  const errorRef = useRef(null);

  useEffect(() => {
    if (!error) return;
    requestAnimationFrame(() => {
      errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      errorRef.current?.focus({ preventScroll: true });
    });
  }, [error]);

  useEffect(() => {
    if (!show) return;
    setFormulario({
      nombre: componente?.nombre || "",
      largo: medidaVisual(componente?.largo),
      ancho: medidaVisual(componente?.ancho),
      altura: medidaVisual(componente?.altura),
      descripcion: componente?.descripcion || "",
      image_path: componente?.image_path || "",
      map_image_path: componente?.map_image_path || "",
    });
    setImagen(null);
    setImagenPlano(null);
    setError("");
    setCampoError("");
  }, [show, componente]);

  function cambiar(campo, valor) { setFormulario((actual) => ({ ...actual, [campo]: valor })); setError(""); setCampoError(""); }

  async function guardar() {
    if (componente && !Number.isInteger(Number(componente.id))) {
      setError("No se puede guardar una ubicación de muestra. Actualice la lista y seleccione una ubicación real.");
      return;
    }
    setCampoError("");
    if (!formulario.nombre.trim()) { setCampoError("nombre"); return setError("El nombre es obligatorio"); }
    const medidaInvalida = ["largo", "ancho", "altura"].find((campo) => !formulario[campo] || Number(formulario[campo]) <= 0);
    if (medidaInvalida) { setCampoError(medidaInvalida); return setError("Indique largo, ancho y altura con valores mayores que cero"); }
    setGuardando(true);
    setError("");
    try {
      async function subirImagen(archivo) {
        const datosImagen = new FormData();
        datosImagen.append("imagen", archivo);
        const subida = await fetchAuth(`${API_URL}/api/uploads/catalogos`, { method: "POST", body: datosImagen });
        return (await leerRespuesta(subida, "No fue posible cargar la imagen")).image_path;
      }
      const imagePath = imagen ? await subirImagen(imagen) : formulario.image_path || null;
      const mapImagePath = imagenPlano ? await subirImagen(imagenPlano) : formulario.map_image_path || null;
      const respuesta = await fetchAuth(componente ? `${API_URL}/api/catalogos/ubicaciones/${componente.id}` : `${API_URL}/api/catalogos/ubicaciones`, {
        method: componente ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...formulario, largo: Number(medidaNormalizada(formulario.largo)), ancho: Number(medidaNormalizada(formulario.ancho)), altura: Number(medidaNormalizada(formulario.altura)), image_path: imagePath, map_image_path: mapImagePath }),
      });
      const ubicacionGuardada = await leerRespuesta(respuesta, "No fue posible guardar la ubicación");
      const imagenesAnteriores = [componente?.image_path, componente?.map_image_path];
      const imagenesActuales = [imagePath, mapImagePath];
      const imagenesDesvinculadas = [...new Set(imagenesAnteriores.filter((ruta) => ruta && !imagenesActuales.includes(ruta)))];
      await Promise.allSettled(imagenesDesvinculadas.map((image_path) => fetchAuth(`${API_URL}/api/uploads/dispositivos`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image_path }),
      })));
      await onGuardado(ubicacionGuardada);
      onHide();
    } catch (e) { setError(e.message); } finally { setGuardando(false); }
  }

  return <Modal show={show} onHide={onHide} size="xl" dialogClassName="location-editor-dialog" contentClassName="location-editor-content">
    <Modal.Header closeButton><Modal.Title>{componente ? "Editar ubicación" : "Registrar ubicación"}</Modal.Title></Modal.Header>
    <Modal.Body>
      <div className="location-editor-intro">{componente ? "Actualice los datos del espacio, su imagen y la distribución de zonas." : "Registre un espacio para organizar sus zonas y los nodos que pertenecen a él."}</div>
      {error && <div ref={errorRef} className="alert alert-danger form-validation-alert" role="alert" tabIndex={-1}>{error}</div>}
      <section className="location-form-section" aria-labelledby="location-details-heading">
        <div className="location-form-section-heading"><h3 id="location-details-heading">Datos del espacio</h3><p>Nombre y medidas que identifican esta ubicación.</p></div>
        <label className="form-label fw-bold" htmlFor="location-name">Nombre <span aria-hidden="true">*</span></label>
        <input id="location-name" className={`form-control mb-3${campoError === "nombre" ? " is-invalid" : ""}`} aria-invalid={campoError === "nombre"} value={formulario.nombre} onChange={(e) => cambiar("nombre", e.target.value)} placeholder="Ej.: Invernadero norte" />
        <div className="location-dimensions-grid">
          {[['largo', 'Largo (m)'], ['ancho', 'Ancho (m)'], ['altura', 'Altura (m)']].map(([campo, etiqueta]) => <div key={campo}>
            <label className="form-label" htmlFor={`location-${campo}`}>{etiqueta} <span aria-hidden="true">*</span></label><input id={`location-${campo}`} type="number" min="0.01" step="0.01" inputMode="decimal" className={`form-control${campoError === campo ? " is-invalid" : ""}`} aria-invalid={campoError === campo} value={formulario[campo]} onChange={(e) => cambiar(campo, e.target.value)} onBlur={(e) => cambiar(campo, medidaNormalizada(e.target.value))} />
          </div>)}
        </div>
        <label className="form-label fw-bold" htmlFor="location-description">Descripción <span className="location-label-optional">Opcional</span></label>
        <textarea id="location-description" className="form-control" rows="3" maxLength="500" value={formulario.descripcion} onChange={(e) => cambiar("descripcion", e.target.value)} placeholder="Agregue una descripción breve del espacio." />
      </section>
      <section className="location-form-section location-images-section" aria-labelledby="location-images-heading">
        <div className="location-form-section-heading"><h3 id="location-images-heading">Imágenes del espacio</h3><p>Ambas son opcionales; puede usar una imagen para el lugar y otra para el plano de zonas.</p></div>
      <div className="location-image-fields">
        <SelectorImagen
          id="ubicacion-imagen-general"
          titulo="Imagen del lugar (opcional)"
          ayuda="JPG, PNG o WebP. Tamaño máximo: 8 MB."
          archivo={imagen}
          rutaGuardada={formulario.image_path}
          alt={`Imagen de ${formulario.nombre || "la ubicación"}`}
          vacio="La imagen del lugar aparecerá aquí."
          etiquetaQuitar="Quitar imagen"
          onChange={setImagen}
          onClear={() => { setImagen(null); cambiar("image_path", ""); }}
        />
        <SelectorImagen
          id="ubicacion-imagen-plano"
          titulo="Plano del lugar (opcional)"
          ayuda="Se usa como fondo al mostrar las zonas. JPG, PNG o WebP; máximo 8 MB."
          archivo={imagenPlano}
          rutaGuardada={formulario.map_image_path}
          alt={`Plano de zonas de ${formulario.nombre || "la ubicación"}`}
          vacio="Se mostrará una ilustración genérica hasta que agregue un plano."
          etiquetaQuitar="Usar plano predeterminado"
          onChange={setImagenPlano}
          onClear={() => { setImagenPlano(null); cambiar("map_image_path", ""); }}
        />
      </div>
      </section>
    </Modal.Body>
    <Modal.Footer><button className="btn btn-outline-secondary" onClick={onHide} disabled={guardando}>Cancelar</button><button className="btn btn-success" onClick={guardar} disabled={guardando}>{guardando ? "Guardando…" : componente ? "Guardar cambios" : "Crear ubicación"}</button></Modal.Footer>
  </Modal>;
}

export default UbicacionesForm;
