import React, { useState, useEffect, useRef } from "react";
import Container from "react-bootstrap/Container";
import Row from "react-bootstrap/Row";
import Col from "react-bootstrap/Col";

import { API_URL, fetchJson, getAssetUrl } from "../../utils/api";
import { parsearFechaHora } from "../../utils/fechaHora";
import { useLocation } from "../../context/LocationContext";
import LocationSelect from "../ui/LocationSelect";
import PaginationControls from "../ui/PaginationControls";

import {
  FiChevronLeft,
  FiChevronRight,
  FiBattery,
  FiClock,
  FiHelpCircle,
  FiMapPin,
  FiMaximize2,
  FiPower,
  FiZap,
} from "react-icons/fi";
import defaultNodeImage from "../../Assets/default-node-illustration.png";
import defaultSoilIllustration from "../../Assets/default-soil-illustration-v4.png";
import {
  estadoClases,
  estadoEtiquetas,
  mostrarIntervaloConfigurado,
  mostrarPorcentajeBateria,
  obtenerEstadosLeyendaMapa,
} from "../../utils/dispositivoFormatters";
import { iconoTipoDato } from "../../utils/tipoDatoIconos";
import { DEMO_HOME, demoHomeFixture, getDemoAveragesForLocation, getDemoLocationFixtureId, getDemoNodesForLocation, getDemoReadingsForNode } from "../../demo/monitorinHomeFixture";

const INTERVALO_ACTUALIZACION_NODOS_MS = 15000;
const INTERVALO_CARRUSEL_PROMEDIOS_MS = 5500;

function leerDimensiones(ubicacion) {
  if (!ubicacion) return null;
  const dimensiones = [ubicacion.largo, ubicacion.ancho, ubicacion.altura].map(Number);
  return dimensiones.every(Number.isFinite) && dimensiones.every((medida) => medida > 0)
    ? dimensiones
    : null;
}

function etiquetaSensorLectura(lectura) {
  const idValor = lectura.sensor_catalog_id ?? lectura.sensor_id;
  const id = idValor === null || idValor === undefined || String(idValor).trim() === ""
    ? ""
    : String(idValor).trim();
  const modelo = String(lectura.sensor_modelo || "").trim();
  const nombre = String(lectura.sensor_nombre_personalizado || lectura.nombre_personalizado || lectura.sensor_nombre || lectura.sensor || "").trim();
  const nombreGenerico = ["sensor", "sensor sin identificar", "origen no registrado"].includes(nombre.toLocaleLowerCase("es-MX"));
  const nombreGeneradoPorApi = modelo && id && [
    `${modelo} ${id}`,
    `${modelo} #${id}`,
  ].some((valor) => nombre.toLocaleLowerCase("es-MX") === valor.toLocaleLowerCase("es-MX"));
  const base = nombre && !nombreGenerico && !nombreGeneradoPorApi ? nombre : modelo || (nombreGenerico ? "" : nombre) || "Sensor";
  if (!id) return base === "Sensor" ? "Sensor sin identificar" : base;
  if (new RegExp(`(?:#|\\s)${id}$`).test(base)) return base;
  return `${base} #${id}`;
}

function formatearFechaHora(valor) {
  if (!valor) return "Sin dato";
  const fecha = parsearFechaHora(valor);
  return !fecha
    ? "Sin dato"
    : fecha.toLocaleString("es-MX", { timeZone: "America/Tijuana", day: "2-digit", month: "2-digit", year: "2-digit", hour: "numeric", minute: "2-digit", hour12: true });
}

function tarjetaPromedio(lectura) {
  const IconoDato = iconoTipoDato(lectura.tipo_dato_icono, lectura.tipo_dato);
  const clave = lectura.tipo_dato_id || lectura.tipo_dato;
  return <article className="home-average-card" key={clave}>
    <IconoDato aria-hidden="true" />
    <div>
      <h3>{lectura.tipo_dato}</h3>
      <strong>{lectura.promedio} <small>{lectura.unidad}</small></strong>
    </div>
  </article>;
}

