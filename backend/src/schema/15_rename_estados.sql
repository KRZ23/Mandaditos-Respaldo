-- ============================================================
-- MANDADITOS SAC - Ciclo 19 / D4: rename de estados
-- ============================================================
--   orders.status:      PURCHASING        → PICKED_UP
--   deliveries.status:  ARRIVED_TO_STORE  → ARRIVED_TO_PICKUP
--
-- Los nombres venían del modelo "compra por mí". Bajo el modelo de recojo,
-- `PURCHASING` significa "el repartidor recogió el encargo": el código miente
-- sobre lo que representa, y el informe documenta los estados literalmente.
--
-- No hay CHECK que migrar: `orders.status` es VARCHAR(30) y `deliveries.status`
-- VARCHAR(20), ambos sin restricción (`00_oltp_base.sql:29,64`).
--
-- ────────────────────────────────────────────────────────────
-- ORDEN DE APLICACIÓN — importante, leer antes de ejecutar
-- ────────────────────────────────────────────────────────────
-- Este script y el despliegue de backend + app tienen que ir juntos, en este
-- orden:
--
--   1. Ejecutar este script (renombra los datos y la dimensión).
--   2. Desplegar el backend nuevo, que ya escribe los códigos nuevos.
--   3. Repartir el build de la app.
--
-- Si el orden se invierte, pasan dos cosas malas:
--
--   · Un backend nuevo contra una dimensión sin renombrar hace que
--     `fn_sincronizar_pedido` INSERTE `PICKED_UP` como fila aparte: la serie
--     histórica de `fact_pedidos` queda partida en dos `estado_key`.
--   · Un cliente viejo recibe `PICKED_UP`, no lo encuentra en su
--     `STATUS_ORDER`, y deja la barra de progreso congelada — el mismo bug que
--     documentó `plan/07-websocket-tracking.md`.
--
-- Como la app se distribuye por dev-client, conviene correr esto antes de
-- repartir el build.

BEGIN;

-- ── Dimensión: renombrar EN SU SITIO ──
-- UPDATE, nunca DELETE + INSERT: conserva `estado_key` y con él todas las filas
-- históricas de `fact_pedidos` que ya apuntan a él.
UPDATE dim_estados_pedido
   SET codigo_estado = 'PICKED_UP',
       nombre_estado = 'Recogido',
       descripcion   = 'El repartidor recogió el encargo en el punto de origen'
 WHERE codigo_estado = 'PURCHASING';

-- ── Datos operacionales ──
UPDATE orders     SET status = 'PICKED_UP'         WHERE status = 'PURCHASING';
UPDATE deliveries SET status = 'ARRIVED_TO_PICKUP' WHERE status = 'ARRIVED_TO_STORE';

COMMIT;

-- Verificación:
--   SELECT codigo_estado, nombre_estado, estado_key FROM dim_estados_pedido ORDER BY orden_flujo;
--     → una sola fila con PICKED_UP, ninguna con PURCHASING, ninguna con categoría DESCONOCIDO.
--   SELECT count(*) FROM orders WHERE status = 'PURCHASING';                → 0
--   SELECT count(*) FROM deliveries WHERE status = 'ARRIVED_TO_STORE';      → 0
