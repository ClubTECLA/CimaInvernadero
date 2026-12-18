# Integración con el gateway

Cómo se comunica la API con el gateway ESP32-C5. El contrato completo, con cuerpos y códigos de respuesta, está en [API_GATEWAY_V1.md](../API_GATEWAY_V1.md). El lado del firmware está en `TECLA_Inveradero_SE__v2/docs/mantenimiento/integracion-plataforma.md`.

> **En cambio (17-dic-2026):** la identificación de placas pasó a hacerse por MAC (commits locales en `test`, sin probar en placas). La web vincula y reemplaza placas pidiendo solo la MAC; el ID de placa lo asigna Monitorin y el gateway se lo entrega al nodo. En Detectados las placas se aceptan o se rechazan. El manifiesto incluye `tipo_alimentacion` (commit b5c856c, aún sin publicar en Railway). Esta parte puede seguir cambiando.

## Identidades

Cada equipo tiene varios números distintos. Confundirlos es la falla más común.

| Identificador | Qué es | Dónde vive |
|---|---|---|
| `gateway_id` | ID SQL del gateway | Tabla `gateway`; compilado en el firmware del C5 (`TECLA_GATEWAY_SQL_ID`). |
| Clave del gateway | Secreto que se muestra una sola vez al registrar el gateway | La API guarda solo su hash; el firmware la tiene en un archivo local que no se sube a Git. Si se pierde, hay que registrar otra. |
| `nodo_id` | ID SQL del nodo (el "ID del nodo" de la tarjeta en la web) | Tabla `dispositivo`. No viaja por radio. |
| `firmware_node_id` | ID técnico de la placa (el "ID automático" en la ficha) | Lo asigna la API (de la ficha o reservando uno nuevo, `utils/firmwareNodeId.js`); viaja en el manifiesto y el nodo lo guarda en su NVS. |
| `mac_address` | MAC Wi-Fi del nodo. Es lo que identifica a la placa al vincularla | `dispositivo` y vínculo. Cambia si se cambia la placa. No sirve como autenticación. |
| `sensor_firmware_id` | Nombre del sensor dentro de la placa (`dht22-1`, `veml7700-1`, `sen0193-1` … `sen0193-4`) | `nodo_sensor`. El gateway lo traduce a `sensor_id`; ver la sección siguiente. |

## ID de firmware de los sensores

Cada sensor registrado en la web (Nodos → Editar → Dispositivos y actuadores → **ID en el firmware**) debe tener exactamente uno de estos identificadores. La tabla está fija en el gateway (`firmware/gateway/src/telemetria/puente_telemetria.c`, comparación exacta con `strcmp`, distingue mayúsculas):

| ID en el firmware | Sensor | Cuándo existe en el nodo |
|---|---|---|
| `dht22-1` | DHT22 (temperatura y humedad del aire) | DHT22 activado en `menuconfig` |
| `veml7700-1` | VEML7700 (luz) | VEML7700 activado en `menuconfig` |
| `sen0193-1` … `sen0193-4` | SEN0193 en los canales A0 … A3 del ADS1115 | ADS1115 y cada canal activados en `menuconfig` |

- Solo se puede usar un ID que el nodo realmente reporte según lo activado en `menuconfig`.
- Es único **dentro de cada nodo**: varios nodos pueden tener `dht22-1`. El nombre para mostrar del sensor es libre.
- El nodo se identifica por su MAC; no hay un número de nodo en `menuconfig` que deba coincidir.
- Si el ID no coincide (por ejemplo `dht-4`, `DHT22-1` o `sen-8`), las lecturas llegan al gateway pero **se descartan** sin publicarse. La web antes no avisaba; revisar este dato primero cuando un sensor no muestra datos y el nodo sí se comunica.
- Si se agrega un tipo de sensor nuevo al firmware, hay que agregar su ID a esa tabla del gateway y documentarlo aquí y en la web.

## Rutas que usa el gateway

Todas llevan `X-Gateway-Id` y `X-Gateway-Key`.

