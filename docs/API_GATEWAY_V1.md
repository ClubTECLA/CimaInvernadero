# Contrato API Gateway v1

Estado: contrato provisional objetivo para revisión conjunta. El backend, la pantalla Gateway y el firmware solo implementan partes compatibles; el contrato completo descrito aquí todavía no está implementado de extremo a extremo ni verificado en un despliegue físico.

**Brecha conocida entre contrato y código local (revisión 07-12-2026):** este contrato requiere `canal` en la asignación y el manifiesto. En cambio, `frontend/src/components/Configuracion/GatewayAdmin.js` envía solo `sensor_id` y `sensor_firmware_id`; `backend/src/routes/gatewayCommands.js` no lee ni persiste `canal`, y el handler de manifiesto no lo devuelve. Además, el puente del firmware usa una tabla fija de ranura→`sensor_firmware_id` y serializa lecturas sin `canal`. Por ello, ni la pantalla ni el firmware actuales cumplen el contrato completo aunque el formulario muestre “Mapeo guardado”. No declares completo el mapeo ni la ingesta hasta alinear UI, handler, esquema, manifiesto y payload del gateway, y verificar la respuesta por lectura en API/BD.

## Identidades y revisiones

- `gateway_id`: entero SQL. El gateway se autentica con su secreto individual, nunca con `nodo_id`.
- `nodo_id`: entero SQL de `dispositivo`. No viaja por radio ni se programa en firmware.
- `firmware_node_id`: entero `uint32` positivo (`1..4294967295`), estable y provisionado; columna SQL `INT UNSIGNED`. Es distinto de SQL ID, MAC y del `TECLA_ID_NODO` que hoy selecciona perfiles. No es secreto. No se deriva de MAC ni se reasigna por cambios de inventario.
- `mac_address`: dirección de transporte ESP-NOW asociada a una asignación vigente; puede cambiar sin cambiar `firmware_node_id`.
- `sensor_id`: entero SQL de la instancia física de sensor. El nodo no lo conoce.
- `sensor_firmware_id`: cadena ASCII estable de slot/capacidad (1–100 caracteres `[A-Za-z0-9._:-]`). `canal`: cadena ASCII de canal/entrada física con la misma longitud y charset. Gateway traduce la pareja, junto con la revisión del manifiesto, a `sensor_id`.
- `boot_id`: UUID aleatorio por arranque, nuevo tras reinicio. `seq`: entero `uint32` monotónico por nodo, boot y flujo de mensaje (`HEARTBEAT`, `TELEMETRY`, `COMMAND_ACK`); cada flujo tiene contador propio. Al aproximarse al wrap `0xffffffff`, el emisor debe abrir un boot nuevo; nunca envolver seq dentro del mismo boot. El replay guard central es por identidad completa: gateway, firmware node, boot, flujo/seq y clave específica. Hoy el backend rechaza heartbeat repetido/atrasado y deduplica cada item de telemetría, pero no mantiene high-water telemetry para permitir batches offline legítimos fuera de orden. Un reintento conserva boot, seq y mapping. El cliente no debe reintentar heartbeats viejos: en cada rendezvous crea un heartbeat fresco.
- `command_config_revision` (alias legado `config_revision`): entero JSON `uint32` por nodo (`0..4294967295`), contador deseado monotónico y sin wrap, reservado a cambios `COMMAND_CONFIG`. Instalaciones migradas parten en `1`; los valores históricos se conservan sin reinterpretarlos. `0` en applied significa que aún no se confirma configuración aplicada. Asignar/revocar gateway o nodo, mapear sensores y cambiar estado administrativo no incrementa este contador: esas mutaciones cambian las revisiones de asignación/manifiesto. Cada comando lleva `command_config_revision_expected` (última aplicada) y `command_config_revision_target` (nueva revisión); `config_revision_expected/target` son aliases legacy aceptados/devueltos. APPLIED solo se acepta con el target correspondiente. La creación devuelve `409` al agotar el contador.
- `assignment_revision`: SHA-256 del snapshot activo por gateway: `UTF-8(JSON.stringify(snapshot))`, JSON compacto; claves en orden `nodo_id, firmware_node_id, mac_address, sensores`; nodos por firmware ID; sensores por canal y sensor SQL ID; cada sensor contiene claves `sensor_id, sensor_firmware_id, canal`. `manifest_revision`/ETag aplica el mismo algoritmo al snapshot estático del manifiesto con nodos y sensores en ese orden; excluye `generated_at`, heartbeat, ventanas esperadas y la revisión de comandos. El snapshot incluye estado administrativo, intervalos, y sensores con mediciones, unidades, límites y calibración. Cambios de asignación cambian assignment hash; cambios administrativos/medición cambian manifest hash. Ninguna MANIFEST_ACK incrementa o confirma un comando. El scope de ambos SHA-256 opacos es un gateway.

