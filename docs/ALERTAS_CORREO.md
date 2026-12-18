# Alertas de nodos por correo

## Comportamiento

- La regla se guarda por ubicación y evento; cada una contiene una lista explícita de nodos. Esas reglas se comparten entre los correos habilitados de la ubicación. Cada destinatario tiene su propio estado habilitado/deshabilitado; pausarlo impide nuevos envíos y descarta los mensajes que aún están en cola. No hay un límite funcional fijo de 20 destinatarios.
- Los únicos eventos iniciales son `SIN_COMUNICACION` y `BATERIA_BAJA`. Los destinatarios y reglas solo se consultan o cambian con una sesión administrativa válida.
- Los nodos `INACTIVO`, `EN MANTENIMIENTO`, `FALLANDO` o sin estado `OPERATIVO` se omiten. Para un nodo sin primer contacto, se cuenta desde su creación; la incidencia se abre al completar dos intervalos de lectura configurados (o 600 s si aún no tiene uno).
- La batería solo se evalúa en nodos configurados como `BATERIA`, con porcentaje de 0 a 100 y marca de tiempo reciente. El umbral inicial es 20 % y se puede ajustar entre 1 % y 50 %.
- Un ciclo del backend corre cada minuto por defecto (`ALERTS_POLL_INTERVAL_MS`). Un bloqueo nombrado de MySQL impide que dos instancias revisen y abran la misma incidencia simultáneamente.
- Se crea una incidencia y un mensaje de outbox en la transición a estado activo. No se encola otro mensaje durante la misma incidencia. Al recuperar el nodo/valor, la incidencia se marca resuelta; un evento posterior crea una nueva incidencia.
- Antes de entregar un mensaje pendiente, el backend vuelve a comprobar que la incidencia siga abierta y que el evento, el nodo y el destinatario sigan habilitados. Si se deshabilita o retira un destinatario antes de la entrega, el mensaje se descarta y no se reintenta mientras siga fuera de la suscripción.
- Los mensajes reintentan con espera exponencial hasta ocho intentos. Si no hay proveedor de correo configurado, permanecen pendientes; si se agotan los intentos, quedan `FAILED` en la outbox.
- La pantalla indica si el correo está pendiente, enviado o falló. Para una alerta que sigue activa, el administrador puede reintentar los mensajes fallidos después de corregir la configuración del proveedor.

## Contenido de los avisos

Los avisos incluyen ubicación, zona, nodo, evento, inicio y último contacto disponible. Las fechas se muestran en la zona horaria de Tijuana. Se envían versiones de texto y HTML para compatibilidad con los clientes de correo.

Configure `MONITORIN_WEB_URL` en el backend con la URL pública de la web. Si se omite, se usa `https://monitorin-tecla.vercel.app`. En Railway defina la variable en el servicio del backend.

## Correo

El backend envía el correo; el firmware ESP32 no conserva credenciales ni conoce destinatarios. Para usar una cuenta Gmail personal desde Railway, se usa Gmail API por HTTPS con el alcance exclusivo `gmail.send`. Gmail SMTP no funciona en los planes Free, Trial y Hobby de Railway porque bloquean la salida SMTP; SMTP queda disponible para instalaciones locales y planes Railway Pro.

Configurar las variables únicamente en el entorno del backend. Para Docker Compose, se leen desde el `.env` de la raíz y se entregan al servicio `backend`; en Railway se agregan en las variables de ese servicio. No guardar credenciales en el frontend ni en el repositorio. El proveedor elegido explícitamente en `EMAIL_PROVIDER` no cae a otro transporte si su configuración está incompleta. Si no se define, se conserva la selección anterior para no interrumpir instalaciones existentes.

| Variable | Ejemplo o uso |
| --- | --- |
| `EMAIL_PROVIDER` | `gmail` para Gmail API, `resend` para Resend, `smtp` para SMTP; vacío conserva compatibilidad con instalaciones anteriores |
| `GMAIL_OAUTH_CLIENT_ID` | Identificador del cliente OAuth de Google Cloud |
| `GMAIL_OAUTH_CLIENT_SECRET` | Secreto del cliente OAuth; secreto del backend |
| `GMAIL_OAUTH_REFRESH_TOKEN` | Token de actualización OAuth con alcance `gmail.send`; secreto del backend |
| `GMAIL_FROM` | Dirección de la misma cuenta Gmail que autorizó la API |
| `GMAIL_FROM_NAME` | Nombre visible; predeterminado `Monitorin` |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `587` (STARTTLS) o `465` (TLS directo) |
| `SMTP_SECURE` | `false` en 587; `true` en 465 |
| `SMTP_USER` | Cuenta real remitente |
| `SMTP_PASSWORD` | Contraseña de aplicación; secreto del entorno |
| `SMTP_FROM` | Dirección real autorizada como remitente (por defecto usa `SMTP_USER`) |
| `SMTP_FROM_NAME` | Nombre visible opcional, por ejemplo `Monitorin` |
| `RESEND_API_KEY` | Secreto de API de Resend; se usa con `EMAIL_PROVIDER=resend` |
| `RESEND_FROM` | Remitente autorizado en un dominio verificado de Resend, por ejemplo `Monitorin <alertas@dominio-verificado.mx>` |
| `ALERTS_POLL_INTERVAL_MS` | Opcional; predeterminado 60000, mínimo 15000 y máximo 300000 |

