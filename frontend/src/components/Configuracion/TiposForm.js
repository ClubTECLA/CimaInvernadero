import { useState, useEffect } from "react";
import Modal from "react-bootstrap/Modal";

import { fetchAuth } from "../../utils/fetchAuth";
import { API_URL, fetchJson } from "../../utils/api";
import { iconoTipoDato } from "../../utils/tipoDatoIconos";

function TiposForm({ show, onHide, onGuardado, componente }) {
  const esEdicion = !!componente;
  const [nombre, setNombre] = useState("");
  const [categoria, setCategoria] = useState("SENSOR");
  const [tiposDato, setTiposDato] = useState([]);
  const [cargandoTiposDato, setCargandoTiposDato] = useState(false);
  const [tiposDatoSeleccionados, setTiposDatoSeleccionados] = useState([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!show) return;

    setCargandoTiposDato(true);
    fetchJson(`${API_URL}/api/catalogos/tipos-dato`)
      .then(setTiposDato)
      .catch((fetchError) => setError(fetchError.message || "No fue posible cargar los tipos de dato"))
      .finally(() => setCargandoTiposDato(false));

    if (componente) {
      setNombre(componente.nombre || "");
      setCategoria(componente.categoria || "SENSOR");
      setTiposDatoSeleccionados((componente.tipo_dato_ids || []).map(Number));
    } else {
      limpiarForm();
    }
  }, [show, componente]);

  async function handleGuardar() {
    if (!nombre.trim()) {
      setError("El nombre es obligatorio");
      return;
    }
    if (categoria === "SENSOR" && tiposDatoSeleccionados.length === 0) {
      setError("Seleccione al menos un tipo de dato para este sensor");
      return;
    }

    setGuardando(true);
    setError(null);

    try {
      const body = { nombre: nombre.trim(), categoria, tipo_dato_ids: categoria === "SENSOR" ? tiposDatoSeleccionados : [] };

      const res = await fetchAuth(
        esEdicion
          ? `${API_URL}/api/catalogos/tipos-dispositivo/${componente.id}`
          : `${API_URL}/api/catalogos/tipos-dispositivo`,
        {
          method: esEdicion ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );

      if (!res.ok) {
        const datos = await res.json();
        setError(datos.error);
        return;
      }

      limpiarForm();
      onGuardado(esEdicion ? componente.id : null);
      onHide();
    } catch (error) {
      setError(error.message || "Error al guardar el tipo de dispositivo");
    } finally {
      setGuardando(false);
    }
  }

  function limpiarForm() {
    setNombre("");
    setCategoria("SENSOR");
    setTiposDatoSeleccionados([]);
  }

  return (
    <Modal show={show} onHide={onHide} size="lg" dialogClassName="tipo-dispositivo-modal">
      <Modal.Header closeButton>
        <Modal.Title>
          {esEdicion
            ? `Editar tipo de ${categoria === "SENSOR" ? "sensor" : "actuador"}`
            : `Registrar tipo de ${categoria === "SENSOR" ? "sensor" : "actuador"}`}
        </Modal.Title>
      </Modal.Header>
      <Modal.Body className="tipo-dispositivo-form">
        {error && <div className="alert alert-danger form-validation-alert" role="alert">{error}</div>}
        <p className="tipo-dispositivo-intro">
          Cree un tipo reutilizable del catálogo. Después podrá asignarlo a uno o más nodos; este formulario no registra todavía una unidad instalada.
        </p>

        <div className="form-group mb-3">
          <label className="form-label fw-bold" htmlFor="device-type-category">Tipo de componente *</label>
          <select
            id="device-type-category"
            className="form-select"
            value={categoria}
            onChange={(e) => {
              setCategoria(e.target.value);
              if (e.target.value !== "SENSOR") setTiposDatoSeleccionados([]);
            }}
          >
            <option value="SENSOR">Sensor</option>
            <option value="ACTUADOR">Actuador</option>
          </select>
          <small className="form-text">{categoria === "SENSOR" ? "Un sensor mide variables del entorno; elija qué puede reportar este modelo." : "Un actuador ejecuta acciones, como abrir una válvula o encender una bomba."}</small>
        </div>

        <div className="form-group mb-3">
          <label className="form-label fw-bold" htmlFor="device-type-name">Nombre o modelo *</label>
          <input
            id="device-type-name"
            type="text"
            className="form-control"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder={categoria === "SENSOR" ? "Ej: DHT22" : "Ej: Bomba de riego"}
          />
          <small className="form-text">Este nombre aparecerá en el catálogo al asignar el componente a un nodo.</small>
        </div>

        {categoria === "SENSOR" && (
          <fieldset className="form-group mb-3 tipo-dato-selector">
            <legend className="tipo-dato-selector-heading"><span>Variables que puede medir *</span><strong>{tiposDatoSeleccionados.length} {tiposDatoSeleccionados.length === 1 ? "seleccionada" : "seleccionadas"}</strong></legend>
            <p className="tipo-dato-selector-hint">Seleccione todas las variables que este modelo de sensor puede reportar.</p>
            <div className="tipo-dato-options">
            {cargandoTiposDato ? <p className="tipo-dato-empty" role="status">Cargando variables…</p> : tiposDato.length ? tiposDato.map((tipoDato) => {
              const Icono = iconoTipoDato(tipoDato.icono, tipoDato.nombre);
              return (
              <label className="tipo-dato-option" key={tipoDato.id}>
                <input
                  type="checkbox"
                  aria-label={`${tipoDato.nombre}${tipoDato.unidad ? ` (${tipoDato.unidad})` : ""}`}
                  checked={tiposDatoSeleccionados.includes(Number(tipoDato.id))}
                  onChange={(event) => setTiposDatoSeleccionados((actuales) => event.target.checked
                    ? [...new Set([...actuales, Number(tipoDato.id)])]
                    : actuales.filter((id) => id !== Number(tipoDato.id)))}
                />
                <span className="tipo-dato-option-icon" aria-hidden="true"><Icono /></span>
                <span className="tipo-dato-option-copy">
                  <strong>{tipoDato.nombre}</strong>
                  <small>{tipoDato.unidad || "Sin unidad"}</small>
                </span>
              </label>
            );
            }) : <p className="tipo-dato-empty">No hay variables configuradas todavía.</p>}
            </div>
          </fieldset>
        )}

      </Modal.Body>

      <Modal.Footer>
        <button
          className="btn btn-secondary"
          onClick={() => {
            limpiarForm();
            onHide();
          }}
          disabled={guardando}
        >
          Cancelar
        </button>
        <button
          className="btn btn-success"
          onClick={handleGuardar}
          disabled={guardando}
        >
          {guardando ? "Guardando..." : "Guardar"}
        </button>
      </Modal.Footer>
    </Modal>
  );
}

export default TiposForm;