## Ubicaciones y alcance de las relaciones

El siguiente modelo refleja el esquema y el código local revisado en la rama `test`; los cambios locales aún sin publicar no deben confundirse con lo que contiene el despliegue Vercel del commit `b9c3d30`.

- La ubicación agronómica de un nodo se obtiene por `dispositivo.zona_id → zona.ubicacion_id`. La ubicación principal `Invernadero` (id `1`) es un registro inicial creado si falta; no significa que todos los catálogos pertenezcan exclusivamente a ella. Una zona pertenece a una ubicación. En el esquema actual puede haber nodos sin zona, que quedan sin ubicación agronómica asignada.
- `tipo_dispositivo` y `tipo_dato` son catálogos globales: no tienen `ubicacion_id`. El tipo de componente se selecciona en la instancia física de sensor/actuador asociada a un nodo; la relación global `tipo_dispositivo_tipo_dato` define qué mediciones admite cada tipo. La configuración de límites/calibración puede ser específica del sensor y tipo de dato (`sensor_measurement_config`).
- Las lecturas se asocian al nodo y al tipo de dato (`lecturas.dispositivo_id`, `tipo_dato_id`) y, en el modelo nuevo, opcionalmente al sensor (`sensor_id`, nullable por compatibilidad histórica). No guardan `ubicacion_id` ni una copia de la zona al capturar. Por eso, al mover un nodo a una zona de otra ubicación, el nodo, sus componentes y las lecturas consultadas por la relación actual quedan bajo la nueva ubicación; el historial no conserva automáticamente la ubicación física anterior. Si se necesita trazabilidad de ubicación histórica, hace falta diseñar un historial de movimientos o snapshot antes de depender de ella.
- La ubicación del gateway (`gateway.ubicacion_id`) es opcional e independiente: describe dónde está montado físicamente el gateway. `gateway_node_assignment` es el vínculo explícito e independiente gateway↔nodo; un gateway puede cubrir nodos en distintas zonas/ubicaciones. Cambiar la ubicación de un nodo no cambia la ubicación física del gateway ni la asignación radio. Cambiar la ubicación del gateway tampoco mueve los nodos. Para cambiar qué gateway atiende un nodo, se revoca la asignación activa y se crea otra; el historial de asignación se conserva.
- En la pantalla Gateway, la ayuda “La ubicación y la zona se configuran en cada nodo” se refiere a la ubicación agronómica del nodo y su zona; la ficha del gateway mantiene aparte su propia ubicación física. Los tipos de dispositivo y de dato permanecen globales aunque el usuario cambie de ubicación.

## Estados

- Estado administrativo del nodo: `OPERATIVO`, `INACTIVO`, `EN MANTENIMIENTO`. Se guarda en `dispositivo.estado` y no lo reemplaza la conectividad.
- La API proyecta `FALLANDO` en `estado` solo si el estado administrativo es operativo y la presencia esperada está atrasada. También devuelve `estado_administrativo`, `estado_comunicacion` (`SIN_COMUNICACION`, `RECIBIENDO`, `ATRASADO`) y `estado_comunicacion_fuente`.
- La presencia del nodo se marca sin respuesta al completar dos intervalos de lectura (`2 × intervalo_lectura_segundos`); si falta un intervalo válido se usan 600 s. El primer reporte usa el tiempo desde el registro. `management_poll_interval_seconds` solo programa las consultas de gestión y no determina la presencia.
- Estado administrativo de sensor en este esquema: `OPERATIVO`, `INACTIVO`, `EN MANTENIMIENTO`, `RETIRADO`; `ACTIVO` solo se acepta como alias legado. Filas antiguas `FALLANDO` quedan preservadas como valor legacy sin interpretación de salud. El manifiesto devuelve `estado_administrativo` y mantiene `estado` como alias compatible. La salud (`FUNCIONANDO`, `SIN_LECTURA`, `LECTURA_INVALIDA`, `DESCONECTADO`, `ERROR`) es un dato diferente; el API/heartbeat actual todavía no recibe ni persiste ese enum, así que no lo inventa ni lo deriva de mantenimiento. Queda pendiente de contrato de estado por sensor desde gateway/firmware.

