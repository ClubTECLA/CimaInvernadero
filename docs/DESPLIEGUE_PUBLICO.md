# Preparación para Railway + Vercel

Este documento prepara un futuro despliegue; no publica servicios ni contiene valores secretos. El firmware aún no está integrado E2E con la web/API. La API puede validarse por separado, pero eso no acredita operación física.

## Estado auditado

- Backend Express/MySQL: `backend/src/server.js`; Railway debe usar el directorio raíz `backend` y su `Dockerfile`.
- El Dockerfile ejecutaba `pnpm run dev`; se cambió a `pnpm start` para que el contenedor arranque con `node src/server.js`.
- `backend/railway.toml` configura Dockerfile, inicio, reinicio y health check `/api/health`. Railway marca este formato de configuración como legacy y anuncia soporte hasta 2027-01-01; antes de esa fecha conviene mover la misma configuración a su formato IaC vigente o establecerla en el panel del servicio.
- Frontend CRA: raíz Vercel `frontend`, `pnpm run build`, salida `build`. `frontend/vercel.json` aplica fallback SPA para rutas de React.
- CRA incrusta `REACT_APP_API_URL` al compilar. Debe ser el origen público HTTPS de Railway, sin `/api` (por ejemplo, `https://<api>.up.railway.app`), porque la app agrega `/api/...` y también usa ese origen para `/uploads/...`.
- CORS permite de forma fija `https://cima-invernadero.vercel.app`, localhost 3000/3001 y suma los orígenes separados por coma en `CORS_ORIGINS`. Agregar ahí el dominio de producción Vercel y cualquier dominio preview autorizado. No usar `*`.
- `/api/health` consulta MySQL y devuelve solo el estado del servicio; es un check de aplicación y BD, no un check superficial. Fallará hasta que la migración termine. Los detalles de errores se quedan en logs del servidor, no en la respuesta pública.
- El backend ejecuta `migrate()` en cada arranque. El proceso contiene muchos `CREATE TABLE IF NOT EXISTS`, `ALTER TABLE`, backfills y cambios de constraints. Aunque intenta transacción, MySQL hace commit implícito de DDL: no es rollback completo. `RUN_SEED=true` ejecuta un seed con datos demo y lecturas sintéticas; mantenerlo ausente o `false` en producción.
- Las imágenes se escriben en `backend/uploads` (`/app/uploads` en Docker). El disco del contenedor puede ser efímero; asociar un volumen persistente en Railway en `/app/uploads` antes de habilitar cargas, o decidir migrar imágenes a almacenamiento de objetos.
- Las rutas `/api/gateway` están implementadas en web/API, pero el contrato documenta que el firmware activo aún no consume el flujo. No anunciar integración física E2E.

## Servicios y variables

Crear una base MySQL administrada en Railway, en la misma región/red privada que el backend. Usar variables de conexión privadas del servicio MySQL mediante referencias Railway; no copiar credenciales al repositorio o al frontend.

