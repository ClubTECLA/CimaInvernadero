import React, { useState, useEffect, useRef } from "react";
import Container from "react-bootstrap/Container";
import Row from "react-bootstrap/Row";
import Col from "react-bootstrap/Col";

import { API_URL, fetchJson, getAssetUrl } from "../../utils/api";
import { useLocation } from "../../context/LocationContext";
import LocationSelect from "../ui/LocationSelect";

import PaginationControls from "../ui/PaginationControls";
import {
  FiChevronLeft,
  FiChevronRight,
  FiBattery,
  FiClock,
  FiFeather,
  FiMapPin,
  FiMaximize2,
  FiPower,
  FiZap,
} from "react-icons/fi";
import defaultNodeImage from "../../Assets/default-node-illustration.png";
import defaultSoilMapImage from "../../Assets/monitorin-greenhouse-plan-watercolor.webp";
import siteReferencePhoto from "../../Assets/monitorin-greenhouse-site-watercolor.webp";
import {
  estadoClases,
  estadoEtiquetas,
  mostrarIntervaloConfigurado,
  mostrarPorcentajeBateria,
  obtenerEstadosLeyendaMapa,
} from "../../utils/dispositivoFormatters";
import { iconoTipoDato } from "../../utils/tipoDatoIconos";

function leerDimensiones(ubicacion) {
  if (!ubicacion) return null;
  const dimensiones = [ubicacion.largo, ubicacion.ancho, ubicacion.altura].map(Number);
  return dimensiones.every(Number.isFinite) && dimensiones.every((medida) => medida > 0)
    ? dimensiones
    : null;
}

function etiquetaLectura(indice) {
  // The current API's `sensor` field is the component/model name, not the
  // install location. Keep a plain number until a user-facing point name exists.
  return `Punto ${indice + 1}`;
}

function formatearFechaHora(valor) {
  if (!valor) return "Sin dato";
  const fecha = new Date(valor);
  return Number.isNaN(fecha.getTime())
    ? "Sin dato"
    : fecha.toLocaleString("es-MX", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "numeric", minute: "2-digit" });
}