## Autenticación

Las rutas de gateway usan `X-Gateway-Id: <gateway_id>` y `X-Gateway-Key: <secreto>`. La API almacena SHA-256 del secreto y compara de forma constante. El aprovisionamiento y administración usan `Authorization: Bearer <token de usuario>`.

## Rutas

### Registrar gateway

`POST /api/gateway/v1/gateways` (Bearer usuario)

```json
{"nombre":"Gateway norte","mac_address":"24:6F:28:AA:BB:CC","ubicacion_id":3,"referencia_fisica":"Cuarto de control, pared norte"}
```

`mac_address`, `ubicacion_id` y `referencia_fisica` son opcionales; la MAC se valida como unicast y solo puede pertenecer a un gateway. Si se omite al registrar, puede añadirse después desde la ficha del gateway. El heartbeat autenticado también puede registrar la MAC la primera vez si el firmware la incluye; rechaza una MAC distinta de la ya guardada. Antes de crear el registro, la API exige `GATEWAY_API_BASE_URL` válida (`http` o `https`, sin credenciales, query ni fragmento). `201`: `{ "schema_version": 1, "gateway_id": 12, "mac_address":"24:6F:28:AA:BB:CC", "api_key": "<secreto de una sola lectura>", "api_base_url":"https://<host-configurado>/api" }`. `503` si falta o no es válida la URL; el registro no se crea y no se genera una clave. No hay URL de localhost/IP por defecto. `400` nombre o MAC inválidos; `404` ubicación inexistente; `409` MAC ya registrada; `500` error de persistencia. La pantalla web no configura el gateway físico: en el firmware actual, `gateway_id` y la clave se leen de `TECLA_GATEWAY_SQL_ID` y `TECLA_GATEWAY_API_KEY` en `gateway_config.local.h`/configuración compilada; la página local del ESP32 permite modificar Wi-Fi y `api_base_url`, pero no ese ID ni la clave. La clave solo se devuelve en esta respuesta y no puede recuperarse después. Un vínculo web no demuestra que el equipo haya recibido o aplicado la configuración.

Administración/listas: `GET /api/gateway/v1/gateways` (Bearer) devuelve inventario sin credenciales e incluye `mac_address`, `ubicacion_id`, `ubicacion_nombre` y `referencia_fisica`; `PATCH /api/gateway/v1/gateways/{gateway_id}` actualiza el nombre, la MAC y la ubicación física. Se puede enviar `mac_address: null` para quitar la MAC registrada. Esa ubicación pertenece al montaje del gateway, no a la zona agronómica de sus nodos. No restringe ni decide las asignaciones radio: un gateway puede cubrir nodos de varias zonas y el vínculo nodo↔gateway sigue siendo explícito. `GET /api/gateway/v1/gateways/{gateway_id}/nodes` devuelve asignaciones vigentes e históricas, hashes `manifest_revision_applied`/`assignment_revision_applied` reportados y `manifest_sync_status` (`UNKNOWN`, `CURRENT`, `OUT_OF_DATE`, `REVOKED`). En la respuesta, `manifest_revision_desired` y `assignment_revision_desired` son hashes actuales del gateway y se comparan con la presencia por nodo. El modelo de autenticación actual usa un bearer global y no incorpora claims de propietario/tenant, por lo que estas rutas aún no aíslan administradores por propietario.

`DELETE /api/gateway/v1/gateways/{gateway_id}` (Bearer usuario) elimina completamente un gateway solo si no tiene asignaciones, observaciones, actividad ni historial vinculado. Responde `200` con `deleted:true`; `404` si no existe, `409` si tiene registros asociados (se conservan), `400` para un ID inválido y `500` ante un fallo interno. La eliminación de nodos (`DELETE /api/dispositivos/{id}`) también se permite solo si no existen lecturas ni otros registros asociados; en caso contrario devuelve `409` y preserva el historial.

