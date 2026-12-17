import { useEffect, useMemo, useState } from "react";
import Container from "react-bootstrap/Container";
import Row from "react-bootstrap/Row";
import Col from "react-bootstrap/Col";

import { API_URL, fetchJson, getAssetUrl } from "../../utils/api";
import { parsearFechaHora } from "../../utils/fechaHora";

import DispositivosForm from "./DispositivoForm";

import { AiFillEdit, AiFillDelete } from "react-icons/ai";
import { FiBattery, FiClock, FiPower, FiZap } from "react-icons/fi";
import { GiPlug } from "react-icons/gi";
import { iconoTipoDato } from "../../utils/tipoDatoIconos";

import FallbackImage from "../ui/FallbackImage";
import ConfigSyncStatus, { ConfigSyncBadge } from "../ui/ConfigSyncStatus";
import { cambioPendiente, useConfigSync } from "../../utils/configSync";
import EstadoSolicitado from "../ui/EstadoSolicitado";

import { useAuth } from "../../context/AuthContext";
import { useLocation } from "../../context/LocationContext";
import LocationSelect from "../ui/LocationSelect";
import PaginationControls from "../ui/PaginationControls";
import { fetchAuth } from "../../utils/fetchAuth";
import { DEMO_HOME, demoHomeFixture, getDemoReadingsForNode } from "../../demo/monitorinHomeFixture";
import {
  estadoClases,
  mostrarPorcentajeBateria,
  mostrarIntervaloConfigurado,
  mostrarFecha,
  estadoEtiquetas,
  mostrarAntiguedad,
  esMedicionVieja,
} from "../../utils/dispositivoFormatters";

const INTERVALO_ACTUALIZACION_NODOS_MS = 15000;

function tienePorcentajeBateria(dispositivo) {
  return dispositivo?.bateria_porcentaje !== null &&
    dispositivo?.bateria_porcentaje !== undefined &&
    dispositivo?.bateria_porcentaje !== "" &&
    Number.isFinite(Number(dispositivo.bateria_porcentaje));
}

function nivelBateria(dispositivo) {
  if (!tienePorcentajeBateria(dispositivo)) return "";
  const porcentaje = Number(dispositivo.bateria_porcentaje);
  return porcentaje <= 20 ? "is-low" : porcentaje <= 50 ? "is-medium" : "is-high";
}

function formatearValorLectura(valor) {
  if (valor === null || valor === undefined || String(valor).trim() === "") return "Sin lectura";
  const numerico = Number(valor);
  return Number.isFinite(numerico)
    ? new Intl.NumberFormat("es-MX", { maximumSignificantDigits: 5, useGrouping: false }).format(numerico)
    : String(valor);
}

function origenLectura(lectura, nodoId) {
  const esNombreGenerico = (valor) => [
    "dispositivo sin identificar",
    "sensor sin identificar",
    "origen no registrado",
    "sin identificar",
  ].includes(String(valor || "").trim().toLocaleLowerCase("es-MX"));
  const nombrePersonalizado = String(lectura.sensor_nombre || lectura.nombre_personalizado || "").trim();
  if (nombrePersonalizado && !esNombreGenerico(nombrePersonalizado)) return nombrePersonalizado;

  const sensorId = lectura.sensor_catalog_id ?? lectura.sensor_id;
  const nombreSensor = String(lectura.sensor || "").trim();
  if (nombreSensor && !esNombreGenerico(nombreSensor)) return nombreSensor;

  const modelo = String(lectura.sensor_modelo || "").trim();
  if (modelo && !esNombreGenerico(modelo)) {
    return sensorId !== null && sensorId !== undefined && sensorId !== ""
      ? `${modelo} #${sensorId}`
      : modelo;
  }
  if (sensorId !== null && sensorId !== undefined && sensorId !== "") return `Sensor #${sensorId}`;

  const dispositivoId = lectura.dispositivo_id ?? nodoId;
  if (dispositivoId !== null && dispositivoId !== undefined && dispositivoId !== "") return `Dispositivo #${dispositivoId}`;
  if (lectura.tipo_dato_id !== null && lectura.tipo_dato_id !== undefined) return `Punto #${lectura.tipo_dato_id}`;
  return "Punto de medición";
}