La plantilla `.env.example` deja seleccionado Gmail API y las credenciales vacías. Para preparar OAuth: crea un proyecto en Google Cloud, habilita Gmail API y configura Google Auth Platform. Crea credenciales OAuth y usa el OAuth Playground con opción de credenciales propias para autorizar únicamente `https://www.googleapis.com/auth/gmail.send`; el redirect URI del cliente debe coincidir con el que muestra Playground. Solicita acceso offline y copia el refresh token resultante directamente a la variable privada `GMAIL_OAUTH_REFRESH_TOKEN` en el backend. Nunca pegues credenciales en el frontend, repositorio o chat. El remitente debe ser esa misma cuenta Gmail.

En Google Auth Platform, usa modo **Personal** si está disponible para una aplicación de uso personal. Si el proyecto usa audiencia externa en estado **Testing**, los refresh tokens con permisos de Gmail expiran a los 7 días ([regla de Google](https://developers.google.com/identity/protocols/oauth2#expiration)). Para operación continua, configura la app en el modo apropiado y revisa si Google requiere verificación para el uso previsto. El permiso `gmail.send` solo autoriza enviar mensajes desde la cuenta, no leer su bandeja.

Las variables `GMAIL_OAUTH_CLIENT_ID`, `GMAIL_OAUTH_CLIENT_SECRET`, `GMAIL_OAUTH_REFRESH_TOKEN`, `GMAIL_FROM` y `EMAIL_PROVIDER=gmail` deben estar configuradas juntas. El perfil Compose principal pasa esta configuración al backend. Los secretos vacíos dejan el correo como no configurado, con un error visible al enviar la prueba.

Para seguir usando Resend, `EMAIL_PROVIDER=resend` y un dominio remitente verificado siguen siendo necesarios para enviar a destinatarios arbitrarios. La Gmail API usa HTTPS y sí puede salir desde Railway Trial; la cuenta de Google mantiene sus propios límites de envío. Consulte la [configuración de Gmail API](https://developers.google.com/workspace/gmail/api/auth/scopes), [dominios verificados de Resend](https://resend.com/docs/dashboard/domains/introduction) y [restricciones SMTP de Railway](https://docs.railway.com/networking/outbound-networking#email-delivery).

La detección de comunicación y la alerta usan el intervalo de lectura de cada nodo: al completar dos ciclos sin reporte se marca “Sin respuesta reciente”. Por ejemplo, un nodo configurado cada 30 minutos vence a los 60 minutos. El intervalo de consulta de gestión no cambia este plazo.

La pantalla **Configuración → Alertas** incluye una prueba de correo que no abre una incidencia. Se verifican por separado los transportes con dobles locales; la entrega real requiere añadir las credenciales del proveedor al backend y pulsar **Enviar prueba** en el entorno desplegado.

## Si el correo deja de enviarse después de una semana

Casi siempre es el refresh token de Gmail: si la app de Google Auth Platform está en estado **Testing**, Google lo invalida a los 7 días. La prueba de **Configuración → Alertas** lo indica con el mensaje "el token de Gmail venció o se revocó" (código `GMAIL_TOKEN_EXPIRED` en el log del backend).

1. En Google Cloud Console → Google Auth Platform → **Público (Audience)**, pulse **Publicar app** para pasarla a **En producción**. Con el alcance `gmail.send` Google mostrará "app no verificada" al autorizar; como solo la usa la cuenta dueña, puede continuar con "Configuración avanzada → Ir a … (no seguro)".
2. Genere un refresh token **nuevo** en OAuth Playground (el emitido en Testing seguirá venciendo), con credenciales propias, alcance `https://www.googleapis.com/auth/gmail.send` y acceso offline.
3. Reemplace `GMAIL_OAUTH_REFRESH_TOKEN` en las variables del servicio backend de Railway y deje que se redespliegue.
4. Envíe una prueba desde **Configuración → Alertas** y, si había alertas `FAILED`, use **Reintentar**.

El token también se invalida si se cambia la contraseña de la cuenta, se quita el acceso en myaccount.google.com/permissions o pasa seis meses sin usarse.

## Operación y pruebas

Pruebas unitarias de reglas y validación:

```bash
cd backend
pnpm test
```

Las tablas `alert_subscription`, `alert_subscription_node`, `alert_subscription_recipient`, `alert_incident` y `alert_email_outbox` se crean con la migración idempotente al iniciar la API. Las pruebas unitarias no sustituyen una prueba de migración en la base de staging ni la prueba SMTP del entorno.