Descubrimiento no vinculante: `POST /api/gateway/v1/discovery/candidates` (auth gateway) recibe `{ "nodes":[{"firmware_node_id":70002,"mac_address":"24:6F:28:AA:BB:DD","boot_id":null,"wire_version":"v3","firmware_version":"0.4","capabilities":[]}] }`; responde `202` y persiste última observación. `GET /api/gateway/v1/gateways/{gateway_id}/candidates` (Bearer) lista candidatos observados aún no asignados. Los candidatos no son autenticación de nodo ni asignación; MAC no dispara vinculación. Un administrador debe elegir/crear el dispositivo SQL y llamar explícitamente al PUT de asignación. `400` formato/capacidad inválida; `401` auth inválida; `500` persistencia.

### Asignar nodo al gateway

`PUT /api/gateway/v1/gateways/{gateway_id}/nodes` (Bearer usuario). El `firmware_node_id` y la `mac_address` se guardan primero en la ficha administrativa del nodo (`dispositivo`) y se consultan desde ahí al vincular. Si el gateway detectó un candidato, la interfaz compara ambos valores con los de la ficha y exige coincidencia y confirmación explícita del nodo SQL. La API rechaza identidades que no coincidan con la ficha; no actualiza automáticamente el nodo a partir de una observación de radio. Ambos campos son opcionales durante el alta del nodo, pero obligatorios para vincularlo. MAC no es autenticación.

La ruta autenticada `GET /api/dispositivos/nodos/{nodo_id}/configuracion` devuelve `firmware_node_id` y `mac_address` para edición/vinculación. El listado público de nodos no expone estos identificadores administrativos. `POST /api/dispositivos/nodos` y `PATCH /api/dispositivos/nodos/{nodo_id}` aceptan ambos campos; los IDs de placa y las MAC no se pueden repetir entre nodos.

```json
{"nodo_id":42,"firmware_node_id":70001,"mac_address":"24:6F:28:AA:BB:CC","management_poll_interval_seconds":600}
```

`201`: incluye `asignacion_id` y las identidades SQL/físicas separadas. Repetir la misma asignación (gateway, nodo SQL, firmware ID y MAC) devuelve `200` con `unchanged_identity:true`; puede actualizar la cadencia de gestión sin crear otra fila histórica. Cambiar gateway, firmware ID o MAC requiere revocar primero la asignación activa: la fila anterior conserva `vigente_hasta`. La API no mueve un nodo automáticamente entre gateways. `firmware_node_id` es globalmente único entre asignaciones activas; MAC y dispositivo SQL también tienen unicidad activa. `400` esquema/rango inválido; `404` gateway o nodo SQL inexistente; `409` nodo ya vinculado, cambio de identidad sin revocación previa o identidad ya vinculada a otro dispositivo. En instalaciones antiguas con firmware ID duplicados activos, la migración falla con diagnóstico antes de crear la unicidad; no reasigna ni borra datos automáticamente. El gateway tiene un cliente v3 experimental que descarga y aplica el vínculo ID/MAC del manifiesto; sigue desactivado por defecto y no implementa la telemetría central v3 ni la cola de comandos de extremo a extremo.

Reemplazar placa o mover de gateway (17-dic-2026): el mismo `PUT` acepta dos opciones explícitas. Con `reemplazar_placa: true`, si el `firmware_node_id` o la `mac_address` difieren de la ficha, en una sola transacción se cierra el vínculo vigente (queda en el historial), se actualiza la ficha y se crea el vínculo nuevo; los mapeos de sensores (`nodo_sensor`) se conservan porque pertenecen al nodo. Con `mover_gateway: true` se cierra el vínculo vigente en otro gateway antes de vincular en este. Sin esas opciones se mantiene el comportamiento anterior. Los `409` incluyen `codigo`: `IDENTIDAD_DISTINTA` (con `ficha`), `VINCULADO_A_OTRO_GATEWAY` (con `gateway_id` y `gateway_nombre`), `IDENTIDAD_ACTIVA_DISTINTA`, `ID_PLACA_EN_USO` o `MAC_EN_USO` (otra ficha, con `nodo_id` y `nodo_nombre`), `PLACA_VINCULADA_A_OTRO_NODO`, `GATEWAY_LLENO` y `DUPLICADO`. La respuesta `201` agrega `placa_reemplazada`, `ficha_anterior`, `movido_desde_gateway_id` y `vinculo_anterior_id`.

Identidad por MAC (17-dic-2026): la placa se identifica por su MAC de radio. En el `PUT`, `firmware_node_id` es opcional; si se omite, se usa el ID de la ficha (o se reserva uno nuevo). El C5 busca la MAC en el manifiesto, corrige el ID de las tramas y el nodo adopta ese ID (firmware con `CONFIG_TECLA_NODE_ID_FROM_GATEWAY`).

