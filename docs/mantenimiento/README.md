# Mantenimiento del sistema Monitorin

Guía técnica breve para quien mantenga o continúe el sistema. No sustituye a los manuales de usuario y de administrador: aquí se explica cómo funciona cada parte y cómo se conectan.

Actualizado: 17-dic-2026, rama `test`.

## El sistema completo

```
 Nodos ESP32 (sensores, batería, deep sleep)
     │  ESP-NOW (radio 2.4 GHz, sin router)
     ▼
 Gateway ESP32-C5  ── página local en su punto de acceso (192.168.4.1)
     │  Wi-Fi + HTTPS, cabeceras X-Gateway-Id / X-Gateway-Key
     ▼
 API Express (Railway)  ──►  MySQL
     ▲
     │  HTTPS + JWT del usuario
 Web React (Vercel)  ◄── navegador
```

Hay dos repositorios:

| Repositorio | Contiene |
|---|---|
| `CimaInvernadero` (este) | Web (`frontend/`), API (`backend/`), esquema SQL (`database/`), Docker. |
| `TECLA_Inveradero_SE__v2` | Firmware de nodos y gateway (`firmware/`), circuitos, pruebas de banco. Su guía equivalente está en `docs/mantenimiento/`. |

El único punto de contacto entre ambos es la API `/api/gateway/v1/*` y `POST /api/lecturas`. Ni el nodo ni la web hablan directamente entre sí: todo pasa por el gateway y la base de datos.

## Recorrido de una lectura

1. El nodo despierta, mide y envía la muestra por ESP-NOW al gateway.
2. El gateway comprueba que el nodo esté en su manifiesto, traduce cada sensor a su `sensor_id` SQL y hace `POST /api/lecturas`.
3. La API valida identidad, revisión del manifiesto y rango, y guarda en `lecturas`.
4. La web consulta `/api/lecturas` y `/api/dispositivos` y muestra el estado del nodo.

## Recorrido de un cambio de configuración

1. El administrador cambia algo en la web (vincular nodo, sensores, estado, intervalo).
2. La API recalcula el manifiesto del gateway y su hash.
3. El gateway descarga `GET /api/gateway/v1/manifest`, lo guarda en NVS y responde `POST /manifest/ack`.
4. En el siguiente despertar del nodo, el gateway le entrega la cadencia y le pide lecturas.
5. La web muestra "Recibido por el gateway" cuando el hash confirmado coincide con el deseado.

## Documentos de esta carpeta

- [plataforma.md](plataforma.md): web, API, base de datos y despliegue.
- [integracion-gateway.md](integracion-gateway.md): contrato con el gateway, identidades y fallas frecuentes.
- [procedimientos.md](procedimientos.md): paso a paso para trabajar en local, probar, publicar, respaldar la base, revisar fallas, placas detectadas, reemplazar o borrar equipos y manejar secretos.

Referencias más detalladas: [API_GATEWAY_V1.md](../API_GATEWAY_V1.md) (contrato completo), [CONTEXTO_APLICACION.md](../CONTEXTO_APLICACION.md), [DESPLIEGUE_PUBLICO.md](../DESPLIEGUE_PUBLICO.md), [ALERTAS_CORREO.md](../ALERTAS_CORREO.md).
