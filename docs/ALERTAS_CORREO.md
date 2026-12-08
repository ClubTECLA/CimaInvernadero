# Alertas de nodos por correo

## Comportamiento

- La suscripción se guarda por ubicación y evento. Cada regla contiene una lista explícita de nodos; los destinatarios son comunes a los eventos de esa ubicación.
- Los únicos eventos iniciales son `SIN_COMUNICACION` y `BATERIA_BAJA`. Los destinatarios y reglas solo se consultan o cambian con una sesión administrativa válida.
- Los nodos `INACTIVO`, `EN MANTENIMIENTO`, `FALLANDO` o sin estado `OPERATIVO` se omiten. Para un nodo sin primer contacto, se cuenta el periodo de gracia desde su creación; solo se abre la incidencia después del intervalo de administración más el margen de heartbeat.
- La batería solo se evalúa en nodos configurados como `BATERIA`, con porcentaje de 0 a 100 y marca de tiempo reciente. El umbral inicial es 20 % y se puede ajustar entre 1 % y 50 %.
- Un ciclo del backend corre cada minuto por defecto (`ALERTS_POLL_INTERVAL_MS`). Un bloqueo nombrado de MySQL impide que dos instancias revisen y abran la misma incidencia simultáneamente.
- Se crea una incidencia y un mensaje de outbox en la transición a estado activo. No se encola otro mensaje durante la misma incidencia. Al recuperar el nodo/valor, la incidencia se marca resuelta; un evento posterior crea una nueva incidencia.
- Antes de entregar un mensaje pendiente, el backend vuelve a comprobar que la incidencia siga abierta y que el evento, el nodo y el destinatario continúen suscritos. Si la configuración cambia antes de la entrega, el mensaje se descarta y no se puede reintentar al destinatario retirado.
- Los mensajes reintentan con espera exponencial hasta ocho intentos. Si no hay proveedor de correo configurado, permanecen pendientes; si se agotan los intentos, quedan `FAILED` en la outbox.
- La pantalla indica si el correo está pendiente, enviado o falló. Para una alerta que sigue activa, el administrador puede reintentar los mensajes fallidos después de corregir la configuración del proveedor.

## Correo

El backend envía el correo; el firmware ESP32 no conserva credenciales SMTP ni conoce destinatarios. Para Gmail, crear una cuenta real dedicada, habilitar verificación en dos pasos y usar una contraseña de aplicación. No utilizar una dirección inventada que no exista.

Configurar las variables únicamente en el entorno del backend. Para la instalación con Docker Compose, se leen desde el `.env` de la raíz y Compose las entrega al servicio `backend`; Railway requiere agregarlas en las variables del servicio backend. No guardar credenciales en el frontend ni en el repositorio. Si `RESEND_API_KEY` está presente, se usa Resend sobre HTTPS y tiene prioridad sobre SMTP; una configuración Resend incompleta no cae silenciosamente a SMTP.

| Variable | Ejemplo o uso |
| --- | --- |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `587` (STARTTLS) o `465` (TLS directo) |
| `SMTP_SECURE` | `false` en 587; `true` en 465 |
| `SMTP_USER` | Cuenta real remitente |
| `SMTP_PASSWORD` | Contraseña de aplicación; secreto del entorno |
| `SMTP_FROM` | Dirección real autorizada como remitente (por defecto usa `SMTP_USER`) |
| `SMTP_FROM_NAME` | Nombre visible opcional, por ejemplo `Monitorin` |
| `RESEND_API_KEY` | Secreto de API de Resend; activa el transporte HTTPS y tiene prioridad sobre SMTP |
| `RESEND_FROM` | Remitente autorizado en un dominio verificado de Resend, por ejemplo `Monitorin <alertas@dominio-verificado.mx>` |
| `ALERTS_POLL_INTERVAL_MS` | Opcional; predeterminado 60000, mínimo 15000 y máximo 300000 |

La plantilla `.env.example` deja preparados SMTP y Resend; los secretos quedan vacíos. SMTP usa `SMTP_FROM` o `SMTP_USER` como remitente. Para Resend, el remitente debe pertenecer a un dominio verificado en esa cuenta. El remitente de prueba `onboarding@resend.dev` sirve para validar la integración con el destinatario permitido por Resend, pero no para enviar alertas arbitrarias a los destinatarios guardados por Monitorin. Los perfiles Compose de producción, desarrollo y Raspberry Pi pasan ambas configuraciones al backend.

El plan gratuito de Resend permite hasta 3,000 correos por mes, con límite de 100 al día. Railway bloquea SMTP saliente en sus planes Free, Trial y Hobby; en esos entornos debe usarse la API HTTPS de Resend u otro proveedor compatible. Los límites y requisitos pueden cambiar; consulte la [página de precios de Resend](https://resend.com/pricing) y la [documentación de correo saliente de Railway](https://docs.railway.com/networking/outbound-networking#email-delivery).

`HEARTBEAT_GRACE_SECONDS` se comparte con la detección de comunicación del backend; sin configurar, el valor de código es 120 segundos. Con el intervalo administrativo predeterminado de 600 segundos, el plazo es aproximadamente 12 minutos. El entorno puede sobrescribir el margen.

La pantalla **Configuración → Alertas** incluye una prueba de correo que no abre una incidencia. Se verifican por separado los transportes con dobles locales; la entrega real requiere añadir las credenciales del proveedor al backend y pulsar **Enviar prueba** en el entorno desplegado.

## Operación y pruebas

Pruebas unitarias de reglas y validación:

```bash
cd backend
pnpm test
```

Las tablas `alert_subscription`, `alert_subscription_node`, `alert_subscription_recipient`, `alert_incident` y `alert_email_outbox` se crean con la migración idempotente al iniciar la API. Las pruebas unitarias no sustituyen una prueba de migración en la base de staging ni la prueba SMTP del entorno.
