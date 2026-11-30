# Nota: mapa, estado inicial e imagen genérica de nodos

Rama de trabajo: `test`. Estos ajustes son locales y reversibles; no se hizo commit, push ni despliegue.

## Cambios preparados

- En el formulario de alta y edición, el plano permite hacer clic para ajustar las coordenadas X/Y. La altura se conserva en su campo numérico y se puede modificar manualmente.
- Al editar, se toma la ubicación asociada al nodo. El formulario filtra las zonas de esa ubicación y envía su `ubicacion_id`; el backend busca la zona automática dentro de esa misma ubicación.
- El marcador de un nodo nuevo muestra **Sin inicializar** mientras no exista una primera comunicación. Un nodo que ya comunicó y deja de reportar puede mostrarse como **Problemas o fallas**.
- Si falta la imagen de un nodo o el archivo no está disponible, se usa `default-node-illustration.png`: un símbolo ilustrado de hojas y conectividad, sin representar sensores ni hardware específico.
- Los mapas de zonas y de ubicación del nodo usan por separado `default-soil-illustration.svg` como fondo predeterminado o cuando falla su mapa personalizado.
- La fotografía del lugar (`image_path`) permanece separada del mapa de zonas (`map_image_path`); el fondo de tierra no reemplaza la imagen del sitio.

## Límites y verificación

- La asociación del nodo con la ubicación se conserva mediante la zona; al guardar desde el formulario, el punto debe estar dentro de una zona configurada para ese sitio.
- La compilación local se intentó sin instalar dependencias. Se detuvo antes de compilar la aplicación por un error de lectura de Node.js (`UNKNOWN: unknown error, read`) al cargar Browserslist desde `frontend/node_modules` en OneDrive.
- La web pública no se actualizó. Para ver los cambios en Vercel hace falta revisar el destino de staging y autorizar ese despliegue por separado.
- Los archivos tocados ya tenían cambios locales previos. Para revertir, revisar el diff y deshacer solo estos hunks; no usar `git restore` sobre los archivos completos.
