# Interfaz web

La interfaz permite consultar el sitio, sus nodos y lecturas, además de administrar la configuración y las tareas automáticas. Incluye vistas para usuario y administración, tema claro y oscuro, y adaptación a pantallas pequeñas.

## Uso local

El proyecto se ejecuta junto con la API y la base de datos desde la raíz. Consulta el [README principal](../README.md) para iniciar el entorno.

Si solo se necesita generar la versión lista para publicar, desde esta carpeta:

```bash
pnpm run build
```

## Secciones principales

- **Inicio:** plano del sitio, nodos y lecturas recientes.
- **Historial:** filtros, gráficas, tabla y exportación de lecturas.
- **Nodos:** inventario e información de cada nodo.
- **Tareas:** estado y reglas de actuadores.
- **Configuración:** ubicaciones, zonas, dispositivos y tipos de datos.
- **Administración de gateways:** vinculación y seguimiento de sincronización cuando está disponible para el usuario.

La interfaz consume los servicios del backend; no almacena la base de datos por su cuenta.

## Organización de la interfaz

`src/App.js` conecta el enrutamiento, la sesión, la ubicación activa y el armazón común (`Navbar`, contenido de ruta y `Footer`). Las pantallas se cargan de forma diferida. La lógica de cada sección vive en su propio directorio dentro de `src/components`.

### Componentes compartidos

- `components/ui/LocationSelect.js`: selector ligado al contexto de ubicación. Se usa en Inicio, Historial, Nodos, Tareas y Configuración. `sincronizarContexto` permite conservar el contexto global o manejar la selección desde la pantalla.
- `components/ui/PaginationControls.js`: presentación accesible de página anterior, página actual y siguiente. Recibe `page`, `pageCount`, `onChange` y `ariaLabel`; `onChange` acepta un actualizador funcional de estado. El componente limita la página al rango válido. Cada pantalla conserva el tamaño de página, los datos visibles y el texto de rango que le corresponde.
- `components/ui/FeedbackState.js`: presentación común para carga, vacío, error, advertencia y éxito. Los errores usan `role="alert"`; los demás estados, `role="status"`. `feedback-state.css` define su presentación general.
- `components/ui/FallbackImage.js`: resuelve imágenes de nodo ausentes o fallidas. Su uso actual está concentrado en Nodos.

Las piezas específicas de Historial (`Datos/DateTime24Input.js` y `Datos/FiltroMultiple.js`) y los formularios de cada sección permanecen junto a la pantalla que define su comportamiento.

### Límites por sección

- `Inicio/Home.js`: plano, nodo seleccionado, lecturas actuales, promedios y dimensiones.
- `Datos/Datos.js` y `Datos/GraficasLecturas.js`: filtros temporales, consulta, exportación, orden de tabla y tendencias.
- `Dispositivos/Dispositivos.js` y `Dispositivos/DispositivoForm.js`: inventario y edición de nodos, sensores y actuadores.
- `Control/Control.js` y `Control/ReglasActuador.js`: configuración y estado de reglas automáticas.
- `Configuracion/Configuracion.js`: catálogos y ubicación; `Configuracion/GatewayAdmin.js` gestiona el registro y los vínculos de gateways.

Los componentes comparten presentación cuando el control y su interacción son equivalentes. La pantalla propietaria conserva las reglas de negocio, las consultas, el paginado de datos y los estados que requieren acciones particulares.

### Estilos

`src/style.css` importa los estilos globales en orden; `src/styles/ui-system.css` y `src/styles/system-nature.css` contienen reglas y tokens compartidos. Mantén las reglas de una pantalla acotadas a sus clases y agrega una hoja compartida solo cuando el patrón tenga más de un uso real. Las gráficas, la administración de gateways y el editor de planos cargan estilos específicos desde sus componentes (`data-charts.css`, `gateway-admin.css` y `site-plan-editor.css`).