Placas detectadas: `GET /api/gateway/v1/gateways/{gateway_id}/candidates` lista una entrada por MAC que no esté vinculada. Cada candidato trae `estado_identidad` (`NUEVA` o `COINCIDE_CON_FICHA`) y `nodo_misma_mac` con el nodo cuya ficha tiene esa MAC. El `firmware_node_id` del candidato es solo el que reporta la placa (puede ser provisional).

Revocar una asignación: `DELETE /api/gateway/v1/gateways/{gateway_id}/nodes/{nodo_id}` (Bearer usuario). `200` devuelve `revoked:true`, `assignment_id` e `historical_assignment_preserved:true`; solo marca la fila vigente inactiva y establece `vigente_hasta`, no borra el historial. `404` no hay asignación vigente; `400` IDs inválidos; `500` fallo de transacción. Pending une la asignación activa exacta, así que no devuelve órdenes antiguas tras revocación; `/status` reporta `assignment_active:false`; lease/dispatch responden `409 assignment_revoked`. Comandos existentes conservan su gateway/nodo objetivo y quedan rastreables hasta ACK/expiry, sin posibilidad de nuevo despacho desde la asignación revocada.

### Asignar sensor instalado

`PUT /api/gateway/v1/gateways/{gateway_id}/nodes/{nodo_id}/sensors` (Bearer usuario)

```json
{"sensor_id":81,"sensor_firmware_id":"dht22-1","canal":"gpio4"}
```

`201`: asignación de `nodo_sensor` creada. Repetir el mismo sensor/slot/canal devuelve `200` sin duplicar historial. Cambiar el slot/canal del mismo sensor cierra la fila anterior con `retirado_en` y crea una nueva. El mismo sensor físico no puede estar activo en dos nodos; la pareja slot/canal no puede identificar dos sensores en el mismo nodo; una de esas colisiones devuelve `409`. Un sensor `RETIRADO` no se puede asignar (`409`). `400` formato inválido; `404` relación gateway/nodo o sensor inexistente. `sensor_id` identifica la instancia SQL; slot y canal se envían por radio.

Por nodo (usado por la ficha del nodo): `PUT /api/gateway/v1/nodes/{nodo_id}/sensors` y `GET /api/gateway/v1/nodes/{nodo_id}/sensors` hacen lo mismo sin exigir un vínculo activo con un gateway; el `PUT` responde `409` si el sensor no está instalado en ese nodo. La interfaz de Gateways ya no edita sensores.

Consultar mapeos vigentes: `GET /api/gateway/v1/gateways/{gateway_id}/nodes/{nodo_id}/sensors` (Bearer usuario) devuelve `sensores[]` con `asignacion_sensor_id`, `sensor_id`, `nombre`, `tipo_sensor`, `sensor_firmware_id`, `canal`, `estado_administrativo`, `instalado_en` y `notas`. Solo incluye filas `nodo_sensor.activo=1`; `404` si el nodo no está actualmente asignado a ese gateway, `400` IDs inválidos y `500` fallo de consulta. Una respuesta vacía `200` significa que el nodo existe en la asignación activa pero no tiene sensores instalados vigentes.

### Leer manifiesto

`GET /api/gateway/v1/manifest` (auth gateway)

El firmware actual admite hasta 10 vinculaciones de nodos por gateway. La API rechaza con `409` una asignación activa número 11; si una base heredada ya excede el límite, el manifiesto también responde `409` en lugar de enviar una lista que el gateway no puede aplicar. Las MAC deben ser unicast y no nulas.

`200`:

```json
{
  "schema_version":1,"gateway_id":12,"generated_at":"2026-11-25T12:00:00.000Z",
  "assignment_revision":"<sha256>","manifest_revision":"<sha256>",
  "nodes":[{
    "nodo_id":42,"firmware_node_id":70001,"mac_address":"24:6F:28:AA:BB:CC",
    "estado_administrativo":"OPERATIVO","intervalo_lectura_segundos":600,"sample_interval_s":600,
"management_poll_interval_seconds":600,"command_config_revision":1,"config_revision":1,
    "ultimo_heartbeat_at":null,"next_expected_management_window":null,
    "management_deadline_at":null,"management_poll_margin_seconds":180,
    "manifest_revision_applied":null,"assignment_revision_applied":null,"manifest_sync_status":"UNKNOWN",
    "sensores":[{"sensor_id":81,"sensor_firmware_id":"dht22-1","canal":"gpio4","estado_administrativo":"OPERATIVO","estado":"OPERATIVO","tipo_dato_ids":[1,2],"mediciones":[{"tipo_dato_id":1,"tipo_dato":"Temperatura","unidad":"°C","installation_limits":{"minimum":10,"maximum":35,"semantics":"configured installation acceptance range; nullable and not manufacturer spec"},"manufacturer_limits":{"minimum":null,"maximum":null,"reference":null,"semantics":"unconfigured; do not infer hardware limits"},"calibration_status":"UNCALIBRATED","calibration_reference":null,"calibrated_at":null}]}]
  }]
}
```

