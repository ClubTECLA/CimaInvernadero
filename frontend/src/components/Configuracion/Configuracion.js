import { useEffect, useState } from "react";
import Container from "react-bootstrap/Container";
import Col from "react-bootstrap/Col";
import Row from "react-bootstrap/Row";
import Modal from "react-bootstrap/Modal";

import { useAuth } from "../../context/AuthContext";
import { useLocation } from "../../context/LocationContext";
import { API_URL, fetchJson, getAssetUrl } from "../../utils/api";

import { AiFillEdit, AiFillDelete } from "react-icons/ai";
import { FiDatabase, FiHelpCircle } from "react-icons/fi";
import { iconoTipoDato } from "../../utils/tipoDatoIconos";

import ZonasForm from "./ZonasForm";
import UbicacionesForm from "./UbicacionesForm";
import TiposForm from "./TiposForm";
import UnidadForm from "./UnidadForm";
import MapaZonas, { zonasConLimites } from "./MapaZonas";
import { fetchAuth } from "../../utils/fetchAuth";
import LocationSelect from "../ui/LocationSelect";
import GatewayAdmin from "./GatewayAdmin";
import AlertSubscriptions from "./AlertSubscriptions";
import { obtenerPaginaZonas, paginasDeZonas, ZONAS_POR_PAGINA } from "./zonePagination";
import { DEMO_HOME } from "../../demo/monitorinHomeFixture";
import { etiquetaZona } from "../../utils/zonas";

const DISPOSITIVOS_POR_PAGINA = 8;

