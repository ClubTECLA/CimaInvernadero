import React, { useState, useEffect, useCallback } from "react";
import Container from "react-bootstrap/Container";
import Row from "react-bootstrap/Row";
import Col from "react-bootstrap/Col";
import Table from "react-bootstrap/Table";

import { API_URL, fetchJson } from "../../utils/api";
import { parsearFechaHora } from "../../utils/fechaHora";
import { useLocation } from "../../context/LocationContext";
import { useAuth } from "../../context/AuthContext";
import LocationSelect from "../ui/LocationSelect";
import DateTime24Input from "./DateTime24Input";
import GraficaLecturas from "./GraficasLecturas";
import FiltroMultiple, { SIN_SELECCION } from "./FiltroMultiple";
import { DEMO_HOME, demoHomeFixture, getDemoHistoryForFilters, getDemoLocationFixtureId } from "../../demo/monitorinHomeFixture";
import { descargarLecturasDemo } from "../../utils/exportarLecturasDemo";
import { descargarBlob } from "../../utils/descargarBlob";

import { CiExport } from "react-icons/ci";
import { FiArrowDown, FiArrowUp, FiChevronsUp } from "react-icons/fi";

const comparadorEspanol = new Intl.Collator("es", { sensitivity: "base", numeric: true });

function fechaHoraLocal(valor) {
  const fecha = new Date(valor.getTime() - valor.getTimezoneOffset() * 60_000);
  return fecha.toISOString().slice(0, 16);
}

function ordenarPorNombre(elementos, campo) {
  return [...elementos].sort((a, b) => comparadorEspanol.compare(a[campo] || "", b[campo] || ""));
}

function formatearValorLectura(valor) {
  if (valor === null || valor === undefined || String(valor).trim() === "") return "—";
  const numero = Number(valor);
  return Number.isFinite(numero)
    ? new Intl.NumberFormat("es-MX", { maximumFractionDigits: 2 }).format(numero)
    : String(valor);
}

function agregarFiltrosMultiples(params, nombre, valores) {
  const valoresParaApi = valores.includes(SIN_SELECCION) ? ["-1"] : valores;
  valoresParaApi.forEach((valor) => params.append(nombre, valor));
}

function nombreSensorLectura(lectura, mostrarIds = true) {
  const esOrigenGenerico = (valor) => ["origen no registrado", "sensor sin identificar", "sin sensor identificado"]
    .includes(String(valor || "").trim().toLocaleLowerCase("es-MX"));
  const nombre = [lectura.nombre_personalizado, lectura.nombre_mostrar, lectura.sensor_nombre]
    .map((valor) => String(valor || "").trim())
    .find((valor) => valor && !esOrigenGenerico(valor));
  if (nombre) return nombre;

  const modelo = [lectura.sensor_modelo, lectura.sensor]
    .map((valor) => String(valor || "").trim())
    .find((valor) => valor && !esOrigenGenerico(valor));
  const idRegistrado = lectura.sensor_catalog_id ?? lectura.sensor_id;
  const idSensor = idRegistrado === null || idRegistrado === undefined ? "" : String(idRegistrado).trim();
  if (modelo && idSensor) return mostrarIds ? `${modelo} ${idSensor}` : modelo;
  if (modelo) return modelo;
  return idSensor && mostrarIds ? `Sensor ${idSensor}` : "Sensor sin identificar";
}

function detalleSensorLectura(lectura) {
  return lectura.sensor_identificador || lectura.sensor_serie || (lectura.sensor && lectura.sensor_id ? `ID ${lectura.sensor_id}` : "");
}

function fechaHoraParaApi(valor, esFechaFinal = false) {
  if (!valor) return "";
  const fecha = new Date(valor);
  if (esFechaFinal) fecha.setSeconds(59, 999);
  return fecha.toISOString();
}