Incluye nodos y sensores asignados aunque estén inactivos o en mantenimiento para sincronizar su configuración. `sensor_id` es solo para el gateway. Cada elemento de `mediciones` contiene tipos permitidos, unidad canónica de catálogo, límites de instalación opcionales, límites de fabricante solo con referencia documental, y estado/referencia de calibración. No se aplica corrección de calibración a la muestra: son metadatos, no una transformación de datos. Un sensor activo sin `sensor_firmware_id`/canal válido, o mapeos activos ambiguos, producen `409`: el gateway debe conservar su último manifiesto válido y solicitar corrección/resincronización, no aplicar parcialmente el nuevo. `ETag` repite `manifest_revision`; `assignment_revision` cambia si cambia el mapeo de identidades y ambas revisiones deben coincidir al ingresar muestras nuevas. Los strings API de slot/canal no se deben repetir en wire v3 dentro de cada frame: el protocolo radio debe usar códigos compactos numéricos ligados a esa revisión o fijar explícitamente un límite/fragmentación con presupuesto máximo de 250 bytes por trama ESP-NOW. No asumir que un lote de ocho lecturas cabe en una trama. `401` credencial incorrecta; `500` lectura fallida. El gateway debe persistir de forma atómica el último manifiesto válido; esto no está implementado en el firmware activo.

`manifest_revision_applied` y `assignment_revision_applied` reflejan los últimos hashes que ese nodo confirmó por MANIFEST_ACK y luego reportó en heartbeat. `manifest_sync_status` se calcula al generar la respuesta: `UNKNOWN` si faltan hashes; `CURRENT` si ambos igualan las revisiones deseadas del gateway; `OUT_OF_DATE` si hay hashes reportados pero al menos uno difiere. Estos campos de presencia no forman parte del snapshot hasheado ni cambian el ETag. Son visibilidad central por nodo, no un ACK de comando.

### Configurar validación por sensor y tipo de dato

`GET /api/gateway/v1/sensors/{sensor_id}/measurements/{tipo_dato_id}/validation` y `PUT` sobre la misma ruta (Bearer usuario). Solo se aceptan pares sensor/tipo compatibles. PUT reemplaza completamente los límites y metadatos:

```json
{"unidad":"°C","installation_min":10,"installation_max":35,
 "manufacturer_min":null,"manufacturer_max":null,"manufacturer_reference":null,
 "calibration_status":"UNCALIBRATED","calibration_reference":null}
```

`unidad` debe coincidir exactamente con `tipo_dato.unidad`. Mínimo/máximo pueden ser nulos o unilaterales; si ambos existen, mínimo ≤ máximo. Los límites manufacturer requieren referencia verificable y quedan nulos hasta documentar modelo/fuente; los de instalación son umbrales de aceptación configurados, no especificaciones físicas. `CALIBRATED` requiere referencia; `NOT_RECORDED` y `UNCALIBRATED` no. `200` devuelve/guarda config; `400` unidad/formato/rango/calibración inválidos; `404` sensor/tipo compatible ausente; `409` unidad distinta a catálogo; `500` persistencia. Sin fila de configuración, la respuesta/manifiesto expone rangos null y `calibration_status:NOT_RECORDED`. La migración no inventa límites ni backfillea calibración.

### Heartbeat/presencia

`POST /api/gateway/v1/heartbeat` (auth gateway)

```json
{"nodes":[{
  "firmware_node_id":70001,"boot_id":"4d8b49e4-3fc4-423c-912a-58ac68219eaf","seq":18,
  "firmware_version":"0.3.0","command_config_revision_applied":1,
  "effective_mode":"OPERATIVO","last_applied_command_id":null,
  "manifest_revision_applied":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "assignment_revision_applied":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
}]}
```