| Ruta | Cuándo | Qué hace |
|---|---|---|
| `POST /api/gateway/v1/heartbeat` | Periódicamente | Informa que el gateway vive, su MAC y, por nodo, presencia, batería y hashes aplicados. Alimenta el estado de comunicación. |
| `GET /api/gateway/v1/manifest` | Al arrancar y cuando cambia el hash | Devuelve los nodos vinculados, su intervalo, estado y sensores. Responde con ETag (`manifest_revision`). |
| `POST /api/gateway/v1/manifest/ack` | Tras guardar el manifiesto | Confirma qué hash aplicó. Es lo que la web muestra como "Recibido por el gateway". |
| `POST /api/lecturas` | Cada muestra de un nodo | Guarda lecturas. Exige `firmware_node_id`, `boot_id`, `seq`, `captured_at` y los hashes vigentes; descarta duplicados. |
| `POST /api/gateway/v1/discovery/candidates` | Cuando oye una placa no vinculada | Registra la placa en "Detectados". No la vincula. |
| `GET /api/gateway/v1/commands/pending` y `.../status`, `lease`, `dispatch`, `ack` | Cada 15 s | Cola de órdenes (pensada para actuadores; aún sin uso físico). |

## Rutas que usa la web para el gateway

Con token de usuario: registrar, editar y borrar gateways (`/v1/gateways`), listar vínculos y candidatos, rechazar o volver a mostrar una placa detectada (`POST /v1/gateways/:id/candidates/reject` y `/restore`), vincular, reemplazar placa, mover o desvincular nodos (`PUT`/`DELETE /v1/gateways/:id/nodes`), asignar sensores (`PUT /v1/nodes/:id/sensors`), y ver el estado de confirmación (`/v1/config-sync`, `/v1/nodes/:id/config-sync`).

## Manifiesto y confirmación

- El hash del manifiesto es **por gateway**, no por nodo: cualquier cambio en un nodo vinculado cambia el hash de todo el gateway.
- La API guarda una copia de cada manifiesto en `gateway_manifest_snapshot` para poder decir qué cambió y si ya se confirmó.
- Mientras el gateway no confirme el hash nuevo, descarta la telemetría de nodos que llegue con el hash viejo. Es normal perder algunas muestras justo después de un cambio.
- Sensores y estado del nodo solo necesitan la confirmación del gateway. La confirmación del nodo solo hará falta para actuadores.

## Estado del nodo en la web

- Estado administrativo (`dispositivo.estado`): lo elige el administrador.
- Estado de comunicación: se calcula. El nodo pasa a "sin respuesta" (`FALLANDO`) si no reporta en 2 × su intervalo (600 s si no tiene uno válido).
- El intervalo (30 a 65535 s) lo fija la web; el gateway lo entrega al nodo en el manifiesto. Con menos de 600 s se respeta tal cual; desde 600 s el gateway puede alargarlo según la batería, salvo en nodos de corriente directa.
- Un nodo se puede borrar si no tiene lecturas, aunque esté vinculado: el vínculo se borra con él y sale del manifiesto.

## Fallas frecuentes

| Síntoma | Causa probable | Dónde revisar |
|---|---|---|
| Un sensor no muestra datos pero el nodo sí se comunica | El ID en el firmware no coincide con la tabla (por ejemplo `dht-4`). Las lecturas se descartan. | Ficha del nodo en la web; sección "ID de firmware de los sensores". |
| Ningún dato nuevo de ningún nodo | Gateway sin Wi-Fi, URL de la API mal escrita o clave inválida (401). | LED del gateway, página local (pestaña Conexión), registros de Railway. |
| Un nodo sin datos, los demás bien | Nodo dormido o sin batería, fuera de alcance, no vinculado o con ID/MAC distintos a la ficha. | Página local del gateway (último reporte, señal), ficha del nodo. |
| "Pendiente" que no se confirma | El gateway no ha descargado el manifiesto o no tiene red. | `GET /v1/config-sync`, tabla `gateway_manifest_receipt`. |
| Placa nueva no aparece en "Detectados" | Nodo sin ESP-NOW, fuera de alcance, o gateway con firmware anterior al cambio por MAC. | Monitor serie del nodo; usar "Reemplazar placa" con la MAC escrita a mano. |
| Lecturas rechazadas | Hash viejo, sensor sin mapear o valor fuera de rango. | Tabla `gateway_telemetry_rejection`. |
| Error 503 al registrar un gateway | Falta `GATEWAY_API_BASE_URL` en Railway. | Variables del servicio API. |
