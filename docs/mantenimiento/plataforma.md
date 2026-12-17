# Plataforma: web, API y base de datos

## Partes y dónde están

| Parte | Carpeta | Tecnología | Dónde corre |
|---|---|---|---|
| Web | `frontend/` | React 19 (Create React App), React Router, React Bootstrap | Vercel |
| API | `backend/` | Node + Express 4 (ESM), mysql2, JWT, nodemailer | Railway (raíz `/backend`, Dockerfile) |
| Base de datos | `database/` + `backend/src/database/migrate.js` | MySQL | Railway |
| Desarrollo local | `docker-compose.dev.yml`, `docker/` | Docker Compose + pnpm | Equipo del desarrollador |

El entorno de Railway se llama `production`, pero hoy funciona como entorno de pruebas (staging).

## Web (`frontend/src`)

| Pantalla | Ruta | Componente |
|---|---|---|
| Inicio (plano y fichas de nodos) | `/` | `components/Inicio/Home.js` |
| Historial y exportación | `/datos` | `components/Datos/` |
| Nodos y sensores | `/dispositivos` | `components/Dispositivos/` |
| Actuadores y reglas | `/control` | `components/Control/` |
| Configuración (ubicaciones, zonas, catálogos, alertas, gateways) | `/configuracion` | `components/Configuracion/` |

El estado compartido vive en `context/` (sesión, ubicación activa, dimensiones del sitio). La dirección de la API se fija al compilar con `REACT_APP_API_URL` (origen de Railway, sin `/api`).

## API (`backend/src`)

`server.js` arranca así: ejecuta `migrate()`, opcionalmente `seed()` si `RUN_SEED=true`, inicia el monitor de alertas por correo y escucha en `PORT`.

| Prefijo | Archivo | Uso |
|---|---|---|
| `/api/auth` | `routes/auth.js` | Inicio de sesión (JWT). Límite de intentos en `middleware/loginRateLimit.js`. |
| `/api/lecturas` | `routes/lecturas.js` | Consulta, exportación Excel, últimas lecturas, promedios. `POST /` lo usa el gateway. |
| `/api/dispositivos` | `routes/dispositivos.js` | Nodos, sensores, actuadores y reglas. |
| `/api/catalogos` | `routes/catalogos/` | Ubicaciones, zonas, tipos de dispositivo, tipos de dato, propósitos. |
| `/api/alertas` | `routes/alertas.js` + `alerts/` | Suscripciones y envío de correos. |
| `/api/gateway` | `routes/gatewayCommands.js` | Todo lo del gateway: ver [integracion-gateway.md](integracion-gateway.md). |
| `/api/uploads` | `routes/upload.js` | Imágenes (planos). Se guardan en `uploads/`. |
| `/api/health` | `server.js` | Comprobación de vida usada por Railway. |

Dos formas de autenticación: `middleware/auth.js` (token de usuario) y `middleware/gatewayAuth.js` (gateway, con su ID y clave; la API solo guarda el SHA-256 de la clave).

Lógica reutilizable en `utils/`: presencia y estado de comunicación (`heartbeat.js`), hashes de manifiesto (`gatewayRevisions.js`), confirmación de configuración (`gatewayConfigSync.js`), identidad de placas (`gatewayIdentity.js`), validaciones.

## Base de datos

`migrate.js` es la fuente real del esquema: corre en cada arranque, crea tablas que falten y aplica cambios. `database/basededatos.sql` es la referencia para una base nueva. MySQL confirma cada cambio de estructura al momento, así que una migración fallida puede quedar a medias: tome un respaldo antes de desplegar un cambio de esquema.

Tablas por tema:

- **Sitio:** `ubicacion`, `zona`.
- **Equipos:** `dispositivo` (nodos; guarda `firmware_node_id`, `mac_address`, `intervalo_lectura_segundos` y `tipo_alimentacion`: `BATERIA` o `CORRIENTE_DIRECTA`), `sensor`, `nodo_sensor`, `actuador`, `actuador_regla`.
- **Catálogos globales:** `tipo_dispositivo`, `tipo_dato`, `tipo_dispositivo_tipo_dato`, `proposito`, `especificaciones`, `sensor_measurement_config` (límites y calibración).
- **Datos:** `lecturas` (nodo, tipo de dato y, opcionalmente, sensor).
- **Gateway:** `gateway`, `gateway_node_assignment` (vínculos con historial), `gateway_heartbeat`, `gateway_node_presence`, `gateway_discovery_candidate` (placas detectadas; `rechazado_en` marca las rechazadas), `gateway_manifest_receipt`, `gateway_manifest_snapshot`, `gateway_command*`, `gateway_telemetry_dedupe`, `gateway_telemetry_rejection`.
- **Alertas:** `alert_subscription*`, `alert_incident`, `alert_email_outbox`.

Los IDs de `tipo_dato` están compilados también en el firmware del gateway (temperatura, humedad, luz, humedad del sustrato). No los renumere ni los borre sin cambiar el firmware.

## Variables de entorno

Solo los nombres; los valores viven en Railway y Vercel, nunca en el repositorio.

- Base de datos: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` (o las equivalentes `MYSQL_*`).
- Seguridad: `JWT_SECRET`, `ADMIN_USER`, `ADMIN_PASSWORD`, `CORS_ORIGINS` (lista exacta de orígenes, nunca `*`).
- Gateway: `GATEWAY_API_BASE_URL` (obligatoria para registrar gateways), `HEARTBEAT_GRACE_SECONDS`, `COMMAND_DELIVERY_MARGIN_SECONDS`, `COMMAND_LATE_ACK_WINDOW_SECONDS`.
- Correo: `EMAIL_PROVIDER` y las del proveedor elegido (`SMTP_*`, `GMAIL_*` o `RESEND_*`), `ALERTS_POLL_INTERVAL_MS`.
- Otros: `PORT`, `RUN_SEED` (siempre apagada fuera de una base de demostración), `LOCAL_DEMO_SEED`.
- Web (Vercel): solo `REACT_APP_API_URL`.

## Tareas comunes

| Tarea | Cómo |
|---|---|
| Levantar todo en local | `pnpm run dev` (web 3001, API 4000, MySQL 3308). Base limpia: `pnpm run dev:fresh`. |
| Ver registros locales | `pnpm run dev:logs:backend` o `dev:logs:frontend`. |
| Pruebas de la API | `cd backend && pnpm test` (`node --test`). Las de integración con MySQL necesitan `GATEWAY_API_DB_TESTS`. |
| Pruebas de la web | `cd frontend && pnpm test`. |
| Revisar que la API vive | Abrir `<origen Railway>/api/health`. |
| Cambiar el esquema | Agregar el cambio en `migrate.js` de forma idempotente (`IF NOT EXISTS`, comprobar antes de `ALTER`), probar en local con base limpia y con una copia de la real. |
| Imágenes que desaparecen | El disco de Railway no es permanente: los planos necesitan un volumen montado en `/app/uploads`. |
| Agregar un tipo de dato | Desde Configuración en la web. Si el gateway debe enviarlo, también hay que mapearlo en el firmware. |

## Reglas del proyecto

- Trabajar en la rama `test`; no crear ramas sin permiso.
- Respaldos fuera del repositorio (`INVERNADERO\respaldos-claude\`), no en carpetas dentro del proyecto. La carpeta `backups/` existente es histórica, no código activo.
- Texto de la interfaz en español. Estados de nodo que se eligen a mano: `OPERATIVO`, `INACTIVO`, `EN MANTENIMIENTO`. `FALLANDO` se calcula, no se guarda.
