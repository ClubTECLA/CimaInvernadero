# Contexto de traspaso para continuar en la laptop

Última actualización: 30 de noviembre de 2026.

## Repositorio y estado Git

- Repositorio: `CimaInvernadero` (ubicado bajo la carpeta de OneDrive del usuario).
- Rama de trabajo: `test`.
- Último commit local al iniciar esta nota: `4465974 feat(nodes): add default illustrations and initial state`.
- Ese commit todavía no está en `origin/test`. El remoto permanecía en `b9c3d30`; no se hizo push.
- No se cambió a `main`, no se hizo merge y no se publicó un despliegue desde este trabajo.
- Mantener los cambios ajenos listados abajo: no usar `git add .`, `git restore` sobre archivos completos, ni limpiar el árbol de trabajo.

## Cambios confirmados localmente

El commit `4465974` contiene la parte enfocada en ubicación, estado inicial e imágenes:

- Al crear un nodo, se presenta como **Sin inicializar** hasta que reporte por primera vez. Los nodos con comunicación anterior que dejan de reportar pueden aparecer como **Problemas o fallas**.
- El formulario de nodo permite colocar o editar X/Y haciendo clic en el mapa; la altura se sigue capturando en metros. Las zonas y dimensiones corresponden a la ubicación seleccionada.
- La zona se determina con las coordenadas horizontales y la altura, dentro de la ubicación elegida.
- Imagen predeterminada de nodo: `frontend/src/Assets/default-node-illustration.png`. Es un dibujo cuadrado verde, con hojas y ondas de conectividad, sin sensores ni bolitas.
- Fondo de los mapas de zonas y del formulario de ubicación del nodo: `frontend/src/Assets/default-soil-illustration.svg`.
- La fotografía del sitio (`image_path`) es un recurso distinto del mapa de zonas (`map_image_path`). No sustituir la foto del lugar por la ilustración de tierra.
- La nota de UX está en `docs/NOTA-UX-NODOS-MAPA-ESTADO.md`.

El commit se creó después de `git diff --cached --check`. No se ejecutó suite de pruebas ni compilación en este paso. Una comprobación anterior de build en OneDrive falló antes de compilar por un error de lectura de Node/Browserslist (`UNKNOWN: unknown error, read`); no se instalaron dependencias.

## Cambios locales que siguen sin commit

Al preparar este traspaso, `git status` mostró cambios locales en:

- `backend/src/database/migrate.js`
- `backend/src/database/seed.js`
- `backend/src/integration/gatewayApi.integration.test.js`
- `backend/src/routes/gatewayCommands.js`
- `backend/src/routes/lecturas.js`
- `database/basededatos.sql`
- `docs/API_GATEWAY_V1.md`
- `docs/DESPLIEGUE_PUBLICO.md`
- `frontend/src/components/Configuracion/GatewayAdmin.js`
- `frontend/src/components/Control/Control.js`
- `frontend/src/styles/gateway-admin.css`

Estos cambios no se incluyeron en el commit de nodos porque pertenecen a trabajo pendiente de gateway/API, migraciones y pruebas. Revisarlos junto con el estado actual del firmware antes de agruparlos. No contienen instrucciones para desplegar por sí mismos.

## Infraestructura conocida y límites

- Railway: proyecto mostrado como **Cima Invernadero Staging**, con el entorno seleccionado llamado **production**. Por eso no asumir que cualquier redeploy es inocuo: revisar el destino exacto antes de aplicar migraciones o desplegar.
- En las capturas compartidas, MySQL estaba online y tenía un volumen llamado `mysql-volume`. El servicio de API mostró el dominio público `cimainvernadero-production-62c8668c.up.railway.app` y puerto `8080`.
- Vercel: el proyecto se renombró a `monitorin-tecla`. La URL final después del cambio no quedó verificada en este estado. Antes se había compartido `https://cima-invernadero-staging.vercel.app/configuracion`.
- No hay evidencia aquí de que el último commit esté desplegado en Vercel o Railway: no se hizo push.
- La integración de firmware y la prueba end-to-end del flujo gateway↔nodo aún están pendientes.
- No enviar telemetría sintética a producción y no ejecutar el seed de demo en producción. El seed se reserva para desarrollo/demo/staging.
- No pegar ni guardar secretos en el frontend, documentación, commits o logs. Configurar variables desde los paneles protegidos de Railway/Vercel.

## Siguiente recorrido sugerido en la laptop

1. Abrir el repositorio desde OneDrive, comprobar `git status --short --branch` y confirmar que la rama sea `test`.
2. Leer esta nota, `docs/NOTA-UX-NODOS-MAPA-ESTADO.md`, `docs/API_GATEWAY_V1.md` y `docs/DESPLIEGUE_PUBLICO.md`.
3. Confirmar si la laptop está usando la misma carpeta sincronizada o si se clonó el remoto. Como `4465974` todavía no se había subido, un clon nuevo no lo tendrá hasta sincronizarlo mediante Git.
4. Revisar los cambios de gateway pendientes sin mezclarlos con trabajo de nodos ni descartar cambios locales.
5. Antes de publicar, confirmar que el destino sea el staging esperado, comprobar las variables de entorno sin revelar valores y mantener `RUN_SEED=false` para datos reales.
6. Hacer las verificaciones locales apropiadas y probar la API y el frontend en staging antes de plantear el paso a `main`.
7. No considerar el flujo E2E de hardware listo hasta verificar el firmware, el gateway, el registro de lecturas y los IDs reales.

## Datos que conviene volver a confirmar

- Si `origin/test` recibió el commit `4465974` y esta nota.
- Cuál es el dominio actual de Vercel tras renombrar el proyecto.
- Qué variables están configuradas y en qué ambiente (ver nombres/estado, nunca copiar valores secretos al chat).
- Que el volumen activo siga asociado al servicio MySQL y que las migraciones del gateway sean compatibles con la base de staging.
- Si los cambios locales pendientes fueron completados y autorizados por quien trabaja en gateway/API.