`effective_mode` acepta exactamente `OPERATIVO`, `INACTIVO` o `EN MANTENIMIENTO`: el nodo reporta el modo que cree tener aplicado; eso no actualiza el estado administrativo central ni prueba comunicación más allá de ese heartbeat. `command_config_revision_applied` es el nombre canónico del contador runtime aplicado; `config_revision_applied` se conserva como alias legacy. Si llegan ambos con valores distintos, se rechaza con `400`. Las dos revisiones hash aplicadas son opcionales y deben omitirse juntas (legacy: no cambiar el último valor conocido), enviarse como dos SHA-256 hex de 64 caracteres (normalizados a minúsculas al guardar), o enviarse ambas como `null` para declarar que el nodo no conserva snapshot aplicado. Un par parcial o un hash inválido da `400`. Un heartbeat de seq repetido/atrasado da `409` y no modifica presencia ni hashes; repetir la misma solicitud no refresca `last_seen`. El gateway solo reporta hashes después de MANIFEST_ACK de aplicación/persistencia del nodo. `command_config_revision_applied` solo cambia por el ciclo COMMAND_CONFIG; MANIFEST_ACK nunca completa ni cambia el estado de un comando HTTP.

`200`: `{ "schema_version":1, "accepted":true, "received_at":"..." }`. Solo heartbeat actualiza `ultimo_heartbeat_at`; también persiste la última presencia por gateway/nodo, boot, secuencia, firmware, modo efectivo y, cuando se informan, ambos hashes aplicados. GET manifest expone los hashes guardados y `manifest_sync_status` por nodo para comparar presencia con el snapshot deseado actual. Las migraciones dejan los campos nuevos `NULL`; no backfillean hashes inferidos ni convierten columnas históricas. No inserta lecturas ni cambia el estado administrativo. `400` payload inválido; `401` gateway inválido; `403` ID de firmware no asignado; `409` secuencia repetida/atrasada; `500` fallo de persistencia. `SIN_COMUNICACION` distingue falta de contacto de `INACTIVO`.

Hasta el primer heartbeat nuevo, se acepta `ultima_comunicacion` heredada como compatibilidad temporal y se identifica con fuente `LEGACY_TELEMETRY_COMPAT`. Ese campo histórico mezclaba presencia y lecturas, por lo que no es evidencia precisa; expira según el plazo configurado.

### Enviar telemetría central

`POST /api/lecturas` (auth gateway)

```json
{
  "dispositivo_id":42,"firmware_node_id":70001,
  "boot_id":"4d8b49e4-3fc4-423c-912a-58ac68219eaf","seq":19,
  "sample_uptime_ms":834500,"time_quality":"UNSYNCED",
  "sample_interval_s":600,
  "lecturas":[{
    "sensor_id":81,"sensor_firmware_id":"dht22-1","canal":"gpio4",
    "tipo_dato_id":1,"dato":23.5,"unidad":"°C"
  }]
}
```

En `POST /api/lecturas`, `sample_interval_s` es el nombre canónico opcional para la cadencia reportada; se conserva `intervalo_lectura_segundos` como alias anterior. Si se envía, debe ser un entero JSON de 30 a 65 535 segundos. El piso de 30 s aplica a cada nodo por separado; no es un límite compartido entre nodos. Ambos nombres pueden coexistir solo si los valores coinciden. Los valores fuera del rango reciben `400`. El manifiesto incluye `sample_interval_s` canónico y `intervalo_lectura_segundos` como campo anterior; si una fila existente tiene una cadencia fuera del rango, `GET /api/gateway/v1/manifest` responde `409` hasta que se corrija explícitamente. `management_poll_interval_seconds` conserva su rango independiente de 60..86400 segundos. La API valida el intervalo declarado; no mide por sí sola la separación real entre paquetes ni impone un presupuesto agregado de frecuencia por gateway.

Para `SYNCED`, `captured_at` UTC es obligatorio y se conserva; para `UNSYNCED`, `captured_at` queda `NULL`. `sample_uptime_ms` es tiempo monotónico relativo a boot; `created_at` es recepción en backend (`gateway_received_at` se devuelve en la respuesta). Cada lote debe incluir `manifest_revision` y `assignment_revision`, ambas SHA-256 hex de 64 caracteres, ligadas al mapping usado cuando se capturó/encoló la muestra.