function Home() {
  const {
    ubicaciones,
    ubicacionActual,
    seleccionarUbicacion,
    loading: ubicacionesCargando,
    error: errorUbicaciones,
  } = useLocation();
  const ubicacionDemoId = DEMO_HOME
    ? getDemoLocationFixtureId(ubicacionActual?.id, ubicaciones)
    : null;
  const [lecturas, setLecturas] = useState(() => DEMO_HOME ? getDemoAveragesForLocation(demoHomeFixture.locations[0].id) : []);
  const [indicePromedios, setIndicePromedios] = useState(0);
  const [pausarCarruselPromedios, setPausarCarruselPromedios] = useState(false);
  const [movimientoReducido, setMovimientoReducido] = useState(false);
  const [nodos, setNodos] = useState(() => DEMO_HOME ? demoHomeFixture.nodes : []);
  const [actuadores, setActuadores] = useState(() => DEMO_HOME ? demoHomeFixture.actuators : []);
  const [cargandoActuadores, setCargandoActuadores] = useState(!DEMO_HOME);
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
    ? (DEMO_HOME ? getDemoNodesForLocation(ubicacionDemoId) : nodos.filter((nodo) => String(nodo.ubicacion_id) === String(ubicacionActual.id)))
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
  const centrarPlanoSinSeleccion = !nodoSeleccionado && Boolean(ubicacionActual) && nodosConUbicacion.length > 0;
  const mapaEnEstadoVacio = !errorNodos && !errorUbicaciones && !ubicacionesCargando && (
    !ubicacionActual ||
    nodosDeUbicacion.length === 0 ||
    (Boolean(dimensionesSeleccionadas) && nodosDeUbicacion.length > 0 && nodosConUbicacion.length === 0)
  );
  const LECTURAS_POR_PAGINA = 3;
  const ACTUADORES_POR_PAGINA = 3;
  const actuadoresNodo = nodoSeleccionado
    ? actuadores.filter((actuador) => String(actuador.nodo_id) === String(nodoSeleccionado.id))
    : [];
  const promediosVisibles = lecturas.length > 3
    ? Array.from({ length: 3 }, (_, indice) => lecturas[(indicePromedios + indice) % lecturas.length])
    : [];
  const imagenPlano = getAssetUrl(ubicacionActual?.map_image_path);
  const fondoPlano = DEMO_HOME
    ? `url("${ubicacionActual?.map_image_path || ubicacionActual?.demo_map_image_path || defaultSoilIllustration}")`
    : imagenPlano
    ? `url("${imagenPlano}"), url("${defaultSoilIllustration}")`
    : `url("${defaultSoilIllustration}")`;
  const proporcionPlano = dimensionesSeleccionadas
    ? `${dimensionesSeleccionadas[0]} / ${dimensionesSeleccionadas[1]}`
    : "1580 / 1077";

  useEffect(() => setIndicePromedios(0), [ubicacionActual?.id]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const preferenciaMovimiento = window.matchMedia("(prefers-reduced-motion: reduce)");
    const actualizarPreferencia = () => setMovimientoReducido(preferenciaMovimiento.matches);
    actualizarPreferencia();
    preferenciaMovimiento.addEventListener?.("change", actualizarPreferencia);
    return () => preferenciaMovimiento.removeEventListener?.("change", actualizarPreferencia);
  }, []);

  useEffect(() => {
    if (lecturas.length <= 3 || pausarCarruselPromedios || movimientoReducido) return undefined;
    const temporizador = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        setIndicePromedios((indice) => (indice + 1) % lecturas.length);
      }
    }, INTERVALO_CARRUSEL_PROMEDIOS_MS);
    return () => window.clearInterval(temporizador);
  }, [lecturas.length, movimientoReducido, pausarCarruselPromedios]);

  useEffect(() => {
    if (DEMO_HOME) return undefined;
    let activo = true;
    let temporizador = null;
    let solicitud = null;

    async function actualizarNodos() {
      solicitud?.abort();
      solicitud = new AbortController();
      try {
        const datos = await fetchJson(`${API_URL}/api/dispositivos`, {
          signal: solicitud.signal,
          cache: "no-store",
        });
        if (!activo) return;
        if (!Array.isArray(datos)) throw new Error("La API devolvió una lista de nodos no válida.");
        const nodosActualizados = datos.slice().sort((a, b) => a.id - b.id);
        setNodos(nodosActualizados);
        setNodoSeleccionado((seleccionado) => seleccionado
          ? nodosActualizados.find((nodo) => String(nodo.id) === String(seleccionado.id)) || null
          : null);
        setErrorNodos(null);
      } catch (err) {
        if (activo && err.name !== "AbortError") {
          setErrorNodos("No se pudo actualizar el estado de los nodos. Compruebe la conexión; los datos visibles podrían estar desactualizados.");
        }
      } finally {
        if (activo) {
          temporizador = setTimeout(actualizarNodos, INTERVALO_ACTUALIZACION_NODOS_MS);
        }
      }
    }

    actualizarNodos();
    return () => {
      activo = false;
      if (temporizador !== null) clearTimeout(temporizador);
      solicitud?.abort();
    };
  }, [reintentoNodos]);

  useEffect(() => {
    if (DEMO_HOME) return undefined;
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
    if (DEMO_HOME) {
      setLecturasNodo(getDemoReadingsForNode(nodo.id));
      setCargandoNodo(false);
      return;
    }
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
    const idParaDatosDemo = DEMO_HOME ? getDemoLocationFixtureId(id, ubicaciones) : null;
    setLecturas(DEMO_HOME && idParaDatosDemo ? getDemoAveragesForLocation(idParaDatosDemo) : []);
    solicitudLecturasId.current += 1;
    setNodoSeleccionado(null);
    setLecturasNodo([]);
    setPaginaLecturasNodo(1);
    setPaginaActuadoresNodo(1);
    setCargandoNodo(false);
    setErrorNodo(null);
  }

  useEffect(() => {
    if (DEMO_HOME) return undefined;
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
          : Array.isArray(respuesta?.datos) ? respuesta.datos : null;
        if (!promedios) {
          setLecturas([]);
          setErrorLecturas("El servicio no devolvió promedios por tipo de dato para esta ubicación.");
          return;
        }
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
    const ordenadas = [...lecturasNodo].sort((a, b) =>
      String(a.tipo_dato || "").localeCompare(String(b.tipo_dato || ""), "es") ||
      Number(a.sensor_id || 0) - Number(b.sensor_id || 0),
    );
    return ordenadas.map((lectura) => ({
      ...lectura,
      etiquetaSensor: etiquetaSensorLectura(lectura),
      fechaVisible: lectura.captured_at || lectura.received_at || lectura.created_at || null,
      etiquetaFecha: lectura.captured_at ? "Medición" : "Recibida",
    }));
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
    <main className={`monitorin-home monitorin-home--integrated${DEMO_HOME ? " monitorin-home--demo" : ""}`}>
      {!DEMO_HOME && errorNodos && (
        <div className="monitorin-inline-alert" role="alert">
          <span>{errorNodos}</span>
          <button type="button" onClick={() => setReintentoNodos((intento) => intento + 1)}>Reintentar</button>
        </div>
      )}

      <Container className="home-section card-component home-plan-section monitorin-home__field">
        <div className="monitorin-home__hero">
          <div className="monitorin-home__hero-copy">
            <h1>Monitorin</h1>
            <p>Estado actual del sitio y sus nodos.</p>
          </div>
          <LocationSelect id="home-location" className="home-location-selector monitorin-home__location" value={ubicacionActual?.id || ""} onChange={cambiarUbicacion} label="Ubicación" />
        </div>

        <div className="monitorin-home__map-heading">
          <div className="monitorin-home__site-description">
            <div><FiMapPin aria-hidden="true" /><h2>Plano del sitio</h2></div>
          </div>
        </div>
        <Row className={`g-3 align-items-stretch home-plan-row monitorin-home__main-grid${mapaEnEstadoVacio ? " monitorin-home__main-grid--empty" : ""}${centrarPlanoSinSeleccion ? " monitorin-home__main-grid--unselected" : ""}`}>
          <Col xl={7}>
            <div className={`home-plan-frame monitorin-home__map${mapaEnEstadoVacio ? " is-empty" : ""}`} role="region" aria-label="Plano de la ubicación con su distribución y nodos" style={{ backgroundImage: fondoPlano, backgroundSize: "100% 100%", "--site-aspect-ratio": proporcionPlano }}>
              {!errorNodos && !errorUbicaciones && !ubicacionesCargando && ubicacionActual && nodosDeUbicacion.length > 0 && nodosConUbicacion.length === 0 && (
                <p className="home-map-empty" role="status">Los nodos registrados aparecerán aquí cuando tengan una posición válida en el plano.</p>
              )}
              {!ubicacionActual && !ubicacionesCargando && !errorUbicaciones && (
                <p className="home-map-empty" role="status">Registre una ubicación para mostrar su plano y medidas.</p>
              )}
              <div className="home-node-layer" aria-label="Nodos del sitio">
                {nodosConUbicacion.map((nodo) => {
                  const seleccionado = String(nodoSeleccionado?.id) === String(nodo.id);
                  const estadoNormalizado = nodo.estado?.toUpperCase();
                  const claseEstado = estadoClases[estadoNormalizado] || "estado-inactivo";
                  const rutaImagenNodo = nodo.image_path_nodo || nodo.image_path;
                  const imagenNodo = DEMO_HOME ? rutaImagenNodo : rutaImagenNodo ? getAssetUrl(rutaImagenNodo) || defaultNodeImage : defaultNodeImage;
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
          {!centrarPlanoSinSeleccion && <Col xl={5}>
            <aside className={`home-node-details monitorin-home__node-panel${nodoSeleccionado ? " has-selection" : " is-empty"}`} aria-live="polite" aria-busy={cargandoNodo || cargandoActuadores}>
              {nodoSeleccionado ? (
                <>
                  <div className="monitorin-home__node-heading">
                    <div className="monitorin-home__node-title">
                      <span className="monitorin-home__node-photo">
                        <img src={DEMO_HOME ? nodoSeleccionado.image_path_nodo : nodoSeleccionado.image_path_nodo || nodoSeleccionado.image_path ? getAssetUrl(nodoSeleccionado.image_path_nodo || nodoSeleccionado.image_path) : defaultNodeImage} alt="" aria-hidden="true" onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = defaultNodeImage; }} />
                      </span>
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
                      <span className="monitorin-home__telemetry-label">{nodoSeleccionado.tipo_alimentacion === "CORRIENTE_DIRECTA" ? <FiZap aria-hidden="true" /> : <FiBattery aria-hidden="true" />} {nodoSeleccionado.tipo_alimentacion === "CORRIENTE_DIRECTA" ? "Fuente" : "Nivel"}</span>
                      {nodoSeleccionado.tipo_alimentacion === "CORRIENTE_DIRECTA" ? <strong>Directa</strong> : (() => {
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
                      <div><h3>Lecturas actuales</h3><p>Última lectura de cada variable y sensor del nodo.</p></div>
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
                              {(lectura.etiquetaSensor || lectura.fechaVisible) && <span>{lectura.etiquetaSensor && <em>{lectura.etiquetaSensor}</em>}{lectura.etiquetaSensor && lectura.fechaVisible ? " · " : ""}{lectura.fechaVisible && <time dateTime={lectura.fechaVisible}>{lectura.etiquetaFecha}: {formatearFechaHora(lectura.fechaVisible)}</time>}</span>}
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

                  {errorActuadores && <p className="monitorin-home__data-error" role="alert">No fue posible consultar los actuadores de este nodo.</p>}
                  {actuadoresNodo.length > 0 && <section className="monitorin-home__actuators" aria-labelledby="home-node-actuators-title">
                    <div className="monitorin-home__section-title">
                      <div><h3 id="home-node-actuators-title">Actuadores</h3></div>
                      <span className="monitorin-home__section-count">{actuadoresNodo.length}</span>
                    </div>
                    {actuadoresNodoVisibles.length ? <>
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
                        </> : null}
                  </section>}
                </>
              ) : (
                <div className="home-node-details-empty">
                  <span className="monitorin-home__empty-sprout" aria-hidden="true"><FiMapPin /></span>
                  <h2>{!ubicacionActual ? "Información de la ubicación" : nodosDeUbicacion.length === 0 ? "Aún no hay nodos" : "Explore sus nodos"}</h2>
                  <p>{!ubicacionActual
                    ? "Registre una ubicación para mostrar el plano, las medidas y sus nodos."
                    : nodosDeUbicacion.length === 0
                      ? "Cuando registre nodos para esta ubicación, podrá seleccionarlos en el plano y consultar sus mediciones."
                      : "Seleccione un marcador del plano para consultar su estado y las mediciones más recientes."}</p>
                </div>
              )}
            </aside>
          </Col>}
        </Row>
        {estadosVisiblesEnMapa.length > 0 && <div className="home-status-legend" role="group" aria-label="Estados de los nodos">
          <span className="home-status-legend__title">Estado de los nodos</span>
          {estadosVisiblesEnMapa.map(({ key, label, className }) => <span className="home-status-legend__item" key={key}><i className={`home-status-legend__swatch ${className}`} aria-hidden="true" />{label}</span>)}
        </div>}
      </Container>

      <Container className="home-section card-component home-average-section monitorin-home__averages" aria-label="Promedios recientes por tipo de dato">
        <div className="monitorin-home__average-heading">
          <svg className="monitorin-home__average-mark" viewBox="0 0 48 48" fill="none" aria-hidden="true">
            <path d="M24 41V21m0 10C14 31 8 25 8 17c9 0 15 4 16 14Zm0-8c1-9 7-14 16-14 0 8-5 14-16 17Z" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div><h2>Promedios recientes</h2>
            <p>{ubicacionActual ? "Por tipo de dato · esta ubicación · últimos 60 min" : "Elija una ubicación para consultar las condiciones del cultivo."}</p>
          </div>
        </div>
        {!ubicacionActual ? <p className="home-average-empty monitorin-home__average-empty" role="status">Los promedios aparecerán aquí cuando seleccione una ubicación.</p>
          : errorLecturas ? <div className="monitorin-inline-alert" role="alert"><span>{errorLecturas}</span><button type="button" onClick={() => setReintentoPromedio((intento) => intento + 1)}>Reintentar</button></div>
          : lecturas.length > 3 ? <div
            className="home-average-carousel monitorin-home__average-carousel"
            role="region"
            aria-label="Promedios recientes"
            aria-roledescription="carrusel"
            onPointerEnter={() => setPausarCarruselPromedios(true)}
            onPointerLeave={() => setPausarCarruselPromedios(false)}
            onFocusCapture={() => setPausarCarruselPromedios(true)}
            onBlurCapture={(evento) => {
              if (!evento.currentTarget.contains(evento.relatedTarget)) setPausarCarruselPromedios(false);
            }}
          >
            <button type="button" className="home-average-arrow" onClick={() => setIndicePromedios((indice) => (indice - 1 + lecturas.length) % lecturas.length)} aria-label="Ver promedios anteriores"><FiChevronLeft aria-hidden="true" /></button>
            <div className="home-average-cards" aria-live="off">{promediosVisibles.map(tarjetaPromedio)}</div>
            <button type="button" className="home-average-arrow" onClick={() => setIndicePromedios((indice) => (indice + 1) % lecturas.length)} aria-label="Ver siguientes promedios"><FiChevronRight aria-hidden="true" /></button>
          </div> : lecturas.length > 0 ? <div className="home-average-static-cards" aria-live="polite">{lecturas.map(tarjetaPromedio)}</div>
            : <p className="home-average-empty" role="status">No hay lecturas suficientes de esta ubicación durante los últimos 60 minutos para calcular promedios.</p>}
      </Container>

      <Container className="home-section card-component home-description-section monitorin-home__site" id="home">
        <Row className="align-items-center g-4">
          <Col md={6} className="home-header monitorin-home__site-copy order-md-2">
            <h2>Sobre el espacio</h2>
            <p>{ubicacionActual?.descripcion || "Sin descripción registrada para este sitio."}</p>
            {ubicacionActual && <div className="monitorin-home__site-size">
              <div className="monitorin-home__site-size-heading"><FiMaximize2 aria-hidden="true" /><strong>Dimensiones del sitio</strong></div>
              {dimensionesSeleccionadas ? <div className="monitorin-home__site-dimensions">
                {["Largo", "Ancho", "Altura"].map((etiqueta, indice) => <div className="monitorin-home__site-dimension" key={etiqueta}>
                  <span>{etiqueta}</span><b>{Number(dimensionesSeleccionadas[indice]).toFixed(2)} <small>m</small></b>
                </div>)}
              </div> : <p className="monitorin-home__site-dimensions-empty">Sin registrar</p>}
            </div>}
          </Col>
          <Col md={6} className="order-md-1">
            <figure className={`home-location-reference${ubicacionActual?.image_path || ubicacionActual?.demo_image_path ? "" : " is-unavailable"}`}>
            {(ubicacionActual?.image_path || (DEMO_HOME && ubicacionActual?.demo_image_path)) && <img src={DEMO_HOME ? ubicacionActual.image_path || ubicacionActual.demo_image_path : getAssetUrl(ubicacionActual.image_path)} alt={`Vista de ${ubicacionActual.nombre}`} className="img-fluid invernadero-img" loading="lazy" onError={(event) => { event.currentTarget.parentElement?.classList.add("is-unavailable"); event.currentTarget.remove(); }} />}
              <div className="home-location-placeholder" role="img" aria-label="Aún no se ha agregado una imagen para este sitio">
                <span className="home-location-placeholder__mark"><FiHelpCircle aria-hidden="true" /></span>
                <strong>Aún no hay imagen del sitio</strong>
                <span>Cuando agregue una fotografía, aparecerá aquí.</span>
              </div>
            </figure>
          </Col>
        </Row>
      </Container>
    </main>
  );
}

export default Home;
