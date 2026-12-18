import { useState, useEffect, useCallback, useRef } from "react";
import Modal from "react-bootstrap/Modal";

import { fetchAuth } from "../../utils/fetchAuth";
import ConfigSyncStatus from "../ui/ConfigSyncStatus";
import { cambioPendiente, useConfigSync } from "../../utils/configSync";
import { IDS_FIRMWARE_CONOCIDOS, PATRON_ID_FIRMWARE, esIdFirmwareConocido, modeloFirmware, normalizarIdFirmware, numeroIdFirmware } from "../../utils/sensorFirmwareIds";
import EstadoSolicitado from "../ui/EstadoSolicitado";
import { API_URL, getAssetUrl } from "../../utils/api";
import { mostrarPorcentajeBateria } from "../../utils/dispositivoFormatters";
import { useSiteDimensions } from "../../context/SiteDimensionsContext";
import { useLocation } from "../../context/LocationContext";
import defaultSoilIllustration from "../../Assets/default-soil-illustration-v4.png";

const estadoOpciones = [
  { value: "OPERATIVO", label: "Operativo" },
  { value: "INACTIVO", label: "Inactivo" },
  { value: "EN MANTENIMIENTO", label: "En mantenimiento" },
];

async function leerRespuesta(respuesta, mensajePredeterminado) {
  const datos = await respuesta.json().catch(() => null);
  if (!respuesta.ok) throw new Error(datos?.error || mensajePredeterminado);
  return datos;
}