El nodo debe estar administrativamente `OPERATIVO`; el gateway/nodo deben estar asignados; `assignment_revision` y `manifest_revision` deben corresponder al snapshot actual; `sensor_id`, `sensor_firmware_id` y `canal` deben coincidir con el manifiesto usado; el sensor debe ser `OPERATIVO` (o `ACTIVO` legado) y soportar ese `tipo_dato_id`. Si cambia cualquiera de las revisiones, cada muestra nueva se rechaza con causa de snapshot obsoleto, queda auditada en cuarentena y pide resincronización: nunca se remapea una muestra antigua con el manifiesto nuevo. Una muestra previamente confirmada que se reintenta con la misma clave idempotente responde `duplicate` antes de validar revisiones, mientras gateway/nodo sigan autorizados; no agrega otra fila. La cola offline del gateway debe persistir `sensor_id`, ambas revisiones y la clave original por muestra. Sensor en mantenimiento nunca se envía aquí: se retiene en la vista/cache local del gateway, sin retry central. El web central no puede mostrar esas lecturas locales porque no las recibe. `INACTIVO`, `RETIRADO` tampoco se insertan como valor productivo.

`unidad` por muestra es opcional por compatibilidad; si se omite, backend interpreta el dato en la unidad canónica de catálogo y marca `unit_assumed:true`. Si se incluye, debe coincidir; si falta unidad de catálogo se rechaza con cuarentena. Límites de fabricante (si están respaldados por referencia) e instalación se validan separadamente. Un valor fuera de límite no entra a `lecturas`: se conserva en `gateway_telemetry_rejection` con valor/unidad recibidos, límites y calibración que causaron el rechazo. Lecturas aceptadas no se corrigen ni reemplazan; calibración es metadato.

`201` si insertó alguna muestra o `200` si todas eran duplicadas/rechazadas:

```json
{"schema_version":1,"accepted":true,"duplicate_count":0,"time_quality":"UNSYNCED",
 "gateway_received_at":"2026-11-25T12:00:00.000Z",
 "items":[{"sensor_id":81,"tipo_dato_id":1,"status":"accepted","unidad":"°C","unit_assumed":true,"calibration_status":"NOT_RECORDED"}]}
```

Cada item puede ser `accepted`, `duplicate` o `rejected`. Cada item aceptado se inserta como fila cruda individual en `lecturas`; promediar no reemplaza ni agrega filas. Dedupe: `(gateway_id, firmware_node_id, boot_id, seq, sensor_id, tipo_dato_id)`; reintentar la misma muestra devuelve `duplicate` y no inserta otra fila; el dedupe conserva también las revisiones declaradas. Rechazos de mapping/estado persisten metadatos y ambas revisiones en `gateway_telemetry_rejection` (no el valor); `action` puede indicar `keep_local_no_retry` o `quarantine_resync_manifest_no_retry`. `400` envelope/dato inválido; `401` auth; `403` asignación incorrecta; `404` nodo/tipo no encontrado; `409` nodo no operativo; `500` fallo transaccional. Lecturas históricas con `sensor_id NULL` permanecen sin backfill y revisiones históricas nuevas de tablas quedan `NULL` porque no se pueden reconstruir determinísticamente.

Un HTTP 2xx confirma commit central solamente. ACK local de gateway debe distinguir `LOCAL_VOLATILE_BUFFERED` de `CENTRAL_COMMITTED`; la caché, retención, overflow y comportamiento al reiniciar son responsabilidad embebida y están pendientes de definir/probar. La capacidad conocida del firmware actual es una cola volátil de ocho tramas, no una página local ni una garantía durable.

### Configuración del intervalo y comandos

El intervalo de lectura se administra manualmente desde la interfaz de la red. Monitorin solo almacena y muestra el intervalo válido que reporta la telemetría, y lo usa para determinar la presencia del nodo.

`POST /api/gateway/v1/commands` responde `410 Gone` al tipo `CONFIGURAR_NODO` con un mensaje que indica dónde configurar el intervalo. Otros tipos de comando responden `400`; el API no crea órdenes de configuración. Las órdenes `CONFIGURAR_NODO` pendientes de versiones anteriores se marcan `CANCELADO` durante la migración y antes de consultar la cola, por lo que no se devuelven al gateway.

Las rutas de consulta y ACK se conservan para consultar registros históricos y procesar identificadores antiguos, pero no habilitan la creación ni la entrega de nuevos cambios de intervalo. La telemetría, heartbeat, manifiesto, asignaciones y mapeos siguen funcionando.