function Dispositivos() {
  const { isAuthenticated } = useAuth();
  const { nodos: configSync, refresh: refreshConfigSync } = useConfigSync({ enabled: Boolean(isAuthenticated) && !DEMO_HOME });
  const syncPorNodo = (id) => configSync.find((item) => Number(item.nodo_id) === Number(id)) || null;
  // Hasta que el nodo confirme, el estado principal es el último confirmado y el nuevo se muestra como solicitado.
  const cambioEstadoNodo = (id) => cambioPendiente(configSync.filter((item) => Number(item.nodo_id) === Number(id)), "estado_nodo");
  const estadoVisible = (nodo) => cambioEstadoNodo(nodo?.id)?.antes || nodo?.estado;
  const { ubicacionId } = useLocation();

  const [display, setDisplay] = useState();
  const [dispositivos, setDispositivos] = useState([]);
  const [editarDispositivo, setEditarDispositivo] = useState(null);
  const [mostrarForm, setMostrarForm] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [filtroEstado, setFiltroEstado] = useState("");
  const [filtroUbicacion, setFiltroUbicacion] = useState(ubicacionId);
  const [paginaNodos, setPaginaNodos] = useState(1);
  const [lecturasRecientes, setLecturasRecientes] = useState([]);
  const [actuadoresNodo, setActuadoresNodo] = useState([]);
  const [cargandoDetalleNodo, setCargandoDetalleNodo] = useState(false);
  const [errorDetalleNodo, setErrorDetalleNodo] = useState("");
  const [paginaLecturas, setPaginaLecturas] = useState(1);
  const [paginaActuadores, setPaginaActuadores] = useState(1);
  const NODOS_POR_PAGINA = 5;
  const LECTURAS_POR_PAGINA = 6;
  const ACTUADORES_POR_PAGINA = 4;

  const dispositivosFiltrados = useMemo(
    () =>
      dispositivos.filter((dispositivo) =>
        (!filtroEstado || dispositivo.estado === filtroEstado) &&
        (!filtroUbicacion || String(dispositivo.ubicacion_id) === String(filtroUbicacion))),
    [dispositivos, filtroEstado, filtroUbicacion],
  );
  const otrosNodos = dispositivosFiltrados;
  const totalPaginasNodos = Math.max(1, Math.ceil(otrosNodos.length / NODOS_POR_PAGINA));
  const nodosVisibles = otrosNodos.slice((paginaNodos - 1) * NODOS_POR_PAGINA, paginaNodos * NODOS_POR_PAGINA);

  useEffect(() => setPaginaNodos(1), [filtroEstado, filtroUbicacion]);
  useEffect(() => setPaginaNodos((pagina) => Math.min(pagina, totalPaginasNodos)), [totalPaginasNodos]);

  useEffect(() => {
    if (!dispositivosFiltrados.length) {
      setDisplay(null);
      return;
    }

    setDisplay((actual) =>
      dispositivosFiltrados.find((dispositivo) => dispositivo.id === actual?.id) ||
      dispositivosFiltrados[0],
    );
  }, [dispositivosFiltrados]);

  function handleGuardado(idEditado = null) {
    if (DEMO_HOME) return;
    fetchJson(`${API_URL}/api/dispositivos`)
      .then((datos) => {
        setDispositivos(datos);
        setError(null);
        if (idEditado) {
          const editado = datos.find((d) => d.id === idEditado);
          setDisplay(editado || datos[0]);
        } else {
          setDisplay(datos[0]);
        }
      })
      .catch((err) => setError(err.message));
  }

  async function handleEliminar() {
    if (DEMO_HOME) return;
    const confirmado = window.confirm(
      `¿Desea eliminar el nodo "${display.nombre}"? Esta acción no se puede deshacer.`,
    );

    if (!confirmado) return;

    try {
      const res = await fetchAuth(`${API_URL}/api/dispositivos/${display.id}`, {
        method: "DELETE",
      });

      if (!res.ok) {
        const datos = await res.json();
        alert(datos.error);
        return;
      }

      handleGuardado(); // recarga la lista
    } catch (error) {
      alert("Error al eliminar el nodo");
    }
  }

  function renderUbicacion(dispositivo) {
    if (dispositivo.specs_id && dispositivo.specs_id !== 1) {
      return (
        <div title="Largo × ancho × altura">
          <strong>Ubicación: </strong>
          {dispositivo.largo} m × {dispositivo.ancho} m × {dispositivo.altura} m
        </div>
      );
    }

    return <span className="dispositivo-ubicacion-detalle">Posición pendiente de registrar</span>;
  }

  useEffect(() => {
    if (DEMO_HOME) {
      setDispositivos(demoHomeFixture.nodes);
      setError(null);
      setCargando(false);
      return undefined;
    }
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
        setDispositivos(datos);
        setError(null);
      } catch (err) {
        if (activo && err.name !== "AbortError") {
          setError("No se pudo actualizar el estado de los nodos. Compruebe la conexión; los datos visibles podrían estar desactualizados.");
        }
      } finally {
        if (activo) {
          setCargando(false);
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
  }, []);

  useEffect(() => {
    if (ubicacionId && String(filtroUbicacion) !== String(ubicacionId)) setFiltroUbicacion(ubicacionId);
  }, [ubicacionId, filtroUbicacion]);

  useEffect(() => {
    if (!display?.id) {
      setLecturasRecientes([]);
      setActuadoresNodo([]);
      setErrorDetalleNodo("");
      setCargandoDetalleNodo(false);
      return undefined;
    }

    let vigente = true;
    setCargandoDetalleNodo(true);
    setErrorDetalleNodo("");
    setLecturasRecientes([]);
    setActuadoresNodo([]);
    setPaginaLecturas(1);
    setPaginaActuadores(1);

    if (DEMO_HOME) {
      setLecturasRecientes(getDemoReadingsForNode(display.id));
      setActuadoresNodo(demoHomeFixture.actuators.filter((item) => String(item.nodo_id) === String(display.id)));
      setCargandoDetalleNodo(false);
      return undefined;
    }

    Promise.allSettled([
      fetchJson(`${API_URL}/api/lecturas/ultimas?dispositivo_id=${display.id}`),
      fetchJson(`${API_URL}/api/dispositivos/actuadores`),
    ]).then(([lecturasResultado, componentesResultado]) => {
      if (!vigente) return;
      if (lecturasResultado.status === "fulfilled") {
        setLecturasRecientes(lecturasResultado.value.datos || []);
      }
      if (componentesResultado.status === "fulfilled") {
        setActuadoresNodo((componentesResultado.value || []).filter((item) => String(item.nodo_id) === String(display.id)));
      }
      if (lecturasResultado.status === "rejected" || componentesResultado.status === "rejected") {
        setErrorDetalleNodo("Parte de la información reciente no está disponible.");
      }
    }).finally(() => {
      if (vigente) setCargandoDetalleNodo(false);
    });

    return () => { vigente = false; };
  }, [display?.id]);

  const fechaDeLectura = (lectura) => lectura.captured_at || lectura.received_at || lectura.created_at;
  const ahora = Date.now();
  const lecturaMasNueva = lecturasRecientes.reduce((nueva, lectura) => {
    const fecha = parsearFechaHora(fechaDeLectura(lectura));
    return fecha && (!nueva || fecha > nueva) ? fecha : nueva;
  }, null);
  const medicionesViejas = lecturasRecientes.length > 0 && esMedicionVieja(lecturaMasNueva, display, ahora);
  const totalPaginasLecturas = Math.max(1, Math.ceil(lecturasRecientes.length / LECTURAS_POR_PAGINA));
  const lecturasVisibles = lecturasRecientes.slice((paginaLecturas - 1) * LECTURAS_POR_PAGINA, paginaLecturas * LECTURAS_POR_PAGINA);
  const totalPaginasActuadores = Math.max(1, Math.ceil(actuadoresNodo.length / ACTUADORES_POR_PAGINA));
  const actuadoresVisibles = actuadoresNodo.slice((paginaActuadores - 1) * ACTUADORES_POR_PAGINA, paginaActuadores * ACTUADORES_POR_PAGINA);

  useEffect(() => setPaginaActuadores((pagina) => Math.min(pagina, totalPaginasActuadores)), [totalPaginasActuadores]);

  return (
        <section className={`monitorin-nodes${DEMO_HOME ? " monitorin-nodes--demo" : ""}`}>
      <Container className="dispositivos-page">
        <Container className="dispositivos-title dispositivos-section">
          <Row className="align-items-center">
            <Col>
              <h1>Nodos del sitio</h1>
              <p>
                En esta sección se muestran los nodos registrados para el
                monitoreo y control del sitio
              </p>
              {isAuthenticated && !DEMO_HOME && (
                <div className="hardware-note" role="note">
                  <strong>Importante:</strong> Registrar un nodo aquí solo crea su ficha en la plataforma; no instala ni conecta el equipo.
                </div>
              )}
            </Col>
            <Col xs="auto" className="text-end">
                  {isAuthenticated && !DEMO_HOME && (
                <button
                  className="add-button"
                  onClick={() => setMostrarForm(true)}
                >
                  + Registrar nodo
                </button>
              )}
            </Col>
          </Row>
        </Container>
        <section className="node-filters-panel" aria-label="Filtros de nodos">
            <h2>Filtrar nodos</h2>
            <div className="node-filter-field">
              <LocationSelect id="device-location-filter" value={filtroUbicacion} onChange={setFiltroUbicacion} label="Ubicación" className="device-location-select" bloquearSiUnica />
            </div>
            <div className="node-filter-field">
              <label htmlFor="device-status-filter">Estado</label>
              <select
                id="device-status-filter"
                className="form-select device-status-filter"
                value={filtroEstado}
                onChange={(event) => setFiltroEstado(event.target.value)}
              >
                <option value="">Todos los estados</option>
                <option value="OPERATIVO">Operativos</option>
                <option value="INACTIVO">Inactivos</option>
                <option value="EN MANTENIMIENTO">En mantenimiento</option>
                <option value="FALLANDO">Sin respuesta reciente</option>
                <option value="SIN INICIALIZAR">Sin inicializar</option>
              </select>
            </div>
        </section>
        <div className="nodes-user-layout">
        <aside className="node-list-sidebar" aria-label="Lista de nodos">
        <Container className="dispositivos-list-section">
          <div className="nodo-list-heading">
            <div>
              <h2>Lista de nodos</h2>
              <span>{dispositivosFiltrados.length} registrados</span>
            </div>
            {totalPaginasNodos > 1 && <PaginationControls
              className="node-list-pagination"
              buttonClassName="node-carousel-button"
              page={paginaNodos}
              pageCount={totalPaginasNodos}
              onChange={setPaginaNodos}
              ariaLabel="Paginación de nodos"
              previousLabel="Página anterior de nodos"
              nextLabel="Página siguiente de nodos"
            />}
          </div>
          {nodosVisibles.length > 0 ? <div className="node-list-track" role="region" aria-label="Nodos disponibles">
            {nodosVisibles.map((d) => (
              <div className="node-carousel-slide" key={d.id} role="group" aria-label={d.nombre}>
                <div
                  className={`dispositivo-card card-component${display?.id === d.id ? " selected" : ""}`}
                  onClick={() => setDisplay(d)}
                  role="button"
                  tabIndex={0}
                  aria-pressed={display?.id === d.id}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setDisplay(d);
                    }
                  }}
                >
                  <FallbackImage
                    src={DEMO_HOME ? d?.image_path : getAssetUrl(d?.image_path) || null}
                    alt={`Foto de ${d?.nombre}`}
                    className={`dispositivo-img-list${d?.image_path ? "" : " dispositivo-img--default"}${d?.image_variant === "chip-default" ? " dispositivo-img--chip-default" : ""}`}
                  />
                  <span className="node-card-name">{d.nombre}</span>
                  <span className={`estado-badge ${estadoClases[estadoVisible(d)]}`}>
                    {estadoEtiquetas[estadoVisible(d)] || estadoVisible(d)}
                  </span>
                  {cambioEstadoNodo(d.id) ? (
                    <span className="node-card-sync"><EstadoSolicitado cambio={cambioEstadoNodo(d.id)} mostrarConfirmado={false} /></span>
                  ) : syncPorNodo(d.id) && syncPorNodo(d.id).resumen !== "AL_DIA" && (
                    <span className="node-card-sync"><ConfigSyncBadge sync={syncPorNodo(d.id)} /></span>
                  )}
                  {d?.tipo_alimentacion === "CORRIENTE_DIRECTA" ? (
                    <span className="node-card-direct-power" role="img" aria-label="Corriente directa" title="Corriente directa">
                      <span className="node-card-direct-power-icon" aria-hidden="true">
                        <GiPlug />
                        <FiZap />
                      </span>
                    </span>
                  ) : (
                    <span className="node-card-battery" aria-label={`Batería: ${mostrarPorcentajeBateria(d?.bateria_porcentaje)}`}>
                      <span className={`node-card-battery-glyph ${nivelBateria(d)}`} aria-hidden="true">
                        {tienePorcentajeBateria(d) ? (
                          <>
                            <span className="node-card-battery-fill" style={{ width: `${Math.max(0, Math.min(100, Number(d.bateria_porcentaje)))}%` }} />
                            <span className="node-card-battery-value">{Number(d.bateria_porcentaje).toFixed(0)}%</span>
                          </>
                        ) : (
                          <span className="node-card-battery-unknown">?</span>
                        )}
                        <FiBattery className="node-card-battery-icon" />
                      </span>
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div> : <p className="empty-filter-message">{dispositivosFiltrados.length ? "No hay otros nodos para mostrar." : "No hay nodos con el estado seleccionado."}</p>}
        </Container>
        </aside>
        <Container className="actual-display dispositivos-section card-component">
          {cargando ? (
            <p>Cargando nodos...</p>
          ) : error ? (
            <p className="alert alert-danger" role="alert">
              {error}
            </p>
          ) : display ? (
            <div className="node-detail-layout">
              <div className="node-detail-photo">
                <FallbackImage
                  src={DEMO_HOME ? display?.image_path : getAssetUrl(display?.image_path) || null}
                  alt={`Foto de ${display?.nombre}`}
                  className={`dispositivo-img${display?.image_path ? "" : " dispositivo-img--default"}${display?.image_variant === "chip-default" ? " dispositivo-img--chip-default" : ""}`}
                />
              </div>
              <div className="actual-display-info">
                <div className="node-detail-heading">
                  <div className="node-detail-title">
                  <span
                    className={`estado-badge ${estadoClases[estadoVisible(display)]}`}
                  >
                    {estadoEtiquetas[estadoVisible(display)] || estadoVisible(display)}
                  </span>{" "}
                  {cambioEstadoNodo(display?.id) && <EstadoSolicitado cambio={cambioEstadoNodo(display?.id)} mostrarConfirmado={false} />}
                    <h2>{display?.nombre}</h2>
                    <h6 className="mb-0">Nodo de monitoreo</h6>
                    {isAuthenticated && <small className="admin-record-id">ID del nodo: {display?.id}</small>}
                  </div>
                  <div className="actual-display-config-buttons">
                    {isAuthenticated && !DEMO_HOME && (
                      <button
                        className="dispositivo-button editar-button"
                        onClick={() => {
                          setEditarDispositivo(display);
                          setMostrarForm(true);
                        }}
                      >
                        <AiFillEdit />
                        Editar
                      </button>
                    )}
                    {isAuthenticated && !DEMO_HOME && (
                      <button
                        className="dispositivo-button eliminar-button"
                        onClick={handleEliminar}
                      >
                        <AiFillDelete />
                        Eliminar
                      </button>
                    )}
                  </div>
                </div>
                  {display?.descripcion_nodo && <p>{display.descripcion_nodo}</p>}
                  {isAuthenticated && !DEMO_HOME && syncPorNodo(display?.id) && (
                    <ConfigSyncStatus sync={syncPorNodo(display?.id)} />
                  )}
                  <div className="node-detail-location">
                    <span><strong>Zona:</strong> {display?.zona || "Sin zona asignada"}</span>
                    {renderUbicacion(display)}
                  </div>
                  <div className="nodo-telemetria mt-2">
                    <div className="nodo-telemetria__item">
                      <span className="nodo-telemetria__label"><FiPower aria-hidden="true" /> Tipo de alimentación</span>
                      <span className="nodo-telemetria__value">{display?.tipo_alimentacion === "CORRIENTE_DIRECTA" ? "Corriente directa" : "Batería"}</span>
                    </div>
                    {display?.tipo_alimentacion !== "CORRIENTE_DIRECTA" && <div className="nodo-telemetria__item">
                      <span className="nodo-telemetria__label"><FiBattery aria-hidden="true" /> Nivel de batería</span>
                      <span className="nodo-telemetria__value">{mostrarPorcentajeBateria(display?.bateria_porcentaje)}</span>
                    </div>}
                    <div className="nodo-telemetria__item">
                      <span className="nodo-telemetria__label"><FiClock aria-hidden="true" /> Intervalo entre lecturas</span>
                      <span className="nodo-telemetria__value">{mostrarIntervaloConfigurado(display)}</span>
                    </div>
                    <div className="nodo-telemetria__item">
                      <span className="nodo-telemetria__label"><FiClock aria-hidden="true" /> Última comunicación</span>
                      <span className="nodo-telemetria__value">{mostrarFecha(display?.ultima_comunicacion)}</span>
                    </div>
                  </div>
                  <section className="node-readings-section" aria-labelledby="node-readings-title">
                    <div className="node-readings-heading">
                      <div><h3 id="node-readings-title">Últimas mediciones válidas</h3><p>Último valor aceptado de cada sensor y hace cuánto llegó.</p></div>
                      {lecturasRecientes.length > 0 && <span className="node-readings-count" aria-label={`${lecturasRecientes.length} ${lecturasRecientes.length === 1 ? "sensor" : "sensores"} con medición`} title={`${lecturasRecientes.length} ${lecturasRecientes.length === 1 ? "sensor" : "sensores"} con medición`}>{lecturasRecientes.length}</span>}
                    </div>
                    {!cargandoDetalleNodo && medicionesViejas && <p className="node-readings-stale-note" role="status">
                      {lecturaMasNueva ? `Sin mediciones nuevas desde ${mostrarAntiguedad(lecturaMasNueva, ahora)}.` : "Sin mediciones nuevas."} Se muestran los últimos valores válidos recibidos.
                    </p>}
                    {cargandoDetalleNodo ? <p className="node-detail-status" role="status">Cargando información reciente…</p>
                      : lecturasVisibles.length ? <>
                        <div className="node-readings-list">{lecturasVisibles.map((lectura) => {
                          const fechaLectura = fechaDeLectura(lectura);
                          const fechaLecturaLocal = parsearFechaHora(fechaLectura);
                          const IconoDato = iconoTipoDato(lectura.icono, lectura.tipo_dato);
                          const origen = origenLectura(lectura, display?.id);
                          const identificadorLectura = lectura.sensor_catalog_id ?? lectura.sensor_id ?? lectura.tipo_dato_id ?? lectura.tipo_dato;
                          return <article className={`node-reading-row${esMedicionVieja(fechaLectura, display, ahora) ? " is-stale" : ""}`} key={`${identificadorLectura ?? "sin-sensor"}-${lectura.tipo_dato_id || lectura.tipo_dato}`}>
                            <div className="node-reading-copy"><span className="node-reading-icon"><IconoDato aria-hidden="true" /></span><div><strong title={lectura.tipo_dato}>{lectura.tipo_dato}</strong><span title={origen}>{origen}</span></div></div>
                            <div className="node-reading-measure"><b title={`${lectura.dato ?? "Sin lectura"} ${lectura.unidad || ""}`}>{formatearValorLectura(lectura.dato)} <small>{lectura.unidad}</small></b>{fechaLecturaLocal ? <time dateTime={fechaLecturaLocal.toISOString()} title={fechaLecturaLocal.toLocaleString("es-MX", { timeZone: "America/Tijuana" })}><FiClock aria-hidden="true" /><span className="node-reading-age">{mostrarAntiguedad(fechaLecturaLocal, ahora)}</span><span className="node-reading-date">{fechaLecturaLocal.toLocaleString("es-MX", { timeZone: "America/Tijuana", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</span></time> : <time>Fecha no registrada</time>}</div>
                          </article>;
                        })}</div>
                        {totalPaginasLecturas > 1 && <PaginationControls
                          className="node-readings-pagination"
                          page={paginaLecturas}
                          pageCount={totalPaginasLecturas}
                          onChange={setPaginaLecturas}
                          ariaLabel="Paginación de mediciones"
                          previousLabel="Mediciones anteriores"
                          nextLabel="Más mediciones"
                          pageText={`${(paginaLecturas - 1) * LECTURAS_POR_PAGINA + 1}–${Math.min(paginaLecturas * LECTURAS_POR_PAGINA, lecturasRecientes.length)} de ${lecturasRecientes.length}`}
                        />}
                      </> : errorDetalleNodo ? <p className="node-detail-status" role="status">{errorDetalleNodo}</p>
                        : <p className="node-detail-status">Este nodo aún no tiene mediciones registradas.</p>}
                  </section>
                  {actuadoresNodo.length > 0 && <section className="node-actuators-section" aria-labelledby="node-actuators-title">
                    <div className="node-readings-heading"><div><h3 id="node-actuators-title">Actuadores</h3><p>Equipos de acción instalados en este nodo.</p></div>{actuadoresNodo.length > 0 && <span className="node-readings-count">{actuadoresNodo.length}</span>}</div>
                    {actuadoresVisibles.length ? <div className="node-actuators-list">{actuadoresVisibles.map((actuador) => {
                      const estado = String(actuador.estado || "").toUpperCase();
                      const encendido = actuador.encendido === true || Number(actuador.encendido) === 1;
                      const estadoVisible = estado === "OPERATIVO" && actuador.encendido !== null && actuador.encendido !== undefined
                        ? (encendido ? "Encendido" : "Apagado")
                        : (estadoEtiquetas[estado] || actuador.estado || "Sin estado informado");
                      return <div className="node-actuator-row" key={actuador.id}><span><FiZap aria-hidden="true" /><span className="node-actuator-name">{actuador.nombre || actuador.tipo || "Actuador"}</span></span><strong className={`node-actuator-state${encendido ? " is-on" : ""}`}>{estadoVisible}</strong></div>;
                    })}</div> : <p className="node-detail-status">Este nodo aún no tiene actuadores asociados.</p>}
                    {totalPaginasActuadores > 1 && <PaginationControls
                      className="node-readings-pagination"
                      page={paginaActuadores}
                      pageCount={totalPaginasActuadores}
                      onChange={setPaginaActuadores}
                      ariaLabel="Paginación de actuadores"
                      previousLabel="Actuadores anteriores"
                      nextLabel="Más actuadores"
                    />}
                  </section>}
                  {errorDetalleNodo && lecturasRecientes.length > 0 && <p className="node-detail-partial-note" role="status">{errorDetalleNodo}</p>}
              </div>
            </div>
          ) : (
            <p>No hay nodos registrados.</p>
          )}
        </Container>
        </div>
      </Container>
          <DispositivosForm
        show={mostrarForm}
        onHide={() => {
          setMostrarForm(false);
          setEditarDispositivo(null);
          refreshConfigSync();
        }}
        onGuardado={handleGuardado}
        dispositivo={editarDispositivo}
            ubicacionId={editarDispositivo?.ubicacion_id || filtroUbicacion}
      />
    </section>
  );
}

export default Dispositivos;
