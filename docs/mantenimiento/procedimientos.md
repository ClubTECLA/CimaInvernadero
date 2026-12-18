# Procedimientos de mantenimiento de la plataforma

Pasos concretos para las tareas más comunes de la web, la API y la base de datos. Para el firmware vea `TECLA_Inveradero_SE__v2/docs/mantenimiento/procedimientos.md`.

## 1. Trabajar en local

Requiere Docker Desktop, Node y pnpm.

```bat
cd CimaInvernadero
pnpm run dev            (web en http://localhost:3001, API en :4000, MySQL en :3308)
pnpm run dev:logs:backend
pnpm run dev:down
```

- La primera vez copie `.env.example` (raíz del proyecto) como `.env` y llene valores de prueba. Nunca use las credenciales reales en local.
- `pnpm run dev:fresh` borra la base local y la crea de nuevo.
- Para revisar algo sin tocar su entorno normal hay una copia aislada en `docker/local-test.compose.yml` (puertos 3012, 4012 y 3312).

## 2. Probar antes de publicar

```bat
cd backend  && pnpm test
cd frontend && pnpm test -- --watchAll=false
```

Las pruebas de integración del gateway contra MySQL solo corren con la variable `GATEWAY_API_DB_TESTS` y una base de prueba. Si cambió algo del contrato con el gateway, córralas.

## 3. Publicar cambios

- **API (Railway):** el servicio está conectado al repositorio `ClubTECLA/CimaInvernadero`, rama `test`, carpeta `/backend`. Al subir commits a esa rama, Railway vuelve a construir y despliega. Al arrancar corre `migrate()`.
- **Web (Vercel):** se construye desde el mismo repositorio. `REACT_APP_API_URL` se incrusta al compilar: si cambia la dirección de la API hay que volver a desplegar la web.
- Después de publicar, abra `<API>/api/health`, inicie sesión en la web y revise Inicio, Nodos y Gateways.
- Si el cambio toca el esquema, haga primero un respaldo de la base (paso 4).

## 4. Respaldar y restaurar la base

Desde el panel de Railway, en el servicio MySQL, use la conexión pública con un cliente (MySQL Workbench o `mysqldump`):

```bat
mysqldump -h <host> -P <puerto> -u <usuario> -p <base> > respaldo-AAAAMMDD.sql
```

Guarde el respaldo fuera del repositorio (por ejemplo en `INVERNADERO\respaldos-claude\`). Nunca suba un respaldo a Git: contiene datos y usuarios.

## 5. Revisar por qué falla algo

1. `GET /api/health` responde: la API vive.
2. Registros de Railway (pestaña Deployments → Logs): errores de migración, de base o de correo.
3. Datos del gateway: `gateway_heartbeat` (último contacto), `gateway_manifest_receipt` (qué manifiesto confirmó), `gateway_telemetry_rejection` (lecturas rechazadas y motivo).
4. En la web, Configuración → Gateways muestra el último contacto, los nodos vinculados y si hay cambios pendientes.

La tabla de síntomas está en [integracion-gateway.md](integracion-gateway.md#fallas-frecuentes).

## 6. Placas detectadas

En Configuración → Gateways → Detectados aparecen las placas que el gateway oye y no están vinculadas, una por MAC.

- **Aceptar y vincular:** asocia la MAC a la ficha de un nodo. La API asigna el ID de placa (de la ficha o uno nuevo) y el gateway se lo entrega.
- **Rechazar:** solo oculta la placa de la lista, aunque el gateway la siga oyendo. No toca nodos, vínculos ni lecturas. Las rechazadas quedan aparte y se deshacen con **Restaurar** (`POST /v1/gateways/:id/candidates/restore`).

Después de vincular, cada sensor del nodo necesita su **ID en el firmware** (Nodos → Editar): `dht22-1`, `veml7700-1` o `sen0193-1` … `sen0193-4`, exactamente como lo reporta el nodo. Un ID distinto (por ejemplo `dht-4`) hace que el gateway descarte esas lecturas. Detalle en `integracion-gateway.md`, sección "ID de firmware de los sensores".

## 7. Reemplazar placa o mover un nodo de gateway

- **Reemplazar placa:** en el nodo vinculado, indique la MAC nueva. Se cierra el vínculo anterior (queda en el historial), se actualiza la ficha y se crea el vínculo nuevo. Los sensores y las lecturas se conservan.
- **Mover a este gateway:** desde el gateway de destino. Cierra el vínculo en el gateway anterior y crea el nuevo.

## 8. Borrar un nodo o un gateway

- Un **nodo** se puede borrar solo si no tiene lecturas guardadas. Si está vinculado, el vínculo se borra con él y el nodo sale del manifiesto. Si tiene lecturas, márquelo como `INACTIVO` en lugar de borrarlo.
- Un **gateway** se puede borrar solo si no tiene vínculos ni historial.

## 9. Registrar un gateway y su clave

1. Configuración → Gateways → Registrar. La API necesita `GATEWAY_API_BASE_URL` configurada en Railway (si falta responde 503).
2. Copie el **ID** y la **clave** que se muestran: la clave aparece una sola vez.
3. Entréguelos a quien compile el gateway para `gateway_config.local.h`. No los guarde en el repositorio ni en documentos compartidos.
4. Si la clave se pierde, registre otro gateway y mueva los nodos (paso 7).

## 10. Catálogos y datos

- **Tipos de dato:** el firmware del gateway tiene compilados los IDs de temperatura, humedad, luz y humedad del sustrato. No los borre ni los renumere.
- **Ubicaciones y zonas:** cambiar la zona de un nodo cambia en qué ubicación aparecen también sus lecturas antiguas (las lecturas no guardan la ubicación).
- **Estados del nodo:** `OPERATIVO`, `INACTIVO` y `EN MANTENIMIENTO` se eligen a mano. "Sin conexión" (`FALLANDO`) se calcula: 2 × el intervalo del nodo sin reportes (600 s si no tiene intervalo).

## 11. Intervalo y alimentación de un nodo

En Nodos → Editar: "Intervalo entre lecturas (s)" (30 a 65535) y tipo de alimentación (batería o corriente directa). Ambos viajan al gateway en el manifiesto; la web muestra "Recibido por el gateway" cuando el gateway lo confirma, y el nodo lo aplica en su siguiente despertar.

## 12. Variables y secretos

Las variables viven en Railway (API) y Vercel (web). La lista de nombres está en [plataforma.md](plataforma.md#variables-de-entorno). Reglas:

- `RUN_SEED` siempre apagada en la base real: el seed modifica datos.
- `CORS_ORIGINS` con los dominios exactos de la web, nunca `*`.
- En Vercel solo va `REACT_APP_API_URL`; cualquier otra variable ahí sería visible en el navegador.
- Si cambia `JWT_SECRET`, todas las sesiones se cierran.
