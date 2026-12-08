import { useState, useEffect } from "react";
import Modal from "react-bootstrap/Modal";

import { fetchAuth } from "../../utils/fetchAuth";
import { API_URL } from "../../utils/api";
import { ICONOS_TIPO_DATO, iconoTipoDato } from "../../utils/tipoDatoIconos";

function UnidadForm({ show, onHide, onGuardado, componente }) {
  const esEdicion = !!componente;
  const [nombre, setNombre] = useState("");
  const [unidad, setUnidad] = useState("");
  const [icono, setIcono] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const IconoAutomatico = iconoTipoDato(null, nombre);

  useEffect(() => {
    if (!show) return;

    if (componente) {
      setNombre(componente.nombre || "");
      setUnidad(componente.unidad || "");
      setIcono(componente.icono || null);
    } else {
      limpiarForm();
    }
  }, [show, componente]);

  async function handleGuardar() {
    if (!nombre || !unidad) {
      setError("El nombre y unidad son obligatorios");
      return;
    }

    setGuardando(true);
    setError(null);

    try {
      const res = await fetchAuth(
        esEdicion
          ? `${API_URL}/api/catalogos/tipos-dato/${componente.id}`
          : `${API_URL}/api/catalogos/tipos-dato`,
        {
          method: esEdicion ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nombre,
            unidad,
            icono,
          }),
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
      setError("Error al guardar el tipo de dato");
    } finally {
      setGuardando(false);
    }
  }

  function limpiarForm() {
    setNombre("");
    setUnidad("");
    setIcono(null);
  }

  return (
    <Modal show={show} onHide={onHide} size="lg">
      <Modal.Header closeButton>
        <Modal.Title>
          {esEdicion ? "Editar tipo de dato" : "Registrar nuevo tipo de dato"}
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {error && <div className="alert alert-danger">{error}</div>}

        <div className="form-group mb-3">
          <label className="form-label fw-bold">Nombre *</label>
          <input
            type="text"
            className="form-control"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Ej: Temperatura"
          />
        </div>
        <div className="form-group mb-3">
          <label className="form-label fw-bold">Unidad *</label>
          <input
            type="text"
            className="form-control"
            value={unidad}
            onChange={(e) => setUnidad(e.target.value)}
            placeholder="Ej: Cº"
          />
        </div>
        <fieldset className="unit-icon-picker">
          <legend>Icono para identificar el dato</legend>
          <p>Elija el símbolo que aparecerá junto a las lecturas. “Automático” lo determina por el nombre.</p>
          <div className="unit-icon-options" role="group" aria-label="Icono del tipo de dato">
            <button
              type="button"
              className={`unit-icon-option${icono === null ? " selected" : ""}`}
              aria-pressed={icono === null}
              onClick={() => setIcono(null)}
            >
              <IconoAutomatico aria-hidden="true" />
              <span>Automático</span>
            </button>
            {ICONOS_TIPO_DATO.map(({ id, nombre: etiqueta, Icono }) => (
              <button
                key={id}
                type="button"
                className={`unit-icon-option${icono === id ? " selected" : ""}`}
                aria-label={etiqueta}
                aria-pressed={icono === id}
                onClick={() => setIcono(id)}
              >
                <Icono aria-hidden="true" />
                <span>{etiqueta}</span>
              </button>
            ))}
          </div>
        </fieldset>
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

export default UnidadForm;
