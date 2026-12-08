# Alertas de nodos por correo

## Comportamiento

- La suscripción se guarda por ubicación y evento. Cada regla contiene una lista explícita de nodos; los destinatarios son comunes a los eventos de esa ubicación.
- Los únicos eventos iniciales son `SIN_COMUNICACION` y `BATERIA_BAJA`. Los destinatarios y reglas solo se consultan o cambian con una sesión administrativa válida.
- Los nodos `INACTIVO`, `EN MANTENIMIENTO`, `FALLANDO` o sin estado `OPERATIVO` se omiten. Para un nodo sin primer contacto, se cuenta el periodo de gracia desde su creación; solo se abre la incidencia después del intervalo de administración más el margen de heartbeat.
- La batería solo se evalúa en nodos configurados como `BATERIA`, con porcentaje de 0 a 100 y marca de tiempo reciente. El umbral inicial es 20 % y se puede ajustar entre 1 % y 50 %.
- Un ciclo del backend corre cada minuto por defecto (`ALERTS_POLL_INTERVAL_MS`). Un bloqueo nombrado de MySQL impide que dos instancias revisen y abran la misma incidencia simultáneamente.
- Se crea una incidencia y un mensaje de outbox en la transición a estado activo. No se encola otro mensaje durante la misma incidencia. Al recuperar el nodo/valor, la incidencia se marca resuelta; un evento posterior crea una nueva incidencia.
- Antes de entregar un mensaje pendiente, el backend vuelve a comprobar que la incidencia siga abierta y que el evento, el nodo y el destinatario continúen suscritos. Si la configuración cambia antes de la entrega, el mensaje se descarta y no se puede reintentar al destinatario retirado.
- Los mensajes reintentan con espera exponencial hasta ocho intentos. Si el SMTP no está configurado, permanecen pendientes; si se agotan los intentos, quedan `FAILED` en la outbox.
- La pantalla indica si el correo está pendiente, enviado o falló. Para una alerta que sigue activa, el administrador puede reintentar los mensajes fallidos después de corregir el SMTP.

## Correo

El backend envía el correo; el firmware ESP32 no conserva credenciales SMTP ni conoce destinatarios. Para Gmail, crear una cuenta real dedicada, habilitar verificación en dos pasos y usar una contraseña de aplicación. No utilizar una dirección inventada que no exista.

Configurar las variables únicamente en el entorno del backend. Para la instalación con Docker Compose, se leen desde el `.env` de la raíz y Compose las entrega al servicio `backend`; Railway requiere agregarlas en las variables del servicio backend. No guardar credenciales en el frontend ni en el repositorio.

| Variable | Ejemplo o uso |
| --- | --- |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `587` (STARTTLS) o `465` (TLS directo) |
| `SMTP_SECURE` | `false` en 587; `true` en 465 |
| `SMTP_USER` | Cuenta real remitente |
| `SMTP_PASSWORD` | Contraseña de aplicación; secreto del entorno |
| `SMTP_FROM` | Dirección real autorizada como remitente (por defecto usa `SMTP_USER`) |
| `SMTP_FROM_NAME` | Nombre visible opcional, por ejemplo `Monitorin` |
| `ALERTS_POLL_INTERVAL_MS` | Opcional; predeterminado 60000, mínimo 15000 y máximo 300000 |

La plantilla `.env.example` ya deja la sección SMTP preparada: host `smtp.gmail.com`, puerto 587 y nombre `Monitorin`; `SMTP_USER` y `SMTP_PASSWORD` quedan vacíos para que se agreguen cuando exista la cuenta. `SMTP_FROM` puede dejarse vacío para usar `SMTP_USER` como remitente. Los perfiles Compose versionados de producción y desarrollo pasan estas variables al backend y mantienen el correo deshabilitado hasta que se completen usuario y contraseña.

`HEARTBEAT_GRACE_SECONDS` se comparte con la detección de comunicación del backend; sin configurar, el valor de código es 120 segundos. Con el intervalo administrativo predeterminado de 600 segundos, el plazo es aproximadamente 12 minutos. El entorno puede sobrescribir el margen.

La pantalla **Configuración → Alertas** incluye una prueba de correo que no abre una incidencia. Se verificó el transporte autenticado contra un servidor SMTP local de pruebas; el envío externo a Gmail queda para cuando se agreguen las credenciales reales y se pulse **Enviar prueba** en el entorno desplegado.

## Operación y pruebas

Pruebas unitarias de reglas y validación:

```bash
cd backend
pnpm test
```

Las tablas `alert_subscription`, `alert_subscription_node`, `alert_subscription_recipient`, `alert_incident` y `alert_email_outbox` se crean con la migración idempotente al iniciar la API. Las pruebas unitarias no sustituyen una prueba de migración en la base de staging ni la prueba SMTP del entorno.
