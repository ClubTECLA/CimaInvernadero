import React, { useCallback, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export const SIN_SELECCION = "__sin_seleccion__";

function FiltroMultiple({ id, etiqueta, opciones, seleccionados, onChange, etiquetaTodos }) {
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const [abierto, setAbierto] = useState(false);
  const [posicion, setPosicion] = useState(null);
  const seleccionActiva = Array.isArray(seleccionados) ? seleccionados.map(String) : [];
  const ninguno = seleccionActiva.includes(SIN_SELECCION);
  const todos = !ninguno && seleccionActiva.length === 0;
  const seleccionadosValidos = seleccionActiva.filter((idOpcion) =>
    opciones.some((opcion) => String(opcion.id) === idOpcion),
  );

  const cerrar = useCallback(() => setAbierto(false), []);

  const actualizarPosicion = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const gap = 6;
    const margen = 12;
    const ancho = Math.min(Math.max(rect.width, 208), window.innerWidth - margen * 2);
    const altoMaximo = Math.min(320, window.innerHeight - margen * 2);
    const espacioAbajo = window.innerHeight - rect.bottom - margen - gap;
    const espacioArriba = rect.top - margen - gap;
    const abreArriba = espacioAbajo < Math.min(220, altoMaximo) && espacioArriba > espacioAbajo;
    const alto = Math.max(32, Math.min(altoMaximo, abreArriba ? espacioArriba : espacioAbajo));
    setPosicion({
      left: Math.max(margen, Math.min(rect.left, window.innerWidth - ancho - margen)),
      width: ancho,
      maxHeight: alto,
      ...(abreArriba
        ? { bottom: window.innerHeight - rect.top + gap }
        : { top: rect.bottom + gap }),
    });
  }, []);

  useLayoutEffect(() => {
    if (!abierto) return undefined;
    actualizarPosicion();
    const handlePointerDown = (event) => {
      if (!rootRef.current?.contains(event.target) && !menuRef.current?.contains(event.target)) cerrar();
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        cerrar();
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("resize", actualizarPosicion);
    window.addEventListener("scroll", actualizarPosicion, true);
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("resize", actualizarPosicion);
      window.removeEventListener("scroll", actualizarPosicion, true);
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [abierto, actualizarPosicion, cerrar]);

  if (opciones.length <= 1) {
    const valorUnico = opciones[0]?.nombre || "Sin opciones disponibles";
    return (
      <div className="filter-multiple filter-multiple-single">
        <label id={`${id}-label`} htmlFor={`${id}-unico`}>{etiqueta}</label>
        <button
          id={`${id}-unico`}
          className="filter-multiple-trigger filter-multiple-trigger-disabled"
          type="button"
          disabled
          aria-label={`${etiqueta}: ${valorUnico}`}
        >
          <span>{valorUnico}</span>
        </button>
      </div>
    );
  }

  function nombreVisible(opcion) {
    const nombre = String(opcion.nombre ?? "").trim();
    return etiqueta === "Zona" && /^\d+$/.test(nombre) ? `Zona ${nombre}` : nombre;
  }

  const textoSeleccion = todos
    ? "Todos"
    : ninguno
      ? "Ninguno seleccionado"
      : seleccionadosValidos.length === 1
      ? nombreVisible(opciones.find((opcion) => String(opcion.id) === seleccionadosValidos[0]) || {}) || etiquetaTodos
      : `${seleccionadosValidos.length} seleccionados`;

  function alternarOpcion(idOpcion, marcada) {
    const idComoTexto = String(idOpcion);
    const baseSeleccion = todos ? opciones.map((opcion) => String(opcion.id)) : seleccionadosValidos;
    const siguiente = marcada
      ? [...new Set([...baseSeleccion, idComoTexto])]
      : baseSeleccion.filter((valor) => valor !== idComoTexto);
    if (siguiente.length === 0) onChange([SIN_SELECCION]);
    else onChange(siguiente.length === opciones.length ? [] : siguiente);
  }

  const menu = abierto && posicion && createPortal(
    <div
      ref={menuRef}
      id={`${id}-menu`}
      className="filter-multiple-menu filter-multiple-menu-portal"
      role="group"
      aria-labelledby={`${id}-label`}
      style={posicion}
    >
      <label className={`filter-multiple-option filter-multiple-all${todos ? " is-selected" : ""}`}>
        <input type="checkbox" checked={todos} onChange={() => onChange(todos ? [SIN_SELECCION] : [])} />
        <span>{etiquetaTodos}</span>
        <small>{todos ? "Quitar todos" : "Seleccionar todos"}</small>
      </label>
      {opciones.map((opcion) => {
        const marcado = todos || seleccionadosValidos.includes(String(opcion.id));
        return (
          <label className={`filter-multiple-option${marcado ? " is-selected" : ""}`} key={opcion.id}>
            <input
              type="checkbox"
              checked={marcado}
              onChange={(event) => alternarOpcion(opcion.id, event.target.checked)}
            />
            <span>{nombreVisible(opcion)}</span>
          </label>
        );
      })}
      {opciones.length === 0 && <div className="filter-multiple-empty">No hay opciones disponibles.</div>}
    </div>,
    document.body,
  );

  return (
    <div className="filter-multiple" ref={rootRef}>
      <label id={`${id}-label`} htmlFor={`${id}-trigger`}>{etiqueta}</label>
      <button
        id={`${id}-trigger`}
        ref={triggerRef}
        type="button"
        className={`filter-multiple-trigger${abierto ? " is-open" : ""}`}
        aria-label={`${etiqueta}: ${todos ? etiquetaTodos : textoSeleccion}`}
        aria-haspopup="true"
        aria-expanded={abierto}
        aria-controls={`${id}-menu`}
        onClick={() => setAbierto((valor) => !valor)}
      >
        <span>{textoSeleccion}</span>
        <span className="filter-multiple-chevron" aria-hidden="true">▾</span>
      </button>
      {menu}
    </div>
  );
}

export default FiltroMultiple;