function normalizarTextoFiltro(valor) {
  return String(valor || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
}

function ImagenUbicacion({ ubicacion }) {
  const imagen = ubicacion?.image_path ? getAssetUrl(ubicacion.image_path) : null;
  const [imagenFallida, setImagenFallida] = useState(null);
  const mostrarPlaceholder = !imagen || imagenFallida === imagen;

  if (mostrarPlaceholder) {
    return (
      <div className="catalogos-location-image catalogos-location-image-placeholder" role="img" aria-label={`Aún no hay imagen del sitio ${ubicacion.nombre}`}>
        <FiHelpCircle aria-hidden="true" />
        <strong>Aún no hay imagen del sitio</strong>
        <span>Cuando agregue una fotografía, aparecerá aquí.</span>
      </div>
    );
  }

  return (
    <img
      className="catalogos-location-image"
      src={imagen}
      alt={`Imagen de ${ubicacion.nombre}`}
      onError={() => setImagenFallida(imagen)}
    />
  );
}

function Configuracion() {
  const { isAuthenticated } = useAuth();
  const { ubicaciones, ubicacionId, seleccionarUbicacion, recargarUbicaciones } = useLocation();
  const ubicacionesConfiguracion = ubicaciones;
  const [seccionConfiguracion, setSeccionConfiguracion] = useState("ubicaciones");
  const seccionesConfiguracion = [
    { id: "ubicaciones", label: "Ubicaciones" },
    { id: "dispositivos", label: "Tipos de dispositivo" },
    { id: "datos", label: "Tipos de datos" },
    ...(isAuthenticated ? [{ id: "gateways", label: "Gateways" }] : []),
    ...(isAuthenticated ? [{ id: "alertas", label: "Alertas" }] : []),
  ];

  const [zonas, setZonas] = useState([]);
  const [ubicacionSeleccionadaId, setUbicacionSeleccionadaId] = useState(ubicacionId);
  const [paginaZonas, setPaginaZonas] = useState(1);
  const [tipos, setTipos] = useState([]);
  const [dato, setDato] = useState([]);
  const [catalogosCargados, setCatalogosCargados] = useState(false);
  const [busquedaDispositivo, setBusquedaDispositivo] = useState("");
  const [categoriaDispositivo, setCategoriaDispositivo] = useState("");
  const [datoDispositivo, setDatoDispositivo] = useState("");
  const [paginaDispositivos, setPaginaDispositivos] = useState(1);
  const [zonaSeleccionadaId, setZonaSeleccionadaId] = useState(null);

  const [mostrarZona, setMostrarZona] = useState(false);
  const [editarZona, setEditarZona] = useState(null);
  const [mostrarTipo, setMostrarTipo] = useState(false);
  const [editarTipo, setEditarTipo] = useState(null);
  const [mostrarUnidad, setMostrarUnidad] = useState(false);
  const [mostrarUbicacion, setMostrarUbicacion] = useState(false);
  const [editarUbicacion, setEditarUbicacion] = useState(null);
  const [editarUnidad, setEditarUnidad] = useState(null);
  const [error, setError] = useState(null);
  const [eliminacionPendiente, setEliminacionPendiente] = useState(null);
  const [eliminando, setEliminando] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    Promise.all([
      fetchJson(`${API_URL}/api/catalogos/zonas`, { signal: controller.signal }),
      fetchJson(`${API_URL}/api/catalogos/tipos-dispositivo`, { signal: controller.signal }),
      fetchJson(`${API_URL}/api/catalogos/tipos-dato`, { signal: controller.signal }),
    ])
      .then(([zonasDatos, tiposDatos, tiposDatoDatos]) => {
        setZonas(zonasDatos);
        setTipos(tiposDatos);
        setDato(tiposDatoDatos);
        setError(null);
        setCatalogosCargados(true);
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          setError(err.message || "No fue posible cargar la configuración");
          setCatalogosCargados(true);
        }
      });

    return () => controller.abort();
    }, []);

  useEffect(() => {
    if (ubicacionId && String(ubicacionSeleccionadaId) !== String(ubicacionId)) setUbicacionSeleccionadaId(ubicacionId);
  }, [ubicacionId, ubicacionSeleccionadaId]);

  async function refresh(ruta, ubicacionPreferidaId = null) {
    if (ruta === "ubicaciones") {
      try {
        await recargarUbicaciones();
        if (ubicacionPreferidaId) {
          seleccionarUbicacion(String(ubicacionPreferidaId));
          setUbicacionSeleccionadaId(String(ubicacionPreferidaId));
        }
        setError(null);
      } catch (err) {
        setError(err.message || "No fue posible actualizar el catálogo");
      }
      return;
    }

    fetchJson(`${API_URL}/api/catalogos/${ruta}`)
      .then((datos) => {
        setError(null);
        switch (ruta) {
          case "zonas":
            setZonas(datos);
            break;
          case "tipos-dispositivo":
            setTipos(datos);
            break;
          case "tipos-dato":
            setDato(datos);
            break;
          default:
            window.print(`No se encontró ${ruta}`);
            break;
        }
      })
      .catch((err) => setError(err.message || "No fue posible actualizar el catálogo"));
  }

  const ubicacionSeleccionada = ubicacionesConfiguracion.find((item) => String(item.id) === String(ubicacionSeleccionadaId)) || ubicacionesConfiguracion[0];
  const zonasVisibles = zonas.filter((item) => !ubicacionSeleccionada || Number(item.ubicacion_id) === Number(ubicacionSeleccionada.id));
  const paginasZona = paginasDeZonas(zonasVisibles.length);
  const zonasPagina = obtenerPaginaZonas(zonasVisibles, paginaZonas);
  const tiposDispositivoFiltrados = tipos.filter((tipo) => {
    const categoria = String(tipo.categoria || "SENSOR").toUpperCase();
    if (categoria === "NODO") return false;
    const nombreCoincide = normalizarTextoFiltro(tipo.nombre).includes(normalizarTextoFiltro(busquedaDispositivo));
    const categoriaCoincide = !categoriaDispositivo || categoria === categoriaDispositivo;
    const datoCoincide = !datoDispositivo || (categoria === "SENSOR" && (tipo.tipo_dato_ids || []).some((id) => String(id) === datoDispositivo));
    return nombreCoincide && categoriaCoincide && datoCoincide;
  });
  const paginasDispositivos = Math.max(1, Math.ceil(tiposDispositivoFiltrados.length / DISPOSITIVOS_POR_PAGINA));
  const tiposDispositivoPagina = tiposDispositivoFiltrados.slice(
    (paginaDispositivos - 1) * DISPOSITIVOS_POR_PAGINA,
    paginaDispositivos * DISPOSITIVOS_POR_PAGINA
  );

  useEffect(() => setPaginaDispositivos(1), [busquedaDispositivo, categoriaDispositivo, datoDispositivo]);
  useEffect(() => setPaginaDispositivos((actual) => Math.min(actual, paginasDispositivos)), [paginasDispositivos]);

  useEffect(() => setPaginaZonas(1), [ubicacionSeleccionada?.id]);
  useEffect(() => setPaginaZonas((actual) => Math.min(actual, paginasZona)), [paginasZona]);

  function alternarZona(id) {
    setZonaSeleccionadaId((actual) => Number(actual) === Number(id) ? null : id);
    const indiceZona = zonasVisibles.findIndex((item) => Number(item.id) === Number(id));
    if (indiceZona >= 0) setPaginaZonas(Math.floor(indiceZona / ZONAS_POR_PAGINA) + 1);
  }

  function handleEliminar(id, nombre, ruta) {
    setError(null);
    setEliminacionPendiente({ id, nombre, ruta });
  }

  async function confirmarEliminacion() {
    if (!eliminacionPendiente || eliminando) return;
    const { id, ruta } = eliminacionPendiente;
    setEliminando(true);
    try {
      const res = await fetchAuth(`${API_URL}/api/catalogos/${ruta}/${id}`, {
        method: "DELETE",
      });

      if (!res.ok) {
        const datos = await res.json().catch(() => null);
        setEliminacionPendiente(null);
        setError(datos?.error || "No fue posible eliminar este elemento. Revise si todavía tiene elementos asociados.");
        return;
      }

      setEliminacionPendiente(null);
      await refresh(ruta);
    } catch (err) {
      setEliminacionPendiente(null);
      setError(err.message || "No fue posible completar la eliminación. Revise su conexión e inténtelo de nuevo.");
    } finally {
      setEliminando(false);
    }
  }

  return (
    <section>
      <Modal
        show={Boolean(eliminacionPendiente)}
        onHide={() => !eliminando && setEliminacionPendiente(null)}
        centered
        aria-labelledby="catalogo-delete-title"
      >
        <Modal.Header closeButton={!eliminando}>
          <Modal.Title id="catalogo-delete-title">Confirmar eliminación</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p className="mb-0">
            ¿Desea eliminar <strong>{eliminacionPendiente?.nombre}</strong>?
            {eliminacionPendiente?.ruta === "zonas"
              ? " Los nodos asignados quedarán sin zona y conservarán su posición."
              : " Esta acción no se puede deshacer."}
          </p>
        </Modal.Body>
        <Modal.Footer>
          <button type="button" className="btn btn-secondary" onClick={() => setEliminacionPendiente(null)} disabled={eliminando}>Cancelar</button>
          <button type="button" className="btn btn-danger" onClick={confirmarEliminacion} disabled={eliminando}>
            {eliminando ? "Eliminando…" : "Eliminar"}
          </button>
        </Modal.Footer>
      </Modal>
      {error && (
        <div className="container mt-3">
          <div className="alert alert-warning" role="alert">{error}</div>
        </div>
      )}
      <header className="configuration-heading">
        <h1>Configuración</h1>
        <p>Administre las ubicaciones y los elementos del sitio.</p>
      </header>
      <nav className="configuration-tabs" aria-label="Secciones de configuración">
        {seccionesConfiguracion.map((seccion) => (
          <button
            key={seccion.id}
            type="button"
            className={seccionConfiguracion === seccion.id ? "active" : ""}
            aria-current={seccionConfiguracion === seccion.id ? "page" : undefined}
            onClick={() => setSeccionConfiguracion(seccion.id)}
          >
            {seccion.label}
          </button>
        ))}
      </nav>
      <Container className="catalogos-section">
        <Row>
          <Col className="catalogos-display">
            {seccionConfiguracion === "ubicaciones" && <>
            <Container className="single-display card-component" id="ubicaciones">
              <div className="single-display-title"><h2>Ubicaciones</h2>{isAuthenticated && <button type="button" className="single-display-add" aria-label="Agregar ubicación" title="Agregar ubicación" onClick={() => { setEditarUbicacion(null); setMostrarUbicacion(true); }}><span aria-hidden="true">+</span></button>}</div>
              <div className="catalogos-location-toolbar">
                <LocationSelect
                  id="configuracion-ubicacion"
                  value={ubicacionSeleccionada?.id || ""}
                  onChange={(value) => { setUbicacionSeleccionadaId(value); seleccionarUbicacion(value); }}
                  label="Ubicación seleccionada"
                />
                {ubicacionSeleccionada && isAuthenticated && <div className="single-display-buttons"><button className="single-display-edit location-edit-action" aria-label={`Editar ${ubicacionSeleccionada.nombre}`} onClick={() => { setEditarUbicacion(ubicacionSeleccionada); setMostrarUbicacion(true); }}><AiFillEdit /><span>Editar</span></button>{!DEMO_HOME && <button className="single-display-delete" aria-label={`Eliminar ${ubicacionSeleccionada.nombre}`} onClick={() => handleEliminar(ubicacionSeleccionada.id, ubicacionSeleccionada.nombre, "ubicaciones")}><AiFillDelete /></button>}</div>}
              </div>
              {ubicacionSeleccionada && <div className="catalogos-location-content"><div className="catalogos-location-details"><span className="catalogos-location-id">ID {ubicacionSeleccionada.id}</span><p className="catalogos-location-description">{ubicacionSeleccionada.descripcion || "Sin descripción"}</p><div className="catalogos-location-measures"><span><strong>Largo</strong>{Number(ubicacionSeleccionada.largo).toFixed(2)} m</span><span><strong>Ancho</strong>{Number(ubicacionSeleccionada.ancho).toFixed(2)} m</span><span><strong>Altura</strong>{Number(ubicacionSeleccionada.altura).toFixed(2)} m</span></div></div><div className="catalogos-location-image-wrap"><ImagenUbicacion ubicacion={ubicacionSeleccionada} /></div></div>}
            </Container>
            <Container className="single-display card-component" id="zonas">
              <div className="single-display-title">
                <h2>Zonas</h2>
                {isAuthenticated && (
                  <button
                    type="button"
                    className="single-display-add"
                    aria-label="Agregar zona"
                    onClick={() => {
                      setMostrarZona(true);
                    }}
                  >
                    +
                  </button>
                )}
              </div>
              <Row className="g-3 zone-configuration-layout">
                <Col lg={8}>
                  <MapaZonas zonas={zonasVisibles} seleccionadaId={zonaSeleccionadaId} onSeleccionar={alternarZona} imagenPlano={ubicacionSeleccionada?.map_image_path} dimensiones={ubicacionSeleccionada} />
                </Col>
                <Col lg={4}>
                  <div className="zone-list-card">
                    <div className="zone-list-heading">
                      <h3>Zonas registradas</h3>
                      <span>{zonasVisibles.length}</span>
                      {paginasZona > 1 && <div className="zone-list-pagination" aria-label="Paginación de zonas">
                        <button type="button" aria-label="Página anterior de zonas" onClick={() => setPaginaZonas((actual) => actual - 1)} disabled={paginaZonas <= 1}>‹</button>
                        <span aria-live="polite">{paginaZonas} / {paginasZona}</span>
                        <button type="button" aria-label="Página siguiente de zonas" onClick={() => setPaginaZonas((actual) => actual + 1)} disabled={paginaZonas >= paginasZona}>›</button>
                      </div>}
                    </div>
                    <div className="zone-list-items">
                      {zonasPagina.map((z) => {
                        const mapIndex = zonasConLimites(zonasVisibles).findIndex((item) => Number(item.id) === Number(z.id));
                        const tieneLimites = mapIndex >= 0;
                        const esSinZona = String(z.zona).trim().toLowerCase() === "sin zona";
                        const seleccionada = Number(zonaSeleccionadaId) === Number(z.id);
                        return (
                          <div key={z.id} className={`zone-list-row${tieneLimites ? ` zone-list-color-${mapIndex % 5}` : ""}${seleccionada ? " selected" : ""}`}>
                            <button type="button" className="zone-list-select" onClick={() => tieneLimites && alternarZona(z.id)} disabled={!tieneLimites} aria-pressed={seleccionada}>
                              <span className={`zone-list-swatch${tieneLimites ? ` zone-color-${mapIndex % 5}` : " unbounded"}`} />
                              <span className="zone-list-copy"><strong>{etiquetaZona(z, mapIndex + 1)}</strong>
                                {tieneLimites ? <small>{Number(z.largo_inicio).toFixed(2)}–{Number(z.largo_fin).toFixed(2)} × {Number(z.ancho_inicio).toFixed(2)}–{Number(z.ancho_fin).toFixed(2)} m</small> : <small>Sin límites configurados</small>}
                              </span>
                            </button>
                            {isAuthenticated && !esSinZona && <div className="single-display-buttons zone-list-actions">
                              <button className="single-display-edit" aria-label={`Editar ${z.zona}`} onClick={() => { setEditarZona(z); setMostrarZona(true); }}><AiFillEdit /></button>
                              <button className="single-display-delete" aria-label={`Eliminar ${z.zona}`} onClick={() => handleEliminar(z.id, z.zona, "zonas")}><AiFillDelete /></button>
                            </div>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </Col>
              </Row>
            </Container>
            </>}
            {seccionConfiguracion === "dispositivos" && <>
            <Container className="single-display card-component" id="dispositivos">
              <div className="single-display-title">
                <h2>Tipos de dispositivo</h2>
                {isAuthenticated && (
                  <button type="button" className="single-display-add" onClick={() => setMostrarTipo(true)} aria-label="Agregar tipo de dispositivo">
                    +
                  </button>
                )}
              </div>
              <div className="catalogos-table-section catalogos-dispositivos-section">
                <div className="catalogo-device-filters" aria-label="Filtros de tipos de dispositivo">
                  <label className="catalogo-device-search">
                    <span>Buscar dispositivo</span>
                    <input
                      type="search"
                      value={busquedaDispositivo}
                      onChange={(event) => setBusquedaDispositivo(event.target.value)}
                      placeholder="Escriba un nombre"
                    />
                  </label>
                  <label>
                    <span>Categoría</span>
                    <select value={categoriaDispositivo} onChange={(event) => {
                      const siguienteCategoria = event.target.value;
                      setCategoriaDispositivo(siguienteCategoria);
                      if (siguienteCategoria && siguienteCategoria !== "SENSOR") setDatoDispositivo("");
                    }}>
                      <option value="">Todas las categorías</option>
                      <option value="SENSOR">Sensor</option>
                      <option value="ACTUADOR">Actuador</option>
                    </select>
                  </label>
                  <label>
                    <span>Dato asociado</span>
                    <select value={datoDispositivo} onChange={(event) => {
                      const siguienteDato = event.target.value;
                      setDatoDispositivo(siguienteDato);
                      if (siguienteDato) setCategoriaDispositivo("SENSOR");
                    }}>
                      <option value="">Todos los datos</option>
                      {dato.map((item) => <option key={item.id} value={String(item.id)}>{item.nombre}</option>)}
                    </select>
                  </label>
                  {(busquedaDispositivo || categoriaDispositivo || datoDispositivo) && (
                    <button className="catalogo-device-clear" type="button" onClick={() => {
                      setBusquedaDispositivo("");
                      setCategoriaDispositivo("");
                      setDatoDispositivo("");
                    }}>Limpiar filtros</button>
                  )}
                </div>
                <div className="catalogo-table-scroll">
                  <table className="catalogo-device-table">
                    <thead>
                      <tr>
                        {isAuthenticated && <th scope="col">ID</th>}
                        <th scope="col">Tipo de dispositivo</th>
                        <th scope="col">Categoría</th>
                        <th scope="col">Datos asociados</th>
                        {isAuthenticated && <th scope="col" className="catalogo-device-actions-heading">Acciones</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {tiposDispositivoPagina.map((t) => {
                        const categoria = t.categoria || "SENSOR";
                        const datosAsociados = categoria === "SENSOR"
                          ? (t.tipo_dato_ids || []).map((id) => dato.find((item) => Number(item.id) === Number(id))?.nombre).filter(Boolean)
                          : [];
                        return (
                          <tr key={t.id}>
                            {isAuthenticated && <td className="catalogo-device-id-cell" data-label="ID"><span className="admin-record-id">{t.id}</span></td>}
                            <th scope="row" className="catalogo-device-name">{t.nombre}</th>
                            <td className="catalogo-device-category-cell" data-label="Categoría">
                              <span className={`catalogo-category catalogo-category-${String(categoria).toLowerCase()}`}>
                                {categoria === "ACTUADOR" ? "Actuador" : "Sensor"}
                              </span>
                            </td>
                            <td className="catalogo-device-data catalogo-device-data-cell" data-label="Datos asociados">
                              {categoria === "SENSOR"
                                ? datosAsociados.length ? datosAsociados.join(" · ") : "Sin datos asociados"
                                : "—"}
                            </td>
                            {isAuthenticated && <td className="catalogo-device-actions-cell" data-label="Acciones">
                              <div className="single-display-buttons catalogo-device-actions">
                                <button className="single-display-edit" aria-label={`Editar ${t.nombre}`} onClick={() => { setMostrarTipo(true); setEditarTipo(t); }}>
                                  <AiFillEdit />
                                </button>
                                <button className="single-display-delete" aria-label={`Eliminar ${t.nombre}`} onClick={() => handleEliminar(t.id, t.nombre, "tipos-dispositivo")}>
                                  <AiFillDelete />
                                </button>
                              </div>
                            </td>}
                          </tr>
                        );
                      })}
                      {tiposDispositivoFiltrados.length === 0 && <tr><td className="catalogo-device-empty" colSpan={isAuthenticated ? 5 : 3}>No hay tipos de dispositivo que coincidan con estos filtros.</td></tr>}
                    </tbody>
                  </table>
                </div>
                {tiposDispositivoFiltrados.length > 0 && <div className="catalogo-device-pagination">
                  <span>Mostrando {(paginaDispositivos - 1) * DISPOSITIVOS_POR_PAGINA + 1}–{Math.min(paginaDispositivos * DISPOSITIVOS_POR_PAGINA, tiposDispositivoFiltrados.length)} de {tiposDispositivoFiltrados.length}</span>
                  {paginasDispositivos > 1 && <nav aria-label="Páginas de tipos de dispositivo">
                    <button type="button" onClick={() => setPaginaDispositivos((actual) => actual - 1)} disabled={paginaDispositivos <= 1}>Anterior</button>
                    <span aria-live="polite">Página {paginaDispositivos} de {paginasDispositivos}</span>
                    <button type="button" onClick={() => setPaginaDispositivos((actual) => actual + 1)} disabled={paginaDispositivos >= paginasDispositivos}>Siguiente</button>
                  </nav>}
                </div>}
              </div>
            </Container>
            </>}
            {seccionConfiguracion === "datos" && <>
            <Container className="single-display card-component" id="datos">
              <div className="single-display-title">
                <h2>Tipos de dato</h2>
                {isAuthenticated && (
                  <button
                    type="button"
                    className="single-display-add"
                    aria-label="Agregar tipo de dato"
                    onClick={() => setMostrarUnidad(true)}
                  >
                    +
                  </button>
                )}
              </div>
              <div className="catalogos-table-section catalogos-datos-section catalogo-datos-grid">
                {!catalogosCargados && <p className="catalogo-dato-empty" role="status">Cargando tipos de dato…</p>}
                {catalogosCargados && !error && dato.length === 0 && <div className="catalogo-dato-empty" role="status">
                  <span className="catalogo-dato-empty__icon"><FiDatabase aria-hidden="true" /></span>
                  <div><strong>No hay tipos de dato registrados</strong>
                    <p>{isAuthenticated ? "Use el botón + para agregar el primero." : "Cuando se registren, aparecerán aquí."}</p>
                  </div>
                </div>}
                {dato.map((d) => {
                  const Icono = iconoTipoDato(d.icono, d.nombre);
                  return (
                    <div key={d.id} className="single-display-config catalogo-dato-row">
                      <span className="catalogo-dato-icon" aria-hidden="true"><Icono /></span>
                      <div className="single-display-info catalogo-dato-info">
                        <span className="catalogo-dato-name" title={d.nombre} aria-label={d.nombre}>{d.nombre}</span>
                        <span className="catalogo-dato-meta">
                          {isAuthenticated && <small className="admin-record-id">ID {d.id}</small>}
                          <span className="catalogo-dato-unidad">{d.unidad || "Sin unidad"}</span>
                        </span>
                      </div>
                      <div className="single-display-buttons">
                        {isAuthenticated && (
                          <button
                            className="single-display-edit"
                            aria-label={`Editar ${d.nombre}`}
                            onClick={() => {
                              setMostrarUnidad(true);
                              setEditarUnidad(d);
                            }}
                          >
                            <AiFillEdit />
                          </button>
                        )}

                        {isAuthenticated && (
                          <button
                            className="single-display-delete"
                            aria-label={`Eliminar ${d.nombre}`}
                            onClick={() => handleEliminar(d.id, d.nombre, "tipos-dato")}
                          >
                            <AiFillDelete />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Container>
            </>}
            {isAuthenticated && seccionConfiguracion === "gateways" && <GatewayAdmin />}
            {isAuthenticated && seccionConfiguracion === "alertas" && <AlertSubscriptions />}
          </Col>
        </Row>
      </Container>
      <ZonasForm
        show={mostrarZona}
        onHide={() => {
          setMostrarZona(false);
          setEditarZona(null);
        }}
        onGuardado={() => refresh("zonas")}
        componente={editarZona}
        zonas={zonasVisibles}
        ubicacion={ubicacionSeleccionada}
      />
      <UbicacionesForm show={mostrarUbicacion} onHide={() => { setMostrarUbicacion(false); setEditarUbicacion(null); }} onGuardado={(ubicacion) => refresh("ubicaciones", ubicacion?.id)} componente={editarUbicacion} />
      <TiposForm
        show={mostrarTipo}
        onHide={() => {
          setMostrarTipo(false);
          setEditarTipo(null);
        }}
        onGuardado={() => refresh("tipos-dispositivo")}
        componente={editarTipo}
      />
      <UnidadForm
        show={mostrarUnidad}
        onHide={() => {
          setMostrarUnidad(false);
          setEditarUnidad(null);
        }}
        onGuardado={() => refresh("tipos-dato")}
        componente={editarUnidad}
      />
    </section>
  );
}

export default Configuracion;
