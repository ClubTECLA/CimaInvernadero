# Guías del proyecto web

Use este índice para encontrar el área correcta. Este repositorio contiene la plataforma web/API; el firmware del nodo y el gateway se mantiene en el repositorio embebido.

## Recorrido de los datos

1. El navegador presenta pantallas de frontend/.
2. El frontend consulta o modifica recursos mediante backend/src/routes/.
3. El backend valida reglas y persistencia en backend/src/database/ y servicios.
4. database/ contiene el esquema SQL y los cambios de estructura.
5. El gateway se comunica con backend mediante el contrato [API Gateway v1](API_GATEWAY_V1.md); no forma parte del build web.

## Mapa de carpetas y guías

- [Mantenimiento del sistema](mantenimiento/README.md): cómo funciona la plataforma y cómo se comunica con el gateway y los nodos.
- [README.md](../README.md): arranque local, desarrollo y despliegue.
- [backend/README.md](../backend/README.md): rutas, servicio, pruebas y configuración.
- [frontend/README.md](../frontend/README.md): pantallas y generación de la aplicación.
- [database/README.md](../database/README.md): esquema y migraciones aplicadas por el backend.
- [docker/README.md](../docker/README.md): entornos aislados y límites de datos.
- [CONTEXTO_APLICACION.md](CONTEXTO_APLICACION.md): comportamiento de la plataforma.
- [PRUEBAS_LOCALES.md](PRUEBAS_LOCALES.md): modo local y datos sintéticos.
- [DESPLIEGUE_PUBLICO.md](DESPLIEGUE_PUBLICO.md): preparación de Railway y Vercel.

## Qué no es código fuente compartido

No trate credenciales de .env, dependencias instaladas, archivos de carga local ni bases de datos de runtime como fuente para reordenar. Revise .gitignore y el estado de Git antes de incluir cambios.