| Servicio | Variable | Valor/fuente |
| --- | --- | --- |
| Railway API | `PORT` | Inyectada por Railway; la API ya respeta `PORT`. |
| Railway API | `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Referencias a host/puerto/usuario/contraseña/base de datos privadas del servicio MySQL. Evitar host público. |
| Railway API | `ADMIN_USER`, `ADMIN_PASSWORD` | Credenciales administrativas nuevas, únicas y guardadas en el gestor de secretos de Railway. |
| Railway API | `JWT_SECRET` | Secreto aleatorio fuerte, exclusivo de entorno y persistente entre reinicios. |
| Railway API | `CORS_ORIGINS` | Orígenes HTTPS exactos de Vercel separados por comas; omitir localhost en producción si no hace falta. |
| Railway API | `RUN_SEED` | Ausente o `false` en producción. `true` solo en base demo/staging descartable. |
| Railway API | `GATEWAY_API_BASE_URL` | Origen HTTPS público de Railway solo cuando se prepare gateway; actualmente el firmware no está integrado. |
| Railway API | `GATEWAY_API_KEY` | La API no lee esta variable global en el código auditado; cada gateway genera una clave propia. No configurarla sin aclarar ese contrato. |
| Railway API opcionales | `HEARTBEAT_GRACE_SECONDS`, `COMMAND_DELIVERY_MARGIN_SECONDS`, `COMMAND_LATE_ACK_WINDOW_SECONDS` | Dejar defaults al inicio; cambiar solo con valores revisados junto al firmware/operación. |
| Railway API | volumen `/app/uploads` | Persistencia de imágenes cargadas. No es variable de entorno. |
| Vercel frontend | `REACT_APP_API_URL` | Origen HTTPS público de API Railway, sin `/api`; definir para Production y Preview por separado según sus APIs/CORS. Es pública al quedar dentro del bundle. |
| Vercel frontend | `REACT_APP_LOCAL_TEST_MODE` | Omitir o `false`; no activar modo de prueba local en producción. |

No definir `DB_*`, claves, `JWT_SECRET`, `ADMIN_PASSWORD` ni tokens en Vercel: el navegador recibe el bundle. `.env` y `.env.local` están ignorados por Git y no están versionados.

## Secuencia propuesta

1. **Revisar el destino antes de autorizar publicación:** confirmar repositorio y rama/revisión (`test`), proyecto Railway/Vercel, regiones, nombres y dominios públicos, base de datos vacía o existente, política de respaldo/retención, y quién operará credenciales. Esta fase no ejecuta esos pasos.
2. **Preparar staging primero:** crear MySQL separado y vacío en Railway; crear API desde `backend`; cargar variables secretas de staging; mantener una réplica API durante migraciones; configurar volumen de uploads; revisar logs sin imprimir variables.
3. **Migración staging:** tomar snapshot de BD; desplegar backend con `RUN_SEED=false`; `migrate()` corre al arrancar. Verificar logs y `/api/health`, esquema, login, rutas API principales y subida/lectura/borrado de imagen. Si se necesita demo, usar una BD staging separada y `RUN_SEED=true` solo allí, con credenciales de demo y datos descartables. El seed no es seguro para producción: cambia datos y estados de nodos existentes, crea zonas/nodos demo y añade o retoca lecturas sintéticas.
4. **Frontend staging:** crear Vercel con raíz `frontend`; definir `REACT_APP_API_URL` antes de compilar; añadir los dominios preview exactos a `CORS_ORIGINS`; compilar y revisar llamadas, rutas SPA y assets.
5. **Gate de producción:** comparar el esquema y los cambios locales revisados con staging, obtener snapshot recuperable de producción y plan de ventana. No promover si la migración cambia/bloquea datos sin preflight, no hay restauración ensayada, faltan dominios/CORS, fallan comprobaciones, o se interpreta la API como E2E de firmware.
6. **Producción autorizada aparte:** base Railway separada, secretos distintos, `RUN_SEED=false`, una sola instancia backend mientras migra, volumen de uploads persistente; luego publicar Vercel Production con URL API/CORS exactos. Este paso requiere revisión del destino y autorización explícita en este chat.

## Comprobaciones posteriores

- Railway informa deploy healthy; logs indican migración completa y servidor escuchando en el puerto inyectado, sin errores ni secretos.
- `GET https://<api>/api/health` responde 200 y `status: "ok"`, sin conteos ni datos operativos.
- Desde el navegador de Vercel: login, lectura de vistas de inicio/historial/nodos, configuración permitida, preflight CORS y ausencia de errores de red. Verificar navegación directa y recarga de una ruta SPA.
- Si cargas están habilitadas, subir, leer y borrar una imagen; reiniciar/redeploy API y confirmar persistencia del archivo.
- Confirmar que producción no tiene `RUN_SEED=true`, nodos/zonas/lecturas sintéticas, ni modo demo local.
- Registrar revisión desplegada, hora, resultado de checks, snapshot de BD y responsable. No registrar secretos, payloads sensibles ni cabeceras de autenticación.
- Firmware: dejar como pendiente la prueba física de provisión, heartbeat, mediciones, deduplicación, ACKs, buffering y recuperación de red contra el destino de staging.

## Rollback

1. Si falla el build/health o una comprobación, detener la promoción y volver a la última imagen frontend/backend conocida. El rollback de aplicación no revierte DDL.
2. Si la migración alteró esquema, parar escrituras y decidir restauración del snapshot o una corrección hacia delante tras comparar esquema/datos. Restaurar un snapshot puede perder escrituras posteriores; preservar una copia de estado fallido antes de hacerlo.
3. Mantener ambos servicios en el destino anterior hasta verificar salud y flujo de lectura/escritura. No borrar volúmenes de MySQL ni uploads como parte del rollback.
4. Si se rotan credenciales durante la recuperación, actualizar Railway y volver a desplegar backend; nunca poner secretos en el bundle Vercel.
