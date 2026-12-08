# Intervalo de lectura y comandos de configuración

El intervalo de lectura se configura manualmente en la interfaz de la red. Monitorin no envía órdenes para cambiarlo.

El nodo o gateway reporta el intervalo vigente en la telemetría. Monitorin conserva ese dato para mostrarlo y calcular la falta de comunicación (dos intervalos reportados; si no hay uno válido, se usa el valor predeterminado documentado por la API). El manifiesto puede incluir el intervalo informado como referencia de configuración.

La ruta de creación de comandos responde `410 Gone` a `CONFIGURAR_NODO` y no crea registros nuevos. Al iniciar, la migración cancela órdenes `CONFIGURAR_NODO` antiguas que aún estén pendientes; el endpoint de cola también las cancela antes de entregar órdenes. Así no se retransmiten después del cambio. Las confirmaciones/consultas históricas permanecen para auditoría, y el resto de funciones de gateway —telemetría, presencia, asignaciones y manifiesto— sigue operativo.

La API detallada y los campos de telemetría se describen en [API_GATEWAY_V1.md](API_GATEWAY_V1.md).