function Home() {
  const {
    ubicacionActual,
    seleccionarUbicacion,
    loading: ubicacionesCargando,
    error: errorUbicaciones,
  } = useLocation();
  const [lecturas, setLecturas] = useState([]);
  const [indicePromedios, setIndicePromedios] = useState(0);
  const [nodos, setNodos] = useState([]);
  const [actuadores, setActuadores] = useState([]);
  const [cargandoActuadores, setCargandoActuadores] = useState(true);
  const [errorActuadores, setErrorActuadores] = useState(null);
  const [nodoSeleccionado, setNodoSeleccionado] = useState(null);
  const [paginaLecturasNodo, setPaginaLecturasNodo] = useState(1);
  const [paginaActuadoresNodo, setPaginaActuadoresNodo] = useState(1);
  const solicitudLecturasId = useRef(0);
  const [lecturasNodo, setLecturasNodo] = useState([]);
  const [cargandoNodo, setCargandoNodo] = useState(false);
  const [errorNodo, setErrorNodo] = useState(null);
  const [errorNodos, setErrorNodos] = useState(null);
  const [errorLecturas, setErrorLecturas] = useState(null);
  const [reintentoNodos, setReintentoNodos] = useState(0);
  const [reintentoPromedio, setReintentoPromedio] = useState(0);

  const dimensionesSeleccionadas = leerDimensiones(ubicacionActual);
  const nodosDeUbicacion = ubicacionActual
    ? nodos.filter((nodo) => String(nodo.ubicacion_id) === String(ubicacionActual.id))
    : [];
  const nodosConUbicacion = nodosDeUbicacion.filter((nodo) => {
    if (!dimensionesSeleccionadas) return false;
    const [largoSitio, anchoSitio, alturaSitio] = dimensionesSeleccionadas;
    const largo = Number(nodo.largo);
    const ancho = Number(nodo.ancho);
    const altura = Number(nodo.altura);
    return (
      nodo.largo !== null && nodo.largo !== undefined && nodo.largo !== "" &&
      nodo.ancho !== null && nodo.ancho !== undefined && nodo.ancho !== "" &&
      nodo.altura !== null && nodo.altura !== undefined && nodo.altura !== "" &&
      Number.isFinite(largo) && Number.isFinite(ancho) && Number.isFinite(altura) &&
      largo >= 0 && largo <= largoSitio && ancho >= 0 && ancho <= anchoSitio &&
      altura >= 0 && altura <= alturaSitio
    );
  });
  const estadosVisiblesEnMapa = obtenerEstadosLeyendaMapa(nodosConUbicacion);
  const LECTURAS_POR_PAGINA = 3;
  const ACTUADORES_POR_PAGINA = 3;
  const actuadoresNodo = nodoSeleccionado
    ? actuadores.filter((actuador) => String(actuador.nodo_id) === String(nodoSeleccionado.id))
    : [];
  const promediosVisibles = lecturas.length > 3
    ? Array.from({ length: 3 }, (_, indice) => lecturas[(indicePromedios + indice) % lecturas.length])
    : [];
  const imagenPlano = getAssetUrl(ubicacionActual?.map_image_path);
  const fondoPlano = imagenPlano
    ? `url("${imagenPlano}"), url("${defaultSoilMapImage}")`
    : `url("${defaultSoilMapImage}")`;

  useEffect(() => setIndicePromedios(0), [ubicacionActual?.id]);

  useEffect(() => {
    const controller = new AbortController();
    setErrorNodos(null);
    fetchJson(`${API_URL}/api/dispositivos`, { signal: controller.signal })
      .then((datos) => {
        setNodos(datos.slice().sort((a, b) => a.id - b.id));
        setErrorNodos(null);
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          setNodos([]);
          setErrorNodos("Los nodos no están disponibles en este momento. Compruebe su conexión e inténtelo de nuevo.");
        }
      });
    return () => controller.abort();
  }, [reintentoNodos]);

  useEffect(() => {
    const controller = new AbortController();
    setCargandoActuadores(true);
    setErrorActuadores(null);
    fetchJson(`${API_URL}/api/dispositivos/actuadores`, { signal: controller.signal })
      .then((datos) => {
        setActuadores(Array.isArray(datos) ? datos : []);
        setErrorActuadores(null);
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          setActuadores([]);
          setErrorActuadores("No fue posible consultar los actuadores.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setCargandoActuadores(false);
      });
    return () => controller.abort();
  }, []);

  async function seleccionarNodo(nodo) {
    if (!nodo || String(nodoSeleccionado?.id) === String(nodo.id)) {
      solicitudLecturasId.current += 1;
      setNodoSeleccionado(null);
      setLecturasNodo([]);
      setPaginaLecturasNodo(1);
      setPaginaActuadoresNodo(1);
      setCargandoNodo(false);
      setErrorNodo(null);
      return;
    }
    const solicitudId = ++solicitudLecturasId.current;
    setNodoSeleccionado(nodo);
    setLecturasNodo([]);
    setPaginaLecturasNodo(1);
    setPaginaActuadoresNodo(1);
    setCargandoNodo(true);
    setErrorNodo(null);
    const [lecturasResultado] = await Promise.allSettled([
      fetchJson(`${API_URL}/api/lecturas/ultimas?dispositivo_id=${nodo.id}`),
    ]);
    if (solicitudId !== solicitudLecturasId.current) return;
    if (lecturasResultado.status === "fulfilled") {
      setLecturasNodo(lecturasResultado.value.datos || []);
    } else {
      setErrorNodo(lecturasResultado.reason?.message || "No fue posible cargar las lecturas del nodo.");
    }
    setCargandoNodo(false);
  }

  function cambiarUbicacion(id) {
    seleccionarUbicacion(id);
    setLecturas([]);
    solicitudLecturasId.current += 1;
    setNodoSeleccionado(null);
    setLecturasNodo([]);
    setPaginaLecturasNodo(1);
    setPaginaActuadoresNodo(1);
    setCargandoNodo(false);
    setErrorNodo(null);
  }

  useEffect(() => {
    if (!ubicacionActual?.id) {
      if (!ubicacionesCargando) {
        setLecturas([]);
        setErrorLecturas(null);
      }
      return undefined;
    }
    let activo = true;
    async function fetchPromedio() {
      try {
        const filtroUbicacion = `?ubicacion_id=${encodeURIComponent(ubicacionActual.id)}`;
        const respuesta = await fetchJson(`${API_URL}/api/lecturas/promedio${filtroUbicacion}`);
        if (!activo) return;
        const promedios = Array.isArray(respuesta?.global?.datos)
          ? respuesta.global.datos
          : Array.isArray(respuesta?.datos) ? respuesta.datos : [];
        setLecturas(promedios);
        setErrorLecturas(null);
      } catch {
        if (activo) {
          setLecturas([]);
          setErrorLecturas("No fue posible cargar las lecturas de esta ubicación. Compruebe su conexión e inténtelo de nuevo.");
        }
      }
    }
    fetchPromedio();
    const intervalo = setInterval(fetchPromedio, 30000);
    return () => {
      activo = false;
      clearInterval(intervalo);
    };
  }, [ubicacionActual?.id, ubicacionesCargando, reintentoPromedio]);

  const lecturasPresentadas = (() => {
    const totalPorDato = new Map();
    const ordenadas = [...lecturasNodo].sort((a, b) =>
      String(a.tipo_dato || "").localeCompare(String(b.tipo_dato || ""), "es") ||
      Number(a.sensor_id || 0) - Number(b.sensor_id || 0),
    );
    ordenadas.forEach((lectura) => {
      const llave = lectura.tipo_dato_id || lectura.tipo_dato;
      totalPorDato.set(llave, (totalPorDato.get(llave) || 0) + 1);
    });
    const indices = new Map();
    return ordenadas.map((lectura) => {
      const llave = lectura.tipo_dato_id || lectura.tipo_dato;
      const indice = indices.get(llave) || 0;
      indices.set(llave, indice + 1);
      return {
        ...lectura,
        etiquetaPunto: totalPorDato.get(llave) > 1 ? etiquetaLectura(indice) : null,
        fechaVisible: lectura.captured_at || lectura.received_at || lectura.created_at || null,
        etiquetaFecha: lectura.captured_at ? "Medición" : "Recibida",
      };
    });
  })();
  const totalPaginasLecturasNodo = Math.max(1, Math.ceil(lecturasPresentadas.length / LECTURAS_POR_PAGINA));
  const lecturasNodoVisibles = lecturasPresentadas.slice(
    (paginaLecturasNodo - 1) * LECTURAS_POR_PAGINA,
    paginaLecturasNodo * LECTURAS_POR_PAGINA,
  );
  const totalPaginasActuadoresNodo = Math.max(1, Math.ceil(actuadoresNodo.length / ACTUADORES_POR_PAGINA));
  const actuadoresNodoVisibles = actuadoresNodo.slice(
    (paginaActuadoresNodo - 1) * ACTUADORES_POR_PAGINA,
    paginaActuadoresNodo * ACTUADORES_POR_PAGINA,
  );

  return (
    <main className="monitorin-home">
      {errorNodos && (
        <div className="monitorin-inline-alert" role="alert">
          <span>{errorNodos}</span>
          <button type="button" onClick={() => setReintentoNodos((intento) => intento + 1)}>Reintentar</button>
        </div>
      )}

      <Container className="home-section card-component home-plan-section monitorin-home__field">
        <div className="monitorin-home__hero">
          <div className="monitorin-home__hero-copy">
            <h1>Monitorin</h1>
            <p>El estado del invernadero y sus mediciones recientes.</p>
          </div>
          <LocationSelect id="home-location" className="home-location-selector monitorin-home__location" value={ubicacionActual?.id || ""} onChange={cambiarUbicacion} label="Ubicación" />
        </div>

        <div className="monitorin-home__map-heading">
          <div className="monitorin-home__site-description">
            <div><FiMapPin aria-hidden="true" /><h2>{ubicacionActual?.nombre || "Plano del invernadero"}</h2></div>
          </div>
        </div>
        <Row className="g-3 align-items-stretch home-plan-row monitorin-home__main-grid">
          <svg className="monitorin-home__botanical monitorin-home__botanical--left" viewBox="0 0 160 120" fill="none" aria-hidden="true">
            <path d="M7 111C48 91 64 67 151 12M42 91C25 91 15 82 11 67c17 0 28 7 31 21Zm31-20C60 67 55 55 58 40c15 8 22 19 19 31Zm25-16c-1-17 6-29 21-38 3 17-3 29-21 38Zm-28 1c14 1 25-5 33-19-16-2-27 4-33 19Zm-25 26c14 2 25-3 35-16-16-4-28 1-35 16Z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <svg className="monitorin-home__botanical monitorin-home__botanical--right" viewBox="0 0 160 120" fill="none" aria-hidden="true">
            <path d="M7 111C48 91 64 67 151 12M42 91C25 91 15 82 11 67c17 0 28 7 31 21Zm31-20C60 67 55 55 58 40c15 8 22 19 19 31Zm25-16c-1-17 6-29 21-38 3 17-3 29-21 38Zm-28 1c14 1 25-5 33-19-16-2-27 4-33 19Zm-25 26c14 2 25-3 35-16-16-4-28 1-35 16Z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <Col xl={7}>
            <div className="home-plan-frame monitorin-home__map" style={{ backgroundImage: fondoPlano }}>
              {!errorNodos && !errorUbicaciones && !ubicacionesCargando && ubicacionActual && nodosDeUbicacion.length === 0 && (
                <p className="home-map-empty" role="status">Todavía no hay nodos registrados en esta ubicación.</p>
              )}
              {!ubicacionActual && !ubicacionesCargando && !errorUbicaciones && (
                <p className="home-map-empty" role="status">Registre una ubicación para mostrar su plano y medidas.</p>
              )}
              {ubicacionActual && dimensionesSeleccionadas && nodosDeUbicacion.length > 0 && nodosConUbicacion.length === 0 && (
                <p className="home-map-empty" role="status">Los nodos registrados aparecerán aquí cuando tengan una posición válida en el plano.</p>
              )}
              <div className="home-node-layer" aria-label="Nodos del sitio">
                {nodosConUbicacion.map((nodo) => {
                  const seleccionado = String(nodoSeleccionado?.id) === String(nodo.id);
                  const estadoNormalizado = nodo.estado?.toUpperCase();
                  const claseEstado = estadoClases[estadoNormalizado] || "estado-inactivo";
                  const rutaImagenNodo = nodo.image_path_nodo || nodo.image_path;
                  const imagenNodo = rutaImagenNodo ? getAssetUrl(rutaImagenNodo) || defaultNodeImage : defaultNodeImage;
                  const left = Math.min(93, Math.max(7, (Number(nodo.largo) / dimensionesSeleccionadas[0]) * 100));
                  const top = Math.min(93, Math.max(7, (Number(nodo.ancho) / dimensionesSeleccionadas[1]) * 100));
                  return (
                    <button type="button" key={nodo.id}
                      className={`home-node-marker ${left < 50 ? "home-node-marker-label-right" : "home-node-marker-label-left"} ${claseEstado}${seleccionado ? " selected" : ""}`}
                      style={{ left: `${left}%`, top: `${top}%` }}
                      onClick={() => seleccionarNodo(nodo)} aria-pressed={seleccionado}
                      aria-label={`${nodo.nombre}. ${estadoEtiquetas[estadoNormalizado] || nodo.estado || "Estado sin dato"}. ${seleccionado ? "Deseleccionar nodo" : "Seleccionar para ver información"}.`}>
                      <img src={imagenNodo} alt="" aria-hidden="true" onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = defaultNodeImage; }} />
                      <span className="home-node-marker-name">{nodo.nombre}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </Col>
          <Col xl={5}>
            <aside className={`home-node-details monitorin-home__node-panel${nodoSeleccionado ? " has-selection" : ""}`} aria-live="polite">
              {nodoSeleccionado ? (
                <>
                  <div className="monitorin-home__node-heading">
                    <div className="monitorin-home__node-title">
                      <span className="monitorin-home__node-leaf"><FiFeather aria-hidden="true" /></span>
                      <div>
                        <span className={`estado-badge ${estadoClases[nodoSeleccionado.estado?.toUpperCase()] || "estado-inactivo"}`}>{estadoEtiquetas[nodoSeleccionado.estado?.toUpperCase()] || nodoSeleccionado.estado || "Sin estado"}</span>
                        <h2>{nodoSeleccionado.nombre}</h2>
                        {nodoSeleccionado.zona && <p><FiMapPin aria-hidden="true" /> {nodoSeleccionado.zona}</p>}
                      </div>
                    </div>
                  </div>
                  <section className="monitorin-home__telemetry" aria-label="Alimentación y comunicación del nodo">
                    <div className="monitorin-home__telemetry-item">
                      <span className="monitorin-home__telemetry-label"><FiPower aria-hidden="true" /> Alimentación</span>
                      <strong>{nodoSeleccionado.tipo_alimentacion === "CORRIENTE_DIRECTA" ? "Corriente directa" : "Batería"}</strong>
                    </div>
                    <div className="monitorin-home__telemetry-item">
                      <span className="monitorin-home__telemetry-label"><FiBattery aria-hidden="true" /> Nivel</span>
                      {nodoSeleccionado.tipo_alimentacion === "CORRIENTE_DIRECTA" ? <strong>Alimentación por cable</strong> : (() => {
                        const porcentaje = Number(nodoSeleccionado.bateria_porcentaje);
                        const porcentajeValido = nodoSeleccionado.bateria_porcentaje !== null && nodoSeleccionado.bateria_porcentaje !== undefined && nodoSeleccionado.bateria_porcentaje !== "" && Number.isFinite(porcentaje);
                        return <span className={`monitorin-home__battery${porcentajeValido && porcentaje <= 20 ? " is-low" : porcentajeValido && porcentaje <= 50 ? " is-medium" : ""}`} role="img" aria-label={`Batería: ${mostrarPorcentajeBateria(nodoSeleccionado.bateria_porcentaje)}`} title={mostrarPorcentajeBateria(nodoSeleccionado.bateria_porcentaje)}>
                          <span className="monitorin-home__battery-fill" style={{ width: porcentajeValido ? `${Math.max(0, Math.min(100, porcentaje))}%` : "0%" }} />
                          <span>{porcentajeValido ? mostrarPorcentajeBateria(nodoSeleccionado.bateria_porcentaje) : "?"}</span>
                        </span>;
                      })()}
                    </div>
                    <div className="monitorin-home__telemetry-item">
                      <span className="monitorin-home__telemetry-label"><FiClock aria-hidden="true" /> Frecuencia de registro</span>
                      <strong>{mostrarIntervaloConfigurado(nodoSeleccionado)}</strong>
                    </div>
                    <div className="monitorin-home__telemetry-item">
                      <span className="monitorin-home__telemetry-label"><FiClock aria-hidden="true" /> Última comunicación</span>
                      <strong>{nodoSeleccionado.ultima_comunicacion ? formatearFechaHora(nodoSeleccionado.ultima_comunicacion) : "Sin comunicación"}</strong>
                    </div>
                  </section>
                  <section className="home-node-latest-readings monitorin-home__readings">
                    <div className="monitorin-home__section-title">
                      <div><h3>Lecturas recientes</h3><p>Último valor de cada punto; los promedios generales aparecen abajo.</p></div>
                      {lecturasPresentadas.length > 0 && <span className="monitorin-home__section-count">{lecturasPresentadas.length}</span>}
                    </div>
                    {cargandoNodo ? <p className="home-node-readings-status">Cargando lecturas...</p>
                      : errorNodo ? <p className="home-node-readings-status error" role="alert">{errorNodo}</p>
                        : lecturasNodoVisibles.length ? <>
                          <div className="monitorin-home__reading-list">{lecturasNodoVisibles.map((lectura) => (
                          <article className="monitorin-home__reading" key={`${lectura.id || lectura.sensor_id || "origen"}-${lectura.tipo_dato_id || lectura.tipo_dato}`}>
                            {React.createElement(iconoTipoDato(lectura.tipo_dato_icono, lectura.tipo_dato), { className: "monitorin-home__reading-icon", "aria-hidden": true })}
                            <div>
                              <strong>{lectura.tipo_dato}</strong>
                              {(lectura.etiquetaPunto || lectura.fechaVisible) && <span>{lectura.etiquetaPunto && <em>{lectura.etiquetaPunto}</em>}{lectura.etiquetaPunto && lectura.fechaVisible ? " · " : ""}{lectura.fechaVisible && <time dateTime={lectura.fechaVisible}>{lectura.etiquetaFecha}: {formatearFechaHora(lectura.fechaVisible)}</time>}</span>}
                            </div>
                            <b>{lectura.dato} <small>{lectura.unidad}</small></b>
                          </article>
                          ))}</div>
                          {totalPaginasLecturasNodo > 1 && <div className="monitorin-home__pager">
                            <span className="monitorin-home__pager-range">{(paginaLecturasNodo - 1) * LECTURAS_POR_PAGINA + 1}–{Math.min(paginaLecturasNodo * LECTURAS_POR_PAGINA, lecturasPresentadas.length)} <span>de {lecturasPresentadas.length}</span></span>
                            <PaginationControls
                              className="monitorin-home__pager-controls"
                              page={paginaLecturasNodo}
                              pageCount={totalPaginasLecturasNodo}
                              onChange={setPaginaLecturasNodo}
                              ariaLabel="Paginación de lecturas del nodo"
                              previousLabel="Lecturas anteriores"
                              nextLabel="Más lecturas"
                            />
                          </div>}
                        </> : <p>Este nodo aún no tiene lecturas registradas.</p>}
                  </section>

                  <section className="monitorin-home__actuators" aria-labelledby="home-node-actuators-title">
                    <div className="monitorin-home__section-title">
                      <div><h3 id="home-node-actuators-title">Actuadores</h3><p>Estado de los equipos asociados a este nodo.</p></div>
                      {actuadoresNodo.length > 0 && <span className="monitorin-home__section-count">{actuadoresNodo.length}</span>}
                    </div>
                    {cargandoActuadores ? <p className="monitorin-home__section-empty" role="status">Cargando actuadores…</p>
                      : errorActuadores ? <p className="monitorin-home__section-empty" role="alert">{errorActuadores}</p>
                        : actuadoresNodoVisibles.length ? <>
                      {actuadoresNodoVisibles.map((actuador) => {
                        const estadoActual = String(actuador.estado || "").toUpperCase();
                        const estadoVisible = estadoActual === "OPERATIVO" && actuador.encendido !== null && actuador.encendido !== undefined
                          ? (actuador.encendido ? "Encendido" : "Apagado")
                          : (estadoEtiquetas[estadoActual] || actuador.estado || "Sin estado informado");
                        return <div className="monitorin-home__actuator" key={actuador.id}>
                          <span><FiZap aria-hidden="true" /> {actuador.nombre || actuador.tipo || "Actuador"}</span>
                          <strong className={actuador.encendido ? "is-on" : ""}>{estadoVisible}</strong>
                        </div>;
                      })}
                      {totalPaginasActuadoresNodo > 1 && <div className="monitorin-home__pager">
                        <span className="monitorin-home__pager-range">{(paginaActuadoresNodo - 1) * ACTUADORES_POR_PAGINA + 1}–{Math.min(paginaActuadoresNodo * ACTUADORES_POR_PAGINA, actuadoresNodo.length)} <span>de {actuadoresNodo.length}</span></span>
                        <PaginationControls
                          className="monitorin-home__pager-controls"
                          page={paginaActuadoresNodo}
                          pageCount={totalPaginasActuadoresNodo}
                          onChange={setPaginaActuadoresNodo}
                          ariaLabel="Paginación de actuadores del nodo"
                          previousLabel="Actuadores anteriores"
                          nextLabel="Más actuadores"
                        />
                      </div>}
                        </> : <p className="monitorin-home__section-empty">Este nodo no tiene actuadores asociados.</p>}
                  </section>
                </>
              ) : (
                <div className="home-node-details-empty">
                  <span className="monitorin-home__empty-sprout" aria-hidden="true"><FiMapPin /></span>
                  <h2>{ubicacionActual ? "Explore sus nodos" : "Su espacio de cultivo"}</h2>
                  <p>{ubicacionActual ? "Seleccione un marcador del plano para consultar su estado y las mediciones más recientes." : "El detalle de los nodos aparecerá aquí cuando haya una ubicación disponible."}</p>
                </div>
              )}
            </aside>
          </Col>
        </Row>
        {estadosVisiblesEnMapa.length > 0 && <div className="home-status-legend" role="group" aria-label="Estados de los nodos">
          <span className="home-status-legend__title">Estado de los nodos</span>
          {estadosVisiblesEnMapa.map(({ key, label, className }) => <span className="home-status-legend__item" key={key}><i className={`home-status-legend__swatch ${className}`} aria-hidden="true" />{label}</span>)}
        </div>}
      </Container>

      <Container className="home-section card-component home-average-section monitorin-home__averages" aria-label="Promedios del invernadero">
        <div className="monitorin-home__average-heading">
          <svg className="monitorin-home__average-mark" viewBox="0 0 48 48" fill="none" aria-hidden="true">
            <path d="M24 41V21m0 10C14 31 8 25 8 17c9 0 15 4 16 14Zm0-8c1-9 7-14 16-14 0 8-5 14-16 17Z" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div><h2>Promedios del invernadero</h2>
            <p>{ubicacionActual ? "Por tipo de dato · últimos 60 minutos" : "Elija una ubicación para consultar las condiciones del cultivo."}</p>
          </div>
        </div>
        {!ubicacionActual ? <p className="home-average-empty monitorin-home__average-empty" role="status">Los promedios aparecerán aquí cuando seleccione una ubicación.</p>
          : errorLecturas ? <div className="monitorin-inline-alert" role="alert"><span>{errorLecturas}</span><button type="button" onClick={() => setReintentoPromedio((intento) => intento + 1)}>Reintentar</button></div>
          : lecturas.length > 3 ? <div className="home-average-carousel monitorin-home__average-carousel">
            <button type="button" className="home-average-arrow" onClick={() => setIndicePromedios((indice) => (indice - 1 + lecturas.length) % lecturas.length)} aria-label="Ver promedios anteriores"><FiChevronLeft aria-hidden="true" /></button>
            <div className="home-average-cards" aria-live="polite">{promediosVisibles.map((lectura) => { const IconoDato = iconoTipoDato(lectura.tipo_dato_icono, lectura.tipo_dato); return <article className="home-average-card" key={lectura.tipo_dato_id || lectura.tipo_dato}><IconoDato aria-hidden="true" /><div><h3>{lectura.tipo_dato}</h3><strong>{lectura.promedio} <small>{lectura.unidad}</small></strong></div></article>; })}</div>
            <button type="button" className="home-average-arrow" onClick={() => setIndicePromedios((indice) => (indice + 1) % lecturas.length)} aria-label="Ver siguientes promedios"><FiChevronRight aria-hidden="true" /></button>
          </div> : lecturas.length > 0 ? <div className="home-average-static-cards" aria-live="polite">{lecturas.map((lectura) => { const IconoDato = iconoTipoDato(lectura.tipo_dato_icono, lectura.tipo_dato); return <article className="home-average-card" key={lectura.tipo_dato_id || lectura.tipo_dato}><IconoDato aria-hidden="true" /><div><h3>{lectura.tipo_dato}</h3><strong>{lectura.promedio} <small>{lectura.unidad}</small></strong></div></article>; })}</div>
            : <p className="home-average-empty" role="status">No hay lecturas suficientes de esta ubicación durante los últimos 60 minutos para calcular promedios.</p>}
      </Container>

      <Container className="home-section card-component home-description-section monitorin-home__site" id="home">
        <Row className="align-items-center g-4">
          <Col md={7} className="home-header monitorin-home__site-copy order-md-2">
            <span className="monitorin-home__eyebrow">Sitio</span>
            <h2>{ubicacionActual?.nombre || "Su invernadero"}</h2>
            <p>{ubicacionActual?.descripcion || "Monitoreo ambiental para acompañar el cuidado diario del cultivo."}</p>
            {ubicacionActual && <p className="monitorin-home__site-size"><FiMaximize2 aria-hidden="true" />
              <span><strong>Dimensiones del sitio</strong>{dimensionesSeleccionadas ? ` · ${dimensionesSeleccionadas.map((medida) => Number(medida).toFixed(2)).join(" × ")} m` : " · Sin registrar"}</span>
            </p>}
          </Col>
          <Col md={5} className="order-md-1">
            {ubicacionActual?.image_path ? <img src={getAssetUrl(ubicacionActual.image_path)} alt={`Vista de ${ubicacionActual.nombre}`} className="img-fluid invernadero-img" loading="lazy" onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = siteReferencePhoto; event.currentTarget.alt = "Vista general de referencia del invernadero."; }} />
          : <figure className="home-location-reference"><img src={siteReferencePhoto} alt="Ilustración de un invernadero entre árboles y plantas." className="img-fluid invernadero-img" loading="lazy" /><figcaption>Ilustración de referencia</figcaption></figure>}
          </Col>
        </Row>
      </Container>
    </main>
  );
}

export default Home;