function Datos() {
  const { ubicaciones, ubicacionId } = useLocation();
  const sesion = useAuth();
  const isAuthenticated = Boolean(sesion?.isAuthenticated);
  const [lecturas, setLecturas] = useState([]);
  const [dispositivos, setDispositivos] = useState([]);
  const [tiposDato, setTiposDato] = useState([]);
  const [zonas, setZonas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [cargandoFiltros, setCargandoFiltros] = useState(true);
  const [filtrosCargados, setFiltrosCargados] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [error, setError] = useState(null);
  const [errorFiltros, setErrorFiltros] = useState(null);
  const [pagina, setPagina] = useState(1);
  const [ordenColumna, setOrdenColumna] = useState("created_at");
  const [direccionOrden, setDireccionOrden] = useState("desc");
  const [filasPorPagina, setFilasPorPagina] = useState(10);
  const [totalPaginas, setTotalPaginas] = useState(1);
  const [totalRegistros, setTotalRegistros] = useState(0);
  const [lecturasGrafica, setLecturasGrafica] = useState([]);
  const [reintentoLecturas, setReintentoLecturas] = useState(0);

  const [fechasPredeterminadas] = useState(() => {
    const fechaFin = new Date();
    const fechaInicio = new Date(fechaFin.getTime() - 24 * 60 * 60 * 1000);
    return {
      inicio: fechaHoraLocal(fechaInicio),
      fin: fechaHoraLocal(fechaFin),
    };
  });
  const [filtroDispositivos, setFiltroDispositivos] = useState([]);
  const [filtroTiposDato, setFiltroTiposDato] = useState([]);
  const [filtroZonas, setFiltroZonas] = useState([]);
  const [filtroUbicacion, setFiltroUbicacion] = useState(ubicacionId);
  const [filtroFechaFin, setFiltroFechaFin] = useState(fechasPredeterminadas.fin);
  const [filtroFechaInicio, setFiltroFechaInicio] = useState(fechasPredeterminadas.inicio);
  const hayFiltrosParaLimpiar = Boolean(
    filtroDispositivos.length || filtroTiposDato.length || filtroZonas.length || filtroFechaInicio || filtroFechaFin,
  );
  const ubicacionMuestraId = DEMO_HOME ? getDemoLocationFixtureId(filtroUbicacion, ubicaciones) : filtroUbicacion;
  const ubicacionParaFiltrarDemo = filtroUbicacion && !ubicacionMuestraId ? "__sin_muestra__" : ubicacionMuestraId;
  const zonasDeUbicacion = zonas.filter((zona) => !filtroUbicacion || String(zona.ubicacion_id) === String(DEMO_HOME ? ubicacionParaFiltrarDemo : filtroUbicacion));
  const idsZonasDeUbicacion = new Set(zonasDeUbicacion.map((zona) => String(zona.id)));
  const dispositivosDeUbicacion = dispositivos.filter((dispositivo) => !filtroUbicacion || idsZonasDeUbicacion.has(String(dispositivo.zona_id)));

  const cargarFiltros = useCallback(async (signal) => {
    setCargandoFiltros(true);
    setFiltrosCargados(false);
    setErrorFiltros(null);
    if (DEMO_HOME) {
      setDispositivos(demoHomeFixture.nodes);
      setTiposDato(demoHomeFixture.dataTypes);
      setZonas(demoHomeFixture.zones);
      setFiltrosCargados(true);
      setCargandoFiltros(false);
      return;
    }
    try {
      const [datosDispositivos, datosTipos, datosZonas] = await Promise.all([
        fetchJson(`${API_URL}/api/dispositivos`, { signal }),
        fetchJson(`${API_URL}/api/catalogos/tipos-dato`, { signal }),
        fetchJson(`${API_URL}/api/catalogos/zonas`, { signal }),
      ]);
      if (signal?.aborted) return;
      setDispositivos(datosDispositivos);
      setTiposDato(datosTipos);
      setZonas(datosZonas);
      setFiltrosCargados(true);
    } catch (err) {
      if (err.name !== "AbortError") setErrorFiltros("No fue posible cargar los filtros. Puede intentarlo de nuevo.");
    } finally {
      if (!signal?.aborted) setCargandoFiltros(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    cargarFiltros(controller.signal);
    return () => controller.abort();
  }, [cargarFiltros]);

  useEffect(() => {
    if (ubicacionId && String(filtroUbicacion) !== String(ubicacionId)) {
      setFiltroUbicacion(ubicacionId);
      setFiltroZonas([]);
      setFiltroDispositivos([]);
    }
  }, [ubicacionId, filtroUbicacion]);

  useEffect(() => {
    setPagina(1);
  }, [
    filtroDispositivos,
    filtroTiposDato,
    filtroZonas,
    filtroFechaInicio,
    filtroFechaFin,
    filtroUbicacion,
  ]);

  useEffect(() => {
    setCargando(true);
    setError(null);
    setLecturasGrafica([]);
    const controller = new AbortController();

    const timer = setTimeout(async () => {
      if (DEMO_HOME) {
        const resultadosFiltrados = getDemoHistoryForFilters({
          locationId: ubicacionParaFiltrarDemo,
          nodeIds: filtroDispositivos,
          typeIds: filtroTiposDato,
          zoneIds: filtroZonas,
          start: filtroFechaInicio,
          end: filtroFechaFin,
        });
        const campoDemo = {
          nodo: (lectura) => lectura.dispositivo || "",
          nombre: nombreSensorLectura,
          tipo_dato: (lectura) => lectura.tipo_dato || "",
          valor: (lectura) => Number(lectura.dato),
          zona: (lectura) => lectura.zona || "",
          created_at: (lectura) => parsearFechaHora(lectura.created_at)?.getTime() ?? 0,
        }[ordenColumna];
        const resultados = [...resultadosFiltrados].sort((a, b) => {
          const valorA = campoDemo(a);
          const valorB = campoDemo(b);
          const comparacion = ordenColumna === "valor"
            ? (valorA - valorB)
            : ordenColumna === "created_at"
              ? (valorA - valorB)
              : comparadorEspanol.compare(String(valorA), String(valorB));
          return direccionOrden === "asc" ? comparacion : -comparacion;
        });
        setLecturas(resultados.slice((pagina - 1) * filasPorPagina, pagina * filasPorPagina));
        setLecturasGrafica(resultados.slice(0, 100));
        setTotalPaginas(Math.max(1, Math.ceil(resultados.length / filasPorPagina)));
        setTotalRegistros(resultados.length);
        setError(null);
        setCargando(false);
        return;
      }
      const params = new URLSearchParams();
      agregarFiltrosMultiples(params, "dispositivo_id", filtroDispositivos);
      agregarFiltrosMultiples(params, "tipo_dato_id", filtroTiposDato);
      agregarFiltrosMultiples(params, "zona_id", filtroZonas);
      if (filtroUbicacion) params.append("ubicacion_id", filtroUbicacion);
      if (filtroFechaInicio) params.append("fecha_inicio", fechaHoraParaApi(filtroFechaInicio));
      if (filtroFechaFin) params.append("fecha_fin", fechaHoraParaApi(filtroFechaFin, true));
      params.append("page", pagina);
      params.append("limit", filasPorPagina);
      params.append("ordenar_por", ordenColumna);
      params.append("direccion", direccionOrden);

      try {
        const datos = await fetchJson(
          `${API_URL}/api/lecturas?${params.toString()}`,
          { signal: controller.signal },
        );
        setLecturas(datos.datos);
        setTotalPaginas(datos.total_paginas);
        setTotalRegistros(Number(datos.total) || 0);
        const paramsGrafica = new URLSearchParams(params);
        paramsGrafica.set("page", "1");
        paramsGrafica.set("limit", "100");
        try {
          const datosGrafica = await fetchJson(
            `${API_URL}/api/lecturas?${paramsGrafica.toString()}`,
            { signal: controller.signal },
          );
          if (!controller.signal.aborted) setLecturasGrafica(datosGrafica.datos || []);
        } catch (errorGrafica) {
          if (errorGrafica.name !== "AbortError") setLecturasGrafica([]);
        }
      } catch (err) {
        if (err.name !== "AbortError") {
          setLecturas([]);
          setLecturasGrafica([]);
          setError(err.message || "No fue posible cargar las lecturas");
        }
      } finally {
        if (!controller.signal.aborted) setCargando(false);
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    filtroDispositivos,
    filtroTiposDato,
    filtroZonas,
    filtroFechaInicio,
    filtroFechaFin,
    filtroUbicacion,
    ubicacionParaFiltrarDemo,
    pagina,
    filasPorPagina,
    ordenColumna,
    direccionOrden,
    reintentoLecturas,
  ]);

  function reiniciarFiltros() {
    setFiltroDispositivos([]);
    setFiltroTiposDato([]);
    setFiltroZonas([]);
    setFiltroFechaInicio("");
    setFiltroFechaFin("");
  }

  function alternarOrden(campo) {
    const direccionSiguiente = ordenColumna === campo
      ? (direccionOrden === "asc" ? "desc" : "asc")
      : (campo === "created_at" ? "desc" : "asc");
    setOrdenColumna(campo);
    setDireccionOrden(direccionSiguiente);
    setPagina(1);
  }

  function alternarDireccionOrden() {
    setDireccionOrden((direccion) => direccion === "asc" ? "desc" : "asc");
    setPagina(1);
  }

  function encabezadoOrdenable(titulo, campo, className = "") {
    const activo = ordenColumna === campo;
    const direccionSiguiente = activo && direccionOrden === "asc" ? "descendente" : "ascendente";
    const IconoOrden = activo
      ? (direccionOrden === "asc" ? FiArrowUp : FiArrowDown)
      : FiChevronsUp;
    const ariaSort = activo ? (direccionOrden === "asc" ? "ascending" : "descending") : "none";
    return <th className={className} aria-sort={ariaSort} key={campo}>
      <button type="button" className={`reading-sort-button${activo ? " is-active" : ""}`} onClick={() => alternarOrden(campo)} aria-label={`Ordenar por ${titulo}, ${direccionSiguiente}`} title={`Ordenar por ${titulo}`}>
        <span>{titulo}</span><IconoOrden aria-hidden="true" />
      </button>
    </th>;
  }

  function generarBotonesPagina() {
    const paginas = new Set([1, totalPaginas]);
    for (
      let numero = Math.max(1, pagina - 1);
      numero <= Math.min(totalPaginas, pagina + 1);
      numero += 1
    ) {
      paginas.add(numero);
    }

    const ordenadas = [...paginas].sort((a, b) => a - b);
    return ordenadas.reduce((resultado, numero, indice) => {
      if (indice > 0 && numero - ordenadas[indice - 1] > 1) {
        resultado.push("...");
      }
      resultado.push(numero);
      return resultado;
    }, []);
  }

  function obtenerParametrosExportacion() {
    const params = new URLSearchParams();
    agregarFiltrosMultiples(params, "dispositivo_id", filtroDispositivos);
    agregarFiltrosMultiples(params, "tipo_dato_id", filtroTiposDato);
    agregarFiltrosMultiples(params, "zona_id", filtroZonas);
    if (filtroUbicacion) params.append("ubicacion_id", filtroUbicacion);
    if (filtroFechaInicio) params.append("fecha_inicio", fechaHoraParaApi(filtroFechaInicio));
    if (filtroFechaFin) params.append("fecha_fin", fechaHoraParaApi(filtroFechaFin, true));
    return params;
  }

  async function handleExportar() {
    if (cargando || totalRegistros === 0) return;

    if (DEMO_HOME) {
      const resultados = getDemoHistoryForFilters({
        locationId: ubicacionParaFiltrarDemo,
        nodeIds: filtroDispositivos,
        typeIds: filtroTiposDato,
        zoneIds: filtroZonas,
        start: filtroFechaInicio,
        end: filtroFechaFin,
      });
      const ubicacionDemo = demoHomeFixture.locations.find((item) => String(item.id) === String(ubicacionParaFiltrarDemo));
      const ubicacionNombre = ubicaciones.find((item) => String(item.id) === String(filtroUbicacion))?.nombre || ubicacionDemo?.nombre || "Todas";
      const lecturasExportables = resultados.map((lectura) => {
        const nodo = demoHomeFixture.nodes.find((item) => String(item.id) === String(lectura.dispositivo_id));
        return {
          ...lectura,
          ubicacion: ubicacionNombre,
          tipo_alimentacion: nodo?.tipo_alimentacion,
          bateria_actual: nodo?.bateria_porcentaje,
          largo: nodo?.largo,
          ancho: nodo?.ancho,
          altura: nodo?.altura,
        };
      });
      const etiquetas = (ids, opciones, campoNombre) => ids.includes(SIN_SELECCION)
        ? "Ninguno"
        : ids.length
          ? ids.map((id) => opciones.find((item) => String(item.id) === String(id))?.[campoNombre] || `ID ${id}`).join(", ")
          : "Todos";
      const filtros = [
        ["Ubicación", ubicacionNombre],
        ["Zona", etiquetas(filtroZonas, zonasDeUbicacion, "zona")],
        ["Nodo", etiquetas(filtroDispositivos, dispositivosDeUbicacion, "nombre")],
        ["Sensor o punto", "Todos"],
        ["Tipo de dato", etiquetas(filtroTiposDato, tiposDato, "nombre")],
        ["Fecha inicial", filtroFechaInicio || "Sin límite"],
        ["Fecha final", filtroFechaFin || "Sin límite"],
      ];

      setExportando(true);
      setError(null);
      try {
        await descargarLecturasDemo({ lecturas: lecturasExportables, filtros });
      } catch (err) {
        setError(err.message || "No fue posible preparar el archivo de Excel");
      } finally {
        setExportando(false);
      }
      return;
    }

    const params = obtenerParametrosExportacion();
    setExportando(true);
    setError(null);

    try {
      const res = await fetch(
        `${API_URL}/api/lecturas/exportar?${params.toString()}`,
      );

      if (!res.ok) {
        const datos = await res.json().catch(() => null);
        throw new Error(datos?.error || "No fue posible exportar las lecturas");
      }

      const blob = await res.blob();
      const selloFecha = new Date().toISOString().slice(0, 19).replace("T", "_").replace(/:/g, "-");
      descargarBlob(blob, `lecturas_invernadero_${selloFecha}.xlsx`);
    } catch (err) {
      setError(err.message);
    } finally {
      setExportando(false);
    }
  }

  return (
    <section className="monitorin-history">
      <Container className="data-page monitorin-history__page">
        <Container className="data-section data-page-section monitorin-history__hero">
          <Row className="align-items-center g-3">
            <Col xs={12} md>
                <h1>Historial de lecturas</h1>
                <p>
                En esta sección se muestran las mediciones registradas por los
                nodos registrados en el sitio.
              </p>
            </Col>
            <Col xs="auto" className="monitorin-history__export-col">
              <button
                className="add-button datos-export-button"
                onClick={handleExportar}
                disabled={cargando || exportando || totalRegistros === 0}
                title={
                  totalRegistros === 0
                    ? "No hay lecturas para exportar"
                    : DEMO_HOME
                      ? "Descargue las lecturas de muestra con los filtros seleccionados"
                      : "Descargue las lecturas con los filtros seleccionados"
                }
              >
                <CiExport /> {exportando ? "Preparando Excel…" : "Exportar Excel"}
              </button>
            </Col>
          </Row>
        </Container>

        {cargandoFiltros && (
          <div className="status-message" role="status">Cargando filtros de búsqueda…</div>
        )}
        {errorFiltros && (
          <div className="alert alert-danger filter-load-error" role="alert">
            <span>{errorFiltros}</span>
            <button type="button" className="btn btn-outline-success btn-sm" onClick={() => cargarFiltros()}>
              Reintentar
            </button>
          </div>
        )}
        {filtrosCargados && <Container className="filter-section data-page-section card-component monitorin-history__filters">
          <div className="filter-section-title">
            <h2>Filtros de búsqueda</h2>
            {hayFiltrosParaLimpiar && (
              <button className="filter-reset-button" onClick={reiniciarFiltros}>Limpiar filtros</button>
            )}
          </div>
          <Row className="filter-fields-row">
            <Col className="filter">
              <LocationSelect id="ubicacion" value={filtroUbicacion} onChange={(value) => { setFiltroUbicacion(value); setFiltroZonas([]); setFiltroDispositivos([]); }} label="Ubicación" bloquearSiUnica />
            </Col>
            <Col className="filter">
              <FiltroMultiple
                id="dispositivo"
                etiqueta="Nodo"
                etiquetaTodos="Todos los nodos"
                opciones={ordenarPorNombre(dispositivosDeUbicacion, "nombre").map((d) => ({ id: d.id, nombre: d.nombre }))}
                seleccionados={filtroDispositivos}
                onChange={setFiltroDispositivos}
              />
            </Col>
            <Col className="filter">
              <FiltroMultiple
                id="tipo_dato"
                etiqueta="Tipo de dato"
                etiquetaTodos="Todos los tipos"
                opciones={ordenarPorNombre(tiposDato, "nombre").map((t) => ({ id: t.id, nombre: t.nombre }))}
                seleccionados={filtroTiposDato}
                onChange={setFiltroTiposDato}
              />
            </Col>
            <Col className="filter">
              <FiltroMultiple
                id="tipo_zona"
                etiqueta="Zona"
                etiquetaTodos="Todas las zonas"
                opciones={ordenarPorNombre(zonasDeUbicacion, "zona").map((t) => ({ id: t.id, nombre: t.zona }))}
                seleccionados={filtroZonas}
                onChange={setFiltroZonas}
              />
            </Col>
            <Col className="filter filter-date-time">
              <label htmlFor="fecha_inicio">Fecha y hora inicial</label>
              <DateTime24Input
                id="fecha_inicio"
                label="Fecha y hora inicial"
                onChange={setFiltroFechaInicio}
                value={filtroFechaInicio}
                maxValue={filtroFechaFin}
              />
            </Col>
            <Col className="filter filter-date-time">
              <label htmlFor="fecha_fin">Fecha y hora final</label>
              <DateTime24Input
                id="fecha_fin"
                label="Fecha y hora final"
                onChange={setFiltroFechaFin}
                value={filtroFechaFin}
                minValue={filtroFechaInicio}
              />
            </Col>
          </Row>
        </Container>}

        {!cargando && !error && <GraficaLecturas lecturas={lecturasGrafica} />}

        {/* TABLA*/}
        <Container className="all-section data-page-section card-component monitorin-history__records">
          <div className="lecturas-title">
            <div className="lecturas-title-copy">
              <h2>Lecturas registradas</h2>
              <span className="records-total">
                {totalRegistros.toLocaleString("es-MX")} registros encontrados
              </span>
            </div>
            <label className="page-size-control">
              <span>Mostrar</span>
              <select
                aria-label="Cantidad de lecturas por página"
                value={filasPorPagina}
                onChange={(event) => {
                  setFilasPorPagina(Number(event.target.value));
                  setPagina(1);
                }}
              >
                {[10, 25, 50, 100].map((cantidad) => (
                  <option key={cantidad} value={cantidad}>{cantidad}</option>
                ))}
              </select>
              <span>por página</span>
            </label>
          </div>

          <div className="reading-mobile-sort" aria-label="Orden de las lecturas">
            <label htmlFor="orden-lecturas">Ordenar por</label>
            <select id="orden-lecturas" value={ordenColumna} onChange={(event) => alternarOrden(event.target.value)}>
              <option value="created_at">Fecha y hora</option>
              <option value="nodo">Nodo</option>
              <option value="nombre">Nombre</option>
              <option value="tipo_dato">Tipo de dato</option>
              <option value="valor">Valor</option>
              <option value="zona">Zona</option>
            </select>
            <button type="button" onClick={alternarDireccionOrden} aria-label={`Orden ${direccionOrden === "asc" ? "ascendente" : "descendente"}`}>
              {direccionOrden === "asc" ? <FiArrowUp aria-hidden="true" /> : <FiArrowDown aria-hidden="true" />}
              <span>{direccionOrden === "asc" ? "Ascendente" : "Descendente"}</span>
            </button>
          </div>

          <div className="table-section">
            <Table className="lecturas-table">
              <thead className="table-head">
                <tr>
                  {encabezadoOrdenable("Nodo", "nodo")}
                  {encabezadoOrdenable("Nombre", "nombre")}
                  {encabezadoOrdenable("Tipo de dato", "tipo_dato", "d-none d-md-table-cell")}
                  {encabezadoOrdenable("Valor", "valor")}
                  {encabezadoOrdenable("Zona", "zona", "reading-zone d-none d-md-table-cell")}
                  {encabezadoOrdenable("Fecha y hora", "created_at", "d-none d-md-table-cell")}
                </tr>
              </thead>
              <tbody className="table-body">
                {cargando ? (
                  <tr>
                    <td colSpan={7} className="text-center">
                      Cargando...
                    </td>
                  </tr>
                ) : error ? (
                  <tr>
                    <td colSpan={7}>
                      <div className="table-error-state" role="alert">
                        <span>{error}</span>
                        <button type="button" className="btn btn-outline-success btn-sm" onClick={() => setReintentoLecturas((actual) => actual + 1)}>
                          Reintentar
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : lecturas.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center">
                      No hay lecturas
                    </td>
                  </tr>
                ) : (
                  lecturas.map((l) => (
                    <tr key={l.id}>
                      <td data-label="Nodo">{l.dispositivo}</td>
                      <td className="reading-source" data-label="Sensor">
                        <span>{nombreSensorLectura(l, isAuthenticated)}</span>
                        {isAuthenticated && detalleSensorLectura(l) && <small className="reading-source-detail">{detalleSensorLectura(l)}</small>}
                      </td>
                      <td className="d-none d-md-table-cell">{l.tipo_dato}</td>
                      <td data-label="Medición">
                        <span className="reading-type-mobile">{l.tipo_dato}</span>
                        <span>{formatearValorLectura(l.dato)} {l.unidad}</span>
                      </td>
                      <td className="reading-zone d-none d-md-table-cell">{l.zona}</td>
                      <td className="reading-time-full d-none d-md-table-cell">
                        {parsearFechaHora(l.created_at)?.toLocaleString("es-MX", {
                          timeZone: "America/Tijuana",
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        }) || "Sin fecha"}
                      </td>
                      <td className="reading-time-mobile d-md-none" data-label="Fecha y hora">
                        {parsearFechaHora(l.created_at)?.toLocaleString("es-MX", {
                          timeZone: "America/Tijuana",
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        }) || "Sin fecha"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </Table>
          </div>

          {totalPaginas > 1 && (
            <div className="pagination-footer">
              <div className="pagination-section" aria-label="Paginación de lecturas">
              <button
                className="pagination-btn"
                aria-label="Página anterior"
                onClick={() => setPagina((p) => p - 1)}
                disabled={pagina === 1}
              >
                ←
              </button>

              {generarBotonesPagina().map((btn, i) =>
                btn === "..." ? (
                  <span key={`ellipsis-${i}`} className="pagination-ellipsis" aria-hidden="true">…</span>
                ) : (
                  <button
                    key={btn}
                    className={`pagination-btn ${pagina === btn ? "activo" : ""}`}
                    aria-label={`Página ${btn}`}
                    aria-current={pagina === btn ? "page" : undefined}
                    onClick={() => setPagina(btn)}
                  >
                    {btn}
                  </button>
                ),
              )}

              <button
                className="pagination-btn"
                aria-label="Página siguiente"
                onClick={() => setPagina((p) => p + 1)}
                disabled={pagina === totalPaginas}
              >
                →
              </button>
              </div>
            </div>
          )}
        </Container>
      </Container>
    </section>
  );
}

export default Datos;