function DispositivosForm({ show, onHide, onGuardado, dispositivo, ubicacionId }) {
  const { dimensions: dimensionesActuales, loading: cargandoDimensiones } = useSiteDimensions();
  const { ubicaciones, ubicacionActual } = useLocation();
  const ubicacionFormulario = ubicaciones.find((ubicacion) =>
    String(ubicacion.id) === String(dispositivo?.ubicacion_id || ubicacionId || ubicacionActual?.id),
  ) || ubicacionActual;
  const dimensionesSitio = ubicacionFormulario ? {
    largo: Number(ubicacionFormulario.largo),
    ancho: Number(ubicacionFormulario.ancho),
    altura: Number(ubicacionFormulario.altura),
  } : dimensionesActuales;
  const ubicacionFormularioId = ubicacionFormulario?.id || ubicacionId || null;
  const imagenPlano = getAssetUrl(ubicacionFormulario?.map_image_path);
  const [imagenPlanoCargada, setImagenPlanoCargada] = useState(imagenPlano);
  const [nodoPersistidoId, setNodoPersistidoId] = useState(dispositivo?.id || null);
  const nodoActivoId = dispositivo?.id || nodoPersistidoId;
  const esEdicion = Boolean(nodoActivoId);
  const { nodos: configSync, cargado: configSyncCargado, refresh: refreshConfigSync } = useConfigSync({ nodoId: nodoActivoId, enabled: Boolean(show && nodoActivoId) });
  const cambioEstadoNodo = cambioPendiente(configSync, "estado_nodo");
  const [nombre, setNombre] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [firmwareNodeId, setFirmwareNodeId] = useState("");
  const [macAddress, setMacAddress] = useState("");
  const [identityLoading, setIdentityLoading] = useState(false);
  const [identityLoadFailed, setIdentityLoadFailed] = useState(false);
  const [estado, setEstado] = useState(null);
  const [tipoAlimentacion, setTipoAlimentacion] = useState("BATERIA");
  const [largo, setLargo] = useState("0");
  const [ancho, setAncho] = useState("0");
  const [altura, setAltura] = useState("0");
  const [zonas, setZonas] = useState([]);
  const [tiposComponente, setTiposComponente] = useState([]);
  const [componentes, setComponentes] = useState([]);
  const [componentSaveStatus, setComponentSaveStatus] = useState("");
  const [nombresSensores, setNombresSensores] = useState({});
  // ID lógico con el que el firmware reporta cada sensor (por ejemplo dht22-1 o sen0193-1).
  const [idsFirmwareSensores, setIdsFirmwareSensores] = useState({});
  const [idsFirmwareGuardados, setIdsFirmwareGuardados] = useState({});
  const [nuevoTipoComponente, setNuevoTipoComponente] = useState("");
  const [nuevoEstadoComponente, setNuevoEstadoComponente] = useState("OPERATIVO");
  const [guardandoComponente, setGuardandoComponente] = useState(false);
  const [imagenSeleccionada, setImagenSeleccionada] = useState(null);
  const imagenInputRef = useRef(null);
  const [imagePathNodo, setImagePathNodo] = useState(dispositivo?.image_path_nodo || null);
  const [imagenPrevia, setImagenPrevia] = useState(null);
  const [quitarImagen, setQuitarImagen] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const [campoError, setCampoError] = useState(null);
  const mapaFrameRef = useRef(null);
  const [mapaRender, setMapaRender] = useState(null);
  const nombreRef = useRef(null);
  const estadoRef = useRef(null);
  const largoRef = useRef(null);
  const anchoRef = useRef(null);
  const alturaRef = useRef(null);
  const errorRef = useRef(null);
  const mapaProporcion = dimensionesSitio?.largo > 0 && dimensionesSitio?.ancho > 0
    ? dimensionesSitio.largo / dimensionesSitio.ancho
    : 4 / 3;

  useEffect(() => {
    if (!show || !mapaFrameRef.current) return undefined;

    const ajustarMapa = () => {
      const anchoDisponible = mapaFrameRef.current?.getBoundingClientRect().width || 0;
      if (!anchoDisponible) return;

      const altoMaximo = Math.min(window.innerHeight * 0.48, 390);
      const ancho = Math.min(anchoDisponible, altoMaximo * mapaProporcion);
      const alto = ancho / mapaProporcion;
      setMapaRender((actual) => actual && Math.abs(actual.ancho - ancho) < 1 && Math.abs(actual.alto - alto) < 1
        ? actual
        : { ancho, alto });
    };

    ajustarMapa();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(ajustarMapa);
    observer?.observe(mapaFrameRef.current);
    window.addEventListener("resize", ajustarMapa);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", ajustarMapa);
    };
  }, [show, mapaProporcion]);
  const opcionesEstadoNodo = estado?.value === "FALLANDO"
    ? [...estadoOpciones, { value: "FALLANDO", label: "Sin respuesta reciente (automático)", isDisabled: true }]
    : estado?.value === "SIN INICIALIZAR"
      ? [...estadoOpciones, { value: "SIN INICIALIZAR", label: "Sin inicializar (automático)", isDisabled: true }]
      : estadoOpciones;

  useEffect(() => setImagenPlanoCargada(imagenPlano), [imagenPlano]);

  useEffect(() => {
    if (!imagenSeleccionada) {
      setImagenPrevia(null);
      return undefined;
    }
    const url = URL.createObjectURL(imagenSeleccionada);
    setImagenPrevia(url);
    return () => URL.revokeObjectURL(url);
  }, [imagenSeleccionada]);

  const zonaCalculada = (() => {
    const coordenadas = [largo, ancho, altura].map(Number);
    if ([largo, ancho, altura].some((valor) => valor === "") || coordenadas.some((valor) => !Number.isFinite(valor) || valor < 0)) {
      return null;
    }
    const [x, y, z] = coordenadas;
    return zonas
      .filter((zona) =>
        zona.largo_inicio !== null && zona.largo_inicio !== undefined &&
        zona.ancho_inicio !== null && zona.ancho_inicio !== undefined &&
        x >= Number(zona.largo_inicio) && x <= Number(zona.largo_fin) &&
        y >= Number(zona.ancho_inicio) && y <= Number(zona.ancho_fin) &&
        (zona.altura_inicio == null || z >= Number(zona.altura_inicio)) &&
        (zona.altura_fin == null || z <= Number(zona.altura_fin)),
      )
      .sort((a, b) => Number(b.largo_inicio) - Number(a.largo_inicio))[0] || null;
  })();
  const ubicacionValida = [largo, ancho, altura].every((valor) =>
    valor !== "" && Number.isFinite(Number(valor)) && Number(valor) >= 0,
  ) && dimensionesSitio && Number(largo) <= dimensionesSitio.largo && Number(ancho) <= dimensionesSitio.ancho && Number(altura) <= dimensionesSitio.altura;
  const tiposDisponibles = tiposComponente.filter((tipo) =>
    tipo.categoria === "SENSOR" || tipo.categoria === "ACTUADOR",
  );

  const cargarComponentes = useCallback(async (id) => {
    if (!id) return;
    try {
      const respuesta = await fetch(`${API_URL}/api/dispositivos/nodos/${id}/componentes`);
      const datos = await leerRespuesta(respuesta, "No fue posible cargar los dispositivos del nodo");
      setComponentes(datos.filter((item) => item.estado !== "RETIRADO"));
      setNombresSensores((actuales) => Object.fromEntries(datos.filter((item) => item.categoria === "SENSOR").map((item) => [item.id, actuales[item.id] ?? item.nombre_personalizado ?? ""])));
    } catch (errorCarga) {
      setError(errorCarga.message);
    }
    try {
      const respuestaIds = await fetchAuth(`${API_URL}/api/gateway/v1/nodes/${id}/sensors`);
      if (!respuestaIds.ok) return;
      const mapeo = await respuestaIds.json();
      const guardados = Object.fromEntries((mapeo?.sensores || []).map((fila) => [fila.sensor_id, fila.sensor_firmware_id || ""]));
      setIdsFirmwareGuardados(guardados);
      setIdsFirmwareSensores(guardados);
    } catch {
      // Sin sesión o sin conexión: el campo queda vacío y no bloquea el resto de la ficha.
    }
  }, []);

  // Cambios de nombre e ID de firmware de los sensores que aún no se guardan.
  function cambiosSensoresPendientes() {
    return componentes.filter((item) => item.categoria === "SENSOR").map((item) => {
      const nombreNuevo = nombresSensores[item.id] ?? item.nombre_personalizado ?? "";
      const idEscrito = String(idsFirmwareSensores[item.id] ?? "").trim();
      const idNuevo = esIdFirmwareConocido(idEscrito) ? normalizarIdFirmware(idEscrito) : idEscrito;
      return {
        item,
        nombre: nombreNuevo !== (item.nombre_personalizado ?? "") ? nombreNuevo : null,
        idFirmware: item.estado !== "RETIRADO" && idNuevo && idNuevo !== (idsFirmwareGuardados[item.id] ?? "") ? idNuevo : null,
      };
    }).filter((cambio) => cambio.nombre !== null || cambio.idFirmware !== null);
  }

  function idFirmwareRepetido(item) {
    const valor = normalizarIdFirmware(idsFirmwareSensores[item.id]);
    if (!valor) return false;
    return componentes.some((otro) => otro.categoria === "SENSOR" && otro.estado !== "RETIRADO" && otro.id !== item.id &&
      normalizarIdFirmware(idsFirmwareSensores[otro.id]) === valor);
  }

  // Ayuda bajo el campo: qué sensor físico es, o por qué el ID no servirá.
  function avisoIdFirmware(item) {
    const valor = String(idsFirmwareSensores[item.id] ?? "").trim();
    const guardado = idsFirmwareGuardados[item.id] ?? "";
    const modelo = modeloFirmware(item.tipo, item.nombre);
    if (!valor) return { clase: "is-warning", texto: "Sin ID: el gateway no publicará este sensor." };
    if (modelo && numeroIdFirmware(valor, modelo) === null) {
      return { clase: "is-warning", texto: `Guardado como "${guardado || valor}": el firmware no lo reconoce y sus lecturas no llegarán. Elija el número para corregirlo.` };
    }
    if (!PATRON_ID_FIRMWARE.test(valor)) return { clase: "is-error", texto: "Use solo letras, números, punto, guion, guion bajo o dos puntos." };
    if (idFirmwareRepetido(item)) return { clase: "is-error", texto: "Repetido: otro sensor de este nodo ya usa este ID." };
    const conocido = IDS_FIRMWARE_CONOCIDOS.find((opcion) => opcion.id === normalizarIdFirmware(valor));
    if (!conocido) return { clase: "is-warning", texto: "El firmware actual no reconoce este ID: sus lecturas no llegarán." };
    return { clase: "is-ok", texto: conocido.texto };
  }

  // Campo del ID: prefijo fijo según el modelo y solo se elige el número; otros modelos usan texto libre.
  function campoIdFirmware(item) {
    const modelo = modeloFirmware(item.tipo, item.nombre);
    const comunes = { id: `sensor-firmware-id-${item.id}`, "aria-describedby": avisoIdFirmware(item).clase !== "is-ok" ? `sensor-firmware-hint-${item.id}` : undefined };
    if (!modelo) {
      return <input {...comunes} className="form-control" maxLength={100} pattern="[A-Za-z0-9._:-]+" placeholder="Ej. bme280-1"
        value={idsFirmwareSensores[item.id] ?? ""} onChange={(event) => setIdsFirmwareSensores((actuales) => ({ ...actuales, [item.id]: event.target.value }))} />;
    }
    const numero = numeroIdFirmware(idsFirmwareSensores[item.id], modelo);
    const usados = new Set(componentes.filter((otro) => otro.categoria === "SENSOR" && otro.estado !== "RETIRADO" && otro.id !== item.id)
      .map((otro) => normalizarIdFirmware(idsFirmwareSensores[otro.id])));
    return <div className="node-firmware-id-input">
      <select {...comunes} className="form-select" value={numero ?? ""}
        onChange={(event) => setIdsFirmwareSensores((actuales) => ({ ...actuales, [item.id]: event.target.value ? `${modelo.prefijo}${event.target.value}` : (idsFirmwareGuardados[item.id] ?? "") }))}>
        {numero === null && <option value="">Elija…</option>}
        {modelo.numeros.map((opcion) => {
          const enUso = usados.has(`${modelo.prefijo}${opcion.numero}`);
          return <option key={opcion.numero} value={opcion.numero} disabled={enUso} aria-label={enUso ? `${opcion.numero}, en uso` : String(opcion.numero)}>{opcion.numero}</option>;
        })}
      </select>
    </div>;
  }

  async function guardarCambiosSensores(cambios) {
    for (const { item, nombre: nombreSensor, idFirmware } of cambios) {
      const etiqueta = nombreSensor || item.nombre_personalizado || item.tipo || item.nombre || `sensor ${item.id}`;
      if (nombreSensor !== null) {
        const respuesta = await fetchAuth(`${API_URL}/api/dispositivos/nodos/${nodoActivoId}/componentes/sensor/${item.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nombre_personalizado: nombreSensor }),
        });
        await leerRespuesta(respuesta, `El nodo se guardó, pero no fue posible guardar el nombre de ${etiqueta}`);
      }
      if (idFirmware !== null) {
        const respuesta = await fetchAuth(`${API_URL}/api/gateway/v1/nodes/${nodoActivoId}/sensors`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sensor_id: Number(item.id), sensor_firmware_id: idFirmware }),
        });
        await leerRespuesta(respuesta, `El nodo se guardó, pero no fue posible guardar el ID de firmware de ${etiqueta}`);
        setIdsFirmwareGuardados((actuales) => ({ ...actuales, [item.id]: idFirmware }));
      }
    }
  }

  useEffect(() => {
    if (!show) return;
    setNodoPersistidoId(dispositivo?.id || null);
    setImagenSeleccionada(null);
    setImagePathNodo(dispositivo?.image_path_nodo || null);
    setQuitarImagen(false);
    setError(null);
    setComponentes([]);
    setComponentSaveStatus("");
    setNombresSensores({});
    setIdsFirmwareSensores({});
    setIdsFirmwareGuardados({});
    setNuevoTipoComponente("");
    setNuevoEstadoComponente("OPERATIVO");
    if (!dispositivo) limpiarForm();

    const filtroUbicacion = ubicacionFormularioId ? `&ubicacion_id=${encodeURIComponent(ubicacionFormularioId)}` : "";
    fetch(`${API_URL}/api/catalogos/zonas?t=${Date.now()}${filtroUbicacion}`)
      .then((res) => res.json())
      .then(setZonas);

    fetch(`${API_URL}/api/catalogos/tipos-dispositivo`)
      .then((res) => res.json())
      .then((datos) => setTiposComponente(datos));

    if (dispositivo) {
      setIdentityLoading(true);
      setIdentityLoadFailed(false);
      setNombre(dispositivo.nombre || "");
      setDescripcion(dispositivo.descripcion_nodo || "");
      setFirmwareNodeId("");
      setMacAddress("");
      setTipoAlimentacion(dispositivo.tipo_alimentacion || "BATERIA");
      const estadoGuardado = String(dispositivo.estado || "").toUpperCase();
      setEstado(
        estadoOpciones.find((e) => e.value === estadoGuardado) ||
          (estadoGuardado === "FALLANDO"
            ? { value: "FALLANDO", label: "Sin respuesta reciente (automático)", isDisabled: true }
            : estadoGuardado === "SIN INICIALIZAR"
              ? { value: "SIN INICIALIZAR", label: "Sin inicializar (automático)", isDisabled: true }
              : null),
      );
      setLargo(String(dispositivo.largo ?? 0));
      setAncho(String(dispositivo.ancho ?? 0));
      setAltura(String(dispositivo.altura ?? 0));
      cargarComponentes(dispositivo.id);
      fetchAuth(`${API_URL}/api/dispositivos/nodos/${dispositivo.id}/configuracion`)
        .then((res) => leerRespuesta(res, "No fue posible cargar la configuración privada del nodo"))
        .then((datos) => {
          setFirmwareNodeId(datos.firmware_node_id == null ? "" : String(datos.firmware_node_id));
          setMacAddress(datos.mac_address || "");
        })
        .catch((errorCarga) => { setIdentityLoadFailed(true); setError(errorCarga.message); })
        .finally(() => setIdentityLoading(false));
    } else {
      setIdentityLoading(false);
      setIdentityLoadFailed(false);
    }
  }, [show, dispositivo, cargarComponentes, ubicacionFormularioId]);

  async function agregarComponente() {
    if (!nuevoTipoComponente || !nodoActivoId) return;
    setGuardandoComponente(true);
    setComponentSaveStatus("");
    setError(null);
    try {
      const respuesta = await fetchAuth(`${API_URL}/api/dispositivos/nodos/${nodoActivoId}/componentes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tipo_id: Number(nuevoTipoComponente), estado: nuevoEstadoComponente }),
      });
      await leerRespuesta(respuesta, "No fue posible agregar el componente");
      setNuevoTipoComponente("");
      setNuevoEstadoComponente("OPERATIVO");
      await cargarComponentes(nodoActivoId);
      setComponentSaveStatus("Componente guardado. Asígnele su ID de firmware para que el gateway lo publique.");
    } catch (errorComponente) {
      setError(errorComponente.message);
    } finally {
      setGuardandoComponente(false);
    }
  }

  async function actualizarComponente(componente, cambios) {
    const categoria = componente.categoria === "ACTUADOR" ? "actuador" : "sensor";
    setComponentSaveStatus("");
    setError(null);
    try {
      const respuesta = await fetchAuth(`${API_URL}/api/dispositivos/nodos/${nodoActivoId}/componentes/${categoria}/${componente.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cambios),
      });
      await leerRespuesta(respuesta, "No fue posible actualizar el componente");
      await cargarComponentes(nodoActivoId);
      refreshConfigSync();
      setComponentSaveStatus(cambios.estado
        ? "Estado guardado. Abajo verá cuándo lo aplica el gateway."
        : "Cambios guardados en Monitorin.");
      return true;
    } catch (errorComponente) {
      setError(errorComponente.message);
      return false;
    }
  }

  async function eliminarComponente(componente) {
    const pregunta = componente.categoria === "SENSOR"
      ? `¿Retirar ${componente.tipo || "este sensor"} del nodo? Sus lecturas se conservarán.`
      : `¿Eliminar ${componente.tipo || "este componente"} del nodo?`;
    if (!window.confirm(pregunta)) return;
    const categoria = componente.categoria === "ACTUADOR" ? "actuador" : "sensor";
    setComponentSaveStatus("");
    setError(null);
    try {
      const respuesta = await fetchAuth(`${API_URL}/api/dispositivos/nodos/${nodoActivoId}/componentes/${categoria}/${componente.id}`, { method: "DELETE" });
      await leerRespuesta(respuesta, "No fue posible eliminar el componente");
      await cargarComponentes(nodoActivoId);
      setComponentSaveStatus(categoria === "sensor" ? "Sensor retirado de la lista activa. Su historial se conserva." : "Componente eliminado.");
    } catch (errorComponente) {
      setError(errorComponente.message);
    }
  }


  async function handleGuardar() {
    setCampoError(null);
    const enfocarCampo = (campo, ref) => {
      setCampoError(campo);
      requestAnimationFrame(() => {
        const elemento = ref.current;
        elemento?.scrollIntoView?.({ behavior: "smooth", block: "center" });
        if (typeof elemento?.focus === "function") elemento.focus();
        else elemento?.querySelector?.("input")?.focus();
      });
    };

    if (!nombre.trim()) {
      setError("Escriba el nombre del nodo.");
      enfocarCampo("nombre", nombreRef);
      return;
    }
    if (!estado) {
      setError("Seleccione el estado del nodo.");
      enfocarCampo("estado", estadoRef);
      return;
    }

    if (!dimensionesSitio) {
      setError("No se pudieron cargar las medidas del sitio. Inténtelo de nuevo.");
      enfocarCampo("ubicacion", mapaFrameRef);
      return;
    }

    const coordenadas = [largo, ancho, altura].map(Number);
    const campoUbicacionInvalido = [largo, ancho, altura].findIndex((valor, indice) =>
      valor === "" || !Number.isFinite(coordenadas[indice]) || coordenadas[indice] < 0 ||
      coordenadas[indice] > [dimensionesSitio.largo, dimensionesSitio.ancho, dimensionesSitio.altura][indice],
    );
    if (campoUbicacionInvalido !== -1) {
      setError("Revise la ubicación marcada. Ingrese un valor válido dentro de las medidas del sitio.");
      enfocarCampo(["largo", "ancho", "altura"][campoUbicacionInvalido], [largoRef, anchoRef, alturaRef][campoUbicacionInvalido]);
      return;
    }
    const cambiosSensores = esEdicion ? cambiosSensoresPendientes() : [];
    const idInvalido = cambiosSensores.find((cambio) => cambio.idFirmware !== null && !PATRON_ID_FIRMWARE.test(cambio.idFirmware));
    if (idInvalido) {
      setError("Revise el ID en el firmware de los sensores: use solo letras, números, punto, guion, guion bajo o dos puntos.");
      document.getElementById(`sensor-firmware-id-${idInvalido.item.id}`)?.focus();
      return;
    }
    const idRepetido = cambiosSensores.find((cambio) => cambio.idFirmware !== null && idFirmwareRepetido(cambio.item));
    if (idRepetido) {
      setError(`El ID en el firmware ${idRepetido.idFirmware} está repetido. Cada sensor del nodo necesita un ID distinto.`);
      document.getElementById(`sensor-firmware-id-${idRepetido.item.id}`)?.focus();
      return;
    }
    setGuardando(true);
    setError(null);
    let nuevaImagenSubida = null;

    try {
      let imagePath = imagePathNodo;
      if (imagenSeleccionada) {
        const formularioImagen = new FormData();
        formularioImagen.append("imagen", imagenSeleccionada);
        const respuestaImagen = await fetchAuth(`${API_URL}/api/uploads/dispositivos`, {
          method: "POST",
          body: formularioImagen,
        });
        const datosImagen = await leerRespuesta(respuestaImagen, "No fue posible cargar la imagen del nodo");
        imagePath = datosImagen.image_path;
        nuevaImagenSubida = imagePath;
      } else if (quitarImagen) {
        imagePath = null;
      }

      const res = await fetchAuth(
        esEdicion
          ? `${API_URL}/api/dispositivos/nodos/${nodoActivoId}`
          : `${API_URL}/api/dispositivos/nodos`,
        {
          method: esEdicion ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nombre,
            descripcion: descripcion.trim() || null,
            ...(esEdicion ? { firmware_node_id: firmwareNodeId.trim() || null } : {}),
            mac_address: macAddress.trim() || null,
            tipo_alimentacion: tipoAlimentacion,
            bateria_quimica: null,
            bateria_capacidad_mah: null,
            estado: estado.value === "FALLANDO" ? undefined : estado.value === "SIN INICIALIZAR" ? "OPERATIVO" : estado.value,
            ubicacion: {
              ubicacion_id: Number(ubicacionFormularioId || 1),
              largo: coordenadas[0],
              ancho: coordenadas[1],
              altura: coordenadas[2],
            },
            image_path: imagePath,
          }),
        },
      );

      const guardado = await leerRespuesta(res, "No fue posible guardar el nodo");
      // La imagen ya quedó asociada al nodo; un error posterior no debe borrarla.
      nuevaImagenSubida = null;

      const imagenAnterior = imagePathNodo;
      setImagePathNodo(imagePath);
      if (imagenAnterior && imagenAnterior !== imagePath) {
        fetchAuth(`${API_URL}/api/uploads/dispositivos`, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image_path: imagenAnterior }),
        }).catch(() => {});
      }

      if (cambiosSensores.length) {
        await guardarCambiosSensores(cambiosSensores);
        await cargarComponentes(nodoActivoId);
        refreshConfigSync();
      }

      const idNodoGuardado = nodoActivoId || guardado.id;
      setNodoPersistidoId(idNodoGuardado);
      if (!esEdicion && guardado.firmware_node_id != null) {
        setFirmwareNodeId(String(guardado.firmware_node_id));
      }
      onGuardado(idNodoGuardado);
      if (!esEdicion) {
        setError(null);
        setComponentes([]);
      } else {
        onHide();
      }
    } catch (error) {
      if (nuevaImagenSubida) {
        fetchAuth(`${API_URL}/api/uploads/dispositivos`, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image_path: nuevaImagenSubida }),
        }).catch(() => {});
      }
      setError(error instanceof TypeError
        ? "No se pudo conectar para guardar el nodo. Revise su conexión e inténtelo de nuevo."
        : error.message || "No se pudo guardar el nodo. Revise los datos e inténtelo de nuevo.");
      requestAnimationFrame(() => {
        errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        errorRef.current?.focus({ preventScroll: true });
      });
    } finally {
      setGuardando(false);
    }
  }

  function limpiarForm() {
    setNombre("");
    setDescripcion("");
    setFirmwareNodeId("");
    setMacAddress("");
    setTipoAlimentacion("BATERIA");
    setEstado({ value: "SIN INICIALIZAR", label: "Sin inicializar (automático)", isDisabled: true });
    setLargo("0");
    setAltura("0");
    setAncho("0");
    setImagenSeleccionada(null);
    if (imagenInputRef.current) imagenInputRef.current.value = "";
    setQuitarImagen(false);
    setError(null);
  }

  function seleccionarPosicionMapa(event) {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width || !bounds.height || !dimensionesSitio) return;
    const x = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
    const y = Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height));
    setLargo((x * dimensionesSitio.largo).toFixed(2));
    setAncho((y * dimensionesSitio.ancho).toFixed(2));
    setError(null);
    setCampoError(null);
  }

  function moverPosicionMapa(event) {
    const pasos = { ArrowRight: [0.1, 0], ArrowLeft: [-0.1, 0], ArrowDown: [0, 0.1], ArrowUp: [0, -0.1] };
    const paso = pasos[event.key];
    if (!paso || !dimensionesSitio) return;
    event.preventDefault();
    setLargo((actual) => Math.min(dimensionesSitio.largo, Math.max(0, Number(actual || 0) + paso[0])).toFixed(2));
    setAncho((actual) => Math.min(dimensionesSitio.ancho, Math.max(0, Number(actual || 0) + paso[1])).toFixed(2));
    setError(null);
    setCampoError(null);
  }

  return (
    <Modal show={show} onHide={onHide} size="lg">
      <Modal.Header closeButton>
        <Modal.Title>
          {esEdicion ? "Editar nodo" : "Registrar nodo"}
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {error && <div ref={errorRef} className="alert alert-danger node-form-error" role="alert" aria-live="assertive" aria-atomic="true" tabIndex={-1}>{error}</div>}
        {nodoPersistidoId && !dispositivo && <div className="alert alert-success py-2">Nodo guardado. Ya puede agregar sus sensores y actuadores.</div>}
        <div className="form-group mb-3">
          <label className="form-label fw-bold">Nombre del nodo *</label>
          <input
            ref={nombreRef}
            type="text"
            className={`form-control${campoError === "nombre" ? " is-invalid" : ""}`}
            value={nombre}
            aria-invalid={campoError === "nombre"}
            onChange={(e) => { setNombre(e.target.value); if (campoError === "nombre") setCampoError(null); }}
            placeholder="Ej: Nodo 1"
          />
        </div>

        <section className="node-hardware-identity mb-3" aria-labelledby="node-hardware-identity-title">
          <h3 id="node-hardware-identity-title" className="h6 fw-bold">Identificación de la placa</h3>
          <p className="form-text">La placa se identifica por su MAC de radio. El ID lo asigna Monitorin y el gateway se lo entrega a la placa; no hace falta grabarlo a mano.</p>
          {identityLoading && <p role="status" className="form-text">Cargando identificación guardada…</p>}
          <div className="form-group mb-3">
            <label className="form-label" htmlFor="node-firmware-id">ID automático</label>
            <input id="node-firmware-id" type="text" className="form-control" value={firmwareNodeId || (esEdicion ? "Cargando…" : "Se asignará al guardar")} readOnly aria-readonly="true" />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="node-mac-address">Dirección MAC de radio</label>
            <input id="node-mac-address" type="text" className="form-control" value={macAddress} onChange={(event) => setMacAddress(event.target.value.toUpperCase())} placeholder="Ej. 24:6F:28:AB:CD:EF" maxLength={17} inputMode="text" autoComplete="off" spellCheck="false" />
          </div>
        </section>

        <div className="form-group mb-3">
          <label className="form-label" htmlFor="node-description">Descripción (opcional)</label>
          <textarea
            id="node-description"
            className="form-control"
            rows="2"
            maxLength={500}
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            placeholder="Nota breve sobre el nodo o algún detalle importante"
          />
        </div>

        <div className="form-group mb-3">
          <label htmlFor="node-status" className="form-label fw-bold">Estado *</label>
          <select
            id="node-status"
            ref={estadoRef}
            className={`form-select${campoError === "estado" ? " is-invalid" : ""}`}
            value={estado?.value || ""}
            onChange={(event) => {
              const opcion = opcionesEstadoNodo.find((item) => item.value === event.target.value);
              if (!opcion || opcion.isDisabled) return;
              setEstado(opcion);
              if (campoError === "estado") setCampoError(null);
            }}
          >
            <option value="" disabled>Seleccione un estado</option>
            {opcionesEstadoNodo.map((opcion) => (
              <option key={opcion.value} value={opcion.value} disabled={opcion.isDisabled}>
                {opcion.label}
              </option>
            ))}
          </select>
          {cambioEstadoNodo && <div><EstadoSolicitado cambio={cambioEstadoNodo} /></div>}
          {!dispositivo && <small className="node-state-hint">Al guardarlo aparecerá como “Sin inicializar” hasta recibir la primera comunicación.</small>}
        </div>

        <div className={`node-location-card${campoError === "ubicacion" ? " location-invalid" : ""}`}>
          <div className="node-location-heading">
            <div>
              <p className="text-muted fw-bold mb-0">Ubicación del nodo *</p>
              <small className="node-location-map-help">{imagenPlanoCargada ? "Seleccione el punto del nodo; el marcador rojo muestra su posición. También puede escribir las distancias." : "Fondo ilustrado predeterminado. Las zonas y la posición se calculan con las medidas del espacio."}</small>
            </div>
            <span className="node-location-size" title="Largo × ancho × altura">
              {dimensionesSitio
                ? `${dimensionesSitio.largo.toFixed(2)} × ${dimensionesSitio.ancho.toFixed(2)} × ${dimensionesSitio.altura.toFixed(2)} m`
                : cargandoDimensiones ? "Cargando medidas…" : "Medidas no disponibles"}
            </span>
          </div>
          <div className="node-location-layout">
            <div ref={mapaFrameRef} className="node-location-map-frame" tabIndex={-1}>
            <button
              type="button"
              className={`node-location-map${imagenPlanoCargada ? " has-site-plan" : " is-guide-map"}`}
              style={{
                aspectRatio: `${mapaProporcion}`,
                width: mapaRender ? `${mapaRender.ancho}px` : "100%",
                height: mapaRender ? `${mapaRender.alto}px` : undefined,
              }}
              onClick={seleccionarPosicionMapa}
              onKeyDown={moverPosicionMapa}
              disabled={!dimensionesSitio}
              aria-label={`${imagenPlanoCargada ? "Plano" : "Guía de ubicación"} de ${ubicacionFormulario?.nombre || "la ubicación seleccionada"}. Haga clic o use las flechas para colocar el nodo.`}
              title="Seleccione un punto para colocar el nodo"
            >
              <img className={`node-location-map-background${imagenPlanoCargada ? "" : " is-default"}`} src={imagenPlanoCargada || defaultSoilIllustration} alt="" aria-hidden="true" onError={(event) => { if (imagenPlanoCargada) setImagenPlanoCargada(null); else event.currentTarget.style.visibility = "hidden"; }} />
              <span className="node-location-map-zones" aria-hidden="true">
                {dimensionesSitio && zonas.filter((zona) => [zona.largo_inicio, zona.largo_fin, zona.ancho_inicio, zona.ancho_fin].every((valor) => valor !== null && valor !== undefined && valor !== "")).map((zona, index) => {
                  const left = Number(zona.largo_inicio) / dimensionesSitio.largo * 100;
                  const top = Number(zona.ancho_inicio) / dimensionesSitio.ancho * 100;
                  const width = (Number(zona.largo_fin) - Number(zona.largo_inicio)) / dimensionesSitio.largo * 100;
                  const height = (Number(zona.ancho_fin) - Number(zona.ancho_inicio)) / dimensionesSitio.ancho * 100;
                  return <span key={zona.id} className={`node-location-map-zone zone-color-${index % 5}`} style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}>{zona.zona}</span>;
                })}
              </span>
              <span className="node-location-map-marker" style={{ left: `${Number(largo) / (dimensionesSitio?.largo || 1) * 100}%`, top: `${Number(ancho) / (dimensionesSitio?.ancho || 1) * 100}%` }} aria-hidden="true"><span /></span>
            </button>
            </div>
            <div className="node-coordinate-grid">
            <div>
              <label className="form-label">Desde la entrada (m)</label>
              <input ref={largoRef} type="number" className={`form-control${campoError === "largo" ? " is-invalid" : ""}`} aria-invalid={campoError === "largo"} value={largo} onChange={(e) => { setLargo(e.target.value); setError(null); if (campoError === "largo" || campoError === "ubicacion") setCampoError(null); }} onWheel={(e) => e.target.blur()} placeholder={dimensionesSitio ? `0 a ${dimensionesSitio.largo}` : "Cargando…"} min="0" max={dimensionesSitio?.largo} step="0.1" disabled={!dimensionesSitio} />
            </div>
            <div>
              <label className="form-label">Desde el lado izquierdo (m)</label>
              <input ref={anchoRef} type="number" className={`form-control${campoError === "ancho" ? " is-invalid" : ""}`} aria-invalid={campoError === "ancho"} value={ancho} onChange={(e) => { setAncho(e.target.value); setError(null); if (campoError === "ancho" || campoError === "ubicacion") setCampoError(null); }} onWheel={(e) => e.target.blur()} placeholder={dimensionesSitio ? `0 a ${dimensionesSitio.ancho}` : "Cargando…"} min="0" max={dimensionesSitio?.ancho} step="0.1" disabled={!dimensionesSitio} />
            </div>
            <div>
              <label className="form-label">Desde el suelo (m)</label>
              <input ref={alturaRef} type="number" className={`form-control${campoError === "altura" ? " is-invalid" : ""}`} aria-invalid={campoError === "altura"} value={altura} onChange={(e) => { setAltura(e.target.value); setError(null); if (campoError === "altura" || campoError === "ubicacion") setCampoError(null); }} onWheel={(e) => e.target.blur()} placeholder={dimensionesSitio ? `0 a ${dimensionesSitio.altura}` : "Cargando…"} min="0" max={dimensionesSitio?.altura} step="0.1" disabled={!dimensionesSitio} />
            </div>
            </div>
          </div>
          <div className="node-location-zone"><strong>Zona automática:</strong> {zonaCalculada?.zona || (ubicacionValida ? "Sin zona asignada" : "Complete una ubicación válida")}</div>
        </div>

        <div className="node-location-card node-power-card">
          <div>
            <label className="form-label fw-bold mb-1" htmlFor="node-power-source">Alimentación del nodo *</label>
            <select id="node-power-source" className="form-select" value={tipoAlimentacion} onChange={(event) => {
              setTipoAlimentacion(event.target.value);
            }}>
              <option value="BATERIA">Batería</option>
              <option value="CORRIENTE_DIRECTA">Corriente directa</option>
            </select>
          </div>
          <div className="node-power-summary">
            {tipoAlimentacion === "BATERIA" ? <><strong>Batería:</strong> {mostrarPorcentajeBateria(dispositivo?.bateria_porcentaje)} <small>· lectura automática del nodo</small></> : <><strong>Sin batería:</strong> alimentación por corriente directa</>}
          </div>
        </div>

        <div className="node-location-card node-communication-card">
          <strong>Comunicación del nodo</strong>
          <span><strong>Intervalo entre reportes:</strong> {dispositivo?.intervalo_calculado_segundos ? `${dispositivo.intervalo_calculado_segundos} s según las últimas lecturas recibidas` : "pendiente; se estimará con las lecturas recibidas."}</span>
          <small>El tiempo entre lecturas lo decide el gateway. Se configura en su página local (192.168.4.1 → Configuración → Intervalos).</small>
        </div>

        {nodoActivoId && (
          <div className="node-components-card">
            <div className="node-components-heading">
              <div><h3>Dispositivos y actuadores</h3><small>Asigne aquí los sensores y actuadores instalados en este nodo. El ID en el firmware debe coincidir con el sensor físico; el nombre para mostrar va aparte. Todo se guarda con el botón de abajo.</small><details className="node-firmware-ids-help"><summary>IDs que reconoce el firmware</summary><ul>{IDS_FIRMWARE_CONOCIDOS.map((opcion) => <li key={opcion.id}><code>{opcion.id}</code> {opcion.texto}</li>)}</ul></details></div>
              <span>{componentes.length}</span>
            </div>
            <div className="hardware-note hardware-note--compact" role="note">
              <strong>Inventario de Monitorin:</strong> aquí se registra qué componentes están instalados. El estado de cada sensor y del nodo forma parte de la configuración que descarga el gateway; el nodo la aplica cuando despierta y consulta al gateway.
            </div>
            {componentSaveStatus && <div className="hardware-note hardware-note--compact" role="status" aria-live="polite">{componentSaveStatus}</div>}
            {configSync.length > 0 ? configSync.map((sync) => (
              <ConfigSyncStatus key={sync.gateway_id} sync={sync}
                nombresSensores={Object.fromEntries(componentes.filter((item) => item.categoria === "SENSOR").map((item) => [item.id, item.nombre_personalizado || item.tipo || item.nombre]))} />
            )) : configSyncCargado && <small className="text-muted">Este nodo no está vinculado a un gateway; sus cambios no se envían a ningún equipo.</small>}
            <div className="node-component-add">
              <select className="form-select" value={nuevoTipoComponente} onChange={(e) => setNuevoTipoComponente(e.target.value)} aria-label="Tipo de dispositivo o actuador" disabled={!tiposDisponibles.length || guardandoComponente}>
                <option value="" disabled>{tiposDisponibles.length ? "Seleccionar tipo" : "Sin tipos disponibles"}</option>
                {tiposDisponibles.map((item) => <option key={item.id} value={item.id}>{item.nombre} · {item.categoria === "ACTUADOR" ? "Actuador" : "Sensor"}</option>)}
              </select>
              <select className="form-select" value={nuevoEstadoComponente} onChange={(e) => setNuevoEstadoComponente(e.target.value)} aria-label="Estado del componente">
                {estadoOpciones.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
              <button type="button" className="btn btn-success" disabled={!nuevoTipoComponente || guardandoComponente} onClick={agregarComponente}>{guardandoComponente ? "Agregando…" : "Agregar"}</button>
            </div>
            {!tiposDisponibles.length && <small className="text-muted">Primero registre tipos de sensores o actuadores en Configuración.</small>}
            <div className="node-component-list">
              {componentes.map((item) => (
                <div className={`node-component-item node-component-item--${item.categoria === "ACTUADOR" ? "actuator" : "sensor"}`} key={`${item.categoria}-${item.id}`}>
                  <div className="node-component-info"><strong>{item.categoria === "ACTUADOR" ? "Actuador" : "Sensor"}</strong><small>{item.tipos_dato || item.tipo || item.nombre}</small><small className="admin-record-id">ID del dispositivo: {item.id}</small></div>
                  {item.categoria === "SENSOR" && <div className="node-component-display-name node-component-fields"><div className="node-component-field"><label htmlFor={`sensor-display-name-${item.id}`}>Nombre para mostrar</label><div><input id={`sensor-display-name-${item.id}`} className="form-control" maxLength={255} placeholder={`Por ejemplo, ${item.nombre || "Sensor"} 1 o Tomate norte`} value={nombresSensores[item.id] ?? item.nombre_personalizado ?? ""} onChange={(event) => setNombresSensores((actuales) => ({ ...actuales, [item.id]: event.target.value }))} /></div></div>{item.estado !== "RETIRADO" && <div className="node-component-field"><label htmlFor={`sensor-firmware-id-${item.id}`}>ID en el firmware</label><div>{campoIdFirmware(item)}</div>{avisoIdFirmware(item).clase !== "is-ok" && <small id={`sensor-firmware-hint-${item.id}`} className={`node-firmware-id-hint ${avisoIdFirmware(item).clase}`}>{avisoIdFirmware(item).texto}</small>}</div>}</div>}
                                    <select className="form-select node-component-type-select" value={item.tipo_id || ""} onChange={(e) => actualizarComponente(item, { tipo_id: Number(e.target.value) })} aria-label={`Tipo de ${item.tipo || item.nombre}`}>
                    {tiposComponente.filter((opcion) => opcion.categoria === item.categoria).map((opcion) => <option key={opcion.id} value={opcion.id}>{opcion.nombre}</option>)}
                  </select>
                  <select className="form-select node-component-status-select" value={item.estado} onChange={(e) => actualizarComponente(item, { estado: e.target.value })} aria-label={`Estado de ${item.tipo || item.nombre}`}>
                    {item.estado === "FALLANDO" && <option value="FALLANDO" disabled>Sin respuesta reciente (automático)</option>}
                    {item.estado === "RETIRADO" && <option value="RETIRADO">Retirado (historial conservado)</option>}
                    {estadoOpciones.map((opcion) => <option key={opcion.value} value={opcion.value}>{opcion.label}</option>)}
                  </select>
                  {item.categoria === "SENSOR" && (cambioPendiente(configSync, "estado_sensor", item.id)
                    ? <EstadoSolicitado cambio={cambioPendiente(configSync, "estado_sensor", item.id)} />
                    : cambioPendiente(configSync, "sensor_asignado", item.id) && <span className="config-sync-badge is-pending config-sync-sensor-tag" title="Sensor guardado que el nodo aún no confirma">Pendiente de confirmar</span>)}
                  {item.categoria === "SENSOR" && item.estado !== "RETIRADO" ? <button type="button" className="btn btn-outline-danger btn-sm node-component-remove" onClick={() => eliminarComponente(item)} aria-label={`Retirar ${item.tipo || item.nombre}`}><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5" /></svg><span>Retirar</span></button> : item.categoria !== "SENSOR" ? <button type="button" className="btn btn-outline-danger btn-sm node-component-remove" onClick={() => eliminarComponente(item)} aria-label={`Quitar ${item.tipo || item.nombre}`}><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5" /></svg><span>Quitar</span></button> : null}
                </div>
              ))}
              {!componentes.length && <small className="text-muted">Aún no hay componentes asignados.</small>}
            </div>
          </div>
        )}

        <hr />
        <div className="form-group mb-3">
          <label className="form-label fw-bold">Imagen del nodo (opcional)</label>
          <input
            ref={imagenInputRef}
            type="file"
            className="form-control"
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => {
              const archivo = event.target.files?.[0] || null;
              const extensionesPermitidas = ["jpg", "jpeg", "png", "webp"];
              const extension = archivo?.name.split(".").pop()?.toLowerCase();
              const tiposMimePermitidos = ["image/jpeg", "image/png", "image/webp"];

              if (archivo && !(tiposMimePermitidos.includes(archivo.type) || (!archivo.type && extensionesPermitidas.includes(extension)))) {
                setImagenSeleccionada(null);
                setError("El formato no es válido. Seleccione una imagen JPG, PNG o WebP.");
                event.target.value = "";
                return;
              }
              if (archivo && archivo.size > 8 * 1024 * 1024) {
                setImagenSeleccionada(null);
                setError("El archivo supera el límite de 8 MB. Seleccione una imagen más pequeña.");
                event.target.value = "";
                return;
              }
              setImagenSeleccionada(archivo);
              setQuitarImagen(false);
              if (error?.startsWith("El formato no es válido") || error?.startsWith("El archivo supera el límite")) setError(null);
            }}
          />
          <small className="text-muted">JPG, PNG o WebP; máximo 8 MB.</small>
          <div className="d-flex align-items-center gap-3 mt-3">
            {imagenPrevia || (!quitarImagen && imagePathNodo) ? (
              <img
                src={imagenPrevia || getAssetUrl(imagePathNodo)}
                alt="Vista previa de la foto del nodo"
                className="node-image-preview"
              />
            ) : (
              <div className="node-image-empty" role="status">
                {quitarImagen ? "La foto se eliminará al guardar" : "Sin foto propia"}
              </div>
            )}
            {(imagenSeleccionada || imagePathNodo) && !quitarImagen && (
              <button
                type="button"
                className="btn btn-outline-danger btn-sm"
                onClick={() => {
                  setImagenSeleccionada(null);
                  if (imagenInputRef.current) imagenInputRef.current.value = "";
                  setQuitarImagen(true);
                }}
              >
                Eliminar foto
              </button>
            )}
          </div>
        </div>
      </Modal.Body>

      <Modal.Footer>
        <button
          className="btn btn-secondary"
          onClick={() => {
            limpiarForm();
            onHide();
          }}
          disabled={guardando || cargandoDimensiones || !dimensionesSitio}
        >
          Cancelar
        </button>
        <button
          className="btn btn-success"
          onClick={handleGuardar}
          disabled={guardando || identityLoading || (esEdicion && identityLoadFailed)}
        >
          {guardando ? "Guardando..." : nodoPersistidoId && !dispositivo ? "Guardar cambios" : "Guardar"}
        </button>
      </Modal.Footer>
    </Modal>
  );
}

export default DispositivosForm;
