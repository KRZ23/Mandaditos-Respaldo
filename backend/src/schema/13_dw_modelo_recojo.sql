-- ============================================================
-- MANDADITOS SAC - Ciclo 19: el DW bajo el modelo de recojo
-- ============================================================
-- El esquema estrella no cambia de forma: cero dimensiones nuevas, cero
-- columnas nuevas en `fact_pedidos`, y `dim_estados_pedido` se renombra EN SU
-- SITIO (UPDATE, nunca DELETE + INSERT) para conservar `estado_key` y con él
-- toda la serie histórica del hecho.
--
-- Cuatro problemas que arregla:
--
--   1. `fact_pedidos.presupuesto_estimado` es NOT NULL y el trigger escribe
--      `COALESCE(NEW.estimated_budget, 0)`. Sin esto, todo pedido nuevo entra
--      con presupuesto 0 y las vistas reportan ceros como si fueran datos.
--   2. El trigger de pedido RECALCULA los montos con la fórmula vieja
--      hardcodeada (`(presupuesto + tarifa) * 0.15`). Si solo cambia el
--      backend, `payments` y `fact_pedidos` discrepan en cada pedido.
--   3. `tiempo_compra_min` mantiene su cálculo — el nombre es el que miente.
--   4. `tiene_foto_ticket` nunca se pobló: trigger y seed escriben el literal
--      `false`.
--
-- Principio de diseño: UNA SOLA FUENTE POR MÉTRICA. `fn_sincronizar_pedido`
-- deja de derivar montos financieros y solo copia la tarifa;
-- `fn_sincronizar_pago` —que ya se dispara con cada INSERT/UPDATE de
-- `payments`— pasa a escribir `monto_total`, `comision_plataforma` y
-- `ganancia_conductor` desde la fila de pago, que es la fuente real. El orden
-- lo permite: `POST /orders` inserta la orden (crea el hecho) y después el
-- pago (lo completa).

BEGIN;

-- ── 1. La columna obsoleta deja de ser obligatoria ──
ALTER TABLE fact_pedidos ALTER COLUMN presupuesto_estimado DROP NOT NULL;

COMMENT ON COLUMN fact_pedidos.presupuesto_estimado IS
  'OBSOLETA (ciclo 19). NULL en el modelo de recojo. Se conserva por el histórico anterior.';
COMMENT ON COLUMN fact_pedidos.costo_real_producto IS
  'OBSOLETA (ciclo 19). NULL en el modelo de recojo. Se conserva por el histórico anterior.';
COMMENT ON COLUMN fact_pedidos.tarifa_delivery IS
  'Ciclo 19: precio total del mandado; ingreso bruto de la operación.';
COMMENT ON COLUMN fact_pedidos.monto_total IS
  'Ciclo 19: igual a tarifa_delivery. Lo escribe fn_sincronizar_pago desde payments.total_amount.';
COMMENT ON COLUMN fact_pedidos.comision_plataforma IS
  'Ciclo 19: lo escribe fn_sincronizar_pago desde payments. Hoy 0 — la comisión se cobra fuera de la app (D1).';
COMMENT ON COLUMN fact_pedidos.ganancia_conductor IS
  'Ciclo 19: lo escribe fn_sincronizar_pago desde payments.driver_earnings.';
COMMENT ON COLUMN fact_pedidos.tiempo_compra_min IS
  'Ciclo 19: minutos de asignación a RECOJO del encargo. El nombre viene del modelo anterior.';
COMMENT ON COLUMN fact_pedidos.tiene_foto_ticket IS
  'Ciclo 19: pasa a significar "hay foto del encargo". Se poblaba con el literal false.';

-- ── 2. Dimensión de estados: solo la etiqueta visible ──
-- El renombrado del CÓDIGO (`PURCHASING` → `PICKED_UP`) va en
-- `15_rename_estados.sql`, que es atómico con el despliegue de la app.
-- UPDATE y no DELETE + INSERT: un INSERT nuevo generaría otro `estado_key` y
-- partiría la serie histórica en dos filas, ensuciando `v_resumen_diario`, que
-- agrupa por categoría.
UPDATE dim_estados_pedido
   SET nombre_estado = 'Recogido',
       descripcion   = 'El repartidor recogió el encargo en el punto de origen'
 WHERE codigo_estado = 'PURCHASING';

COMMIT;

-- ============================================================
-- 3. fn_sincronizar_pedido — deja de derivar montos
-- ============================================================
-- Cambios respecto de `03_triggers.sql`:
--   · `presupuesto_estimado` / `costo_real_producto` se copian tal cual (sin
--     COALESCE) para que queden NULL en el modelo nuevo.
--   · `monto_total` toma la tarifa; `comision_plataforma` y `ganancia_conductor`
--     entran NULL — los escribe fn_sincronizar_pago.
--   · `tiene_foto_ticket` sale de `receipt_image_url IS NOT NULL`.
--   · El ON CONFLICT deja de pisar comisión y ganancia (ahí estaba el
--     recálculo silencioso) y pasa a refrescar `tarifa_delivery`.

CREATE OR REPLACE FUNCTION fn_sincronizar_pedido()
RETURNS TRIGGER AS $$
DECLARE
    v_usuario_key INTEGER;
    v_tiempo_key INTEGER;
    v_ubicacion_origen_key INTEGER;
    v_ubicacion_destino_key INTEGER;
    v_estado_key INTEGER;
    v_estado_pago_key INTEGER;
    v_tiempo_asignacion_key INTEGER;
    v_tiempo_entrega_key INTEGER;
    v_conductor_id UUID;
    v_fecha_asignacion TIMESTAMP;
    v_fecha_entrega TIMESTAMP;
    v_pago_estado VARCHAR(20);
BEGIN
    SELECT usuario_key INTO v_usuario_key
    FROM dim_usuarios
    WHERE usuario_id = NEW.client_id;

    IF v_usuario_key IS NULL THEN
        INSERT INTO dim_usuarios (usuario_id, correo, nombres, apellidos, telefono, rol, fecha_registro)
        SELECT id, email, first_name, last_name, phone, role, created_at
        FROM users WHERE id = NEW.client_id
        RETURNING usuario_key INTO v_usuario_key;
    END IF;

    SELECT tiempo_key INTO v_tiempo_key
    FROM dim_tiempo
    WHERE fecha_completa = DATE(NEW.created_at);

    IF v_tiempo_key IS NULL THEN
        INSERT INTO dim_tiempo (fecha_completa, anio, mes, nombre_mes, dia_mes, dia_semana, nombre_dia, semana_anio, trimestre, es_finde, hora, minuto)
        VALUES (
            DATE(NEW.created_at),
            EXTRACT(YEAR FROM NEW.created_at),
            EXTRACT(MONTH FROM NEW.created_at),
            CASE EXTRACT(MONTH FROM NEW.created_at)
                WHEN 1 THEN 'Enero' WHEN 2 THEN 'Febrero' WHEN 3 THEN 'Marzo'
                WHEN 4 THEN 'Abril' WHEN 5 THEN 'Mayo' WHEN 6 THEN 'Junio'
                WHEN 7 THEN 'Julio' WHEN 8 THEN 'Agosto' WHEN 9 THEN 'Septiembre'
                WHEN 10 THEN 'Octubre' WHEN 11 THEN 'Noviembre' WHEN 12 THEN 'Diciembre'
            END,
            EXTRACT(DAY FROM NEW.created_at),
            EXTRACT(DOW FROM NEW.created_at) + 1,
            CASE EXTRACT(DOW FROM NEW.created_at)
                WHEN 0 THEN 'Domingo' WHEN 1 THEN 'Lunes' WHEN 2 THEN 'Martes'
                WHEN 3 THEN 'Miércoles' WHEN 4 THEN 'Jueves' WHEN 5 THEN 'Viernes'
                WHEN 6 THEN 'Sábado'
            END,
            EXTRACT(WEEK FROM NEW.created_at),
            EXTRACT(QUARTER FROM NEW.created_at),
            EXTRACT(DOW FROM NEW.created_at) IN (0, 6),
            EXTRACT(HOUR FROM NEW.created_at),
            EXTRACT(MINUTE FROM NEW.created_at)
        )
        RETURNING tiempo_key INTO v_tiempo_key;
    END IF;

    IF NEW.pickup_address IS NOT NULL THEN
        SELECT ubicacion_key INTO v_ubicacion_origen_key
        FROM dim_ubicaciones
        WHERE direccion_texto = NEW.pickup_address;

        IF v_ubicacion_origen_key IS NULL THEN
            INSERT INTO dim_ubicaciones (direccion_texto, tipo_ubicacion)
            VALUES (NEW.pickup_address, 'ORIGEN')
            RETURNING ubicacion_key INTO v_ubicacion_origen_key;
        END IF;
    END IF;

    IF NEW.delivery_address IS NOT NULL THEN
        SELECT ubicacion_key INTO v_ubicacion_destino_key
        FROM dim_ubicaciones
        WHERE direccion_texto = NEW.delivery_address;

        IF v_ubicacion_destino_key IS NULL THEN
            INSERT INTO dim_ubicaciones (direccion_texto, tipo_ubicacion)
            VALUES (NEW.delivery_address, 'DESTINO')
            RETURNING ubicacion_key INTO v_ubicacion_destino_key;
        END IF;
    END IF;

    SELECT estado_key INTO v_estado_key
    FROM dim_estados_pedido
    WHERE codigo_estado = NEW.status;

    IF v_estado_key IS NULL THEN
        INSERT INTO dim_estados_pedido (codigo_estado, nombre_estado, categoria, orden_flujo, descripcion)
        VALUES (
            NEW.status,
            CASE NEW.status
                WHEN 'PENDING_ASSIGNMENT' THEN 'Pendiente de Asignación'
                WHEN 'ASSIGNED' THEN 'Asignado'
                WHEN 'PURCHASING' THEN 'Recogido'
                WHEN 'PICKED_UP' THEN 'Recogido'
                WHEN 'IN_TRANSIT' THEN 'En Tránsito'
                WHEN 'DELIVERED' THEN 'Entregado'
                WHEN 'COMPLETED_CONFIRMED' THEN 'Completado y Confirmado'
                WHEN 'CANCELLED' THEN 'Cancelado'
                ELSE NEW.status
            END,
            CASE NEW.status
                WHEN 'PENDING_ASSIGNMENT' THEN 'PENDIENTE'
                WHEN 'ASSIGNED' THEN 'EN_PROCESO'
                WHEN 'PURCHASING' THEN 'EN_PROCESO'
                WHEN 'PICKED_UP' THEN 'EN_PROCESO'
                WHEN 'IN_TRANSIT' THEN 'EN_PROCESO'
                WHEN 'DELIVERED' THEN 'COMPLETADO'
                WHEN 'COMPLETED_CONFIRMED' THEN 'COMPLETADO'
                WHEN 'CANCELLED' THEN 'CANCELADO'
                ELSE 'DESCONOCIDO'
            END,
            CASE NEW.status
                WHEN 'PENDING_ASSIGNMENT' THEN 1
                WHEN 'ASSIGNED' THEN 2
                WHEN 'PURCHASING' THEN 3
                WHEN 'PICKED_UP' THEN 3
                WHEN 'IN_TRANSIT' THEN 4
                WHEN 'DELIVERED' THEN 5
                WHEN 'COMPLETED_CONFIRMED' THEN 6
                WHEN 'CANCELLED' THEN 7
                ELSE 99
            END,
            NULL
        )
        RETURNING estado_key INTO v_estado_key;
    END IF;

    SELECT driver_id, assigned_at, delivered_at, status
    INTO v_conductor_id, v_fecha_asignacion, v_fecha_entrega, v_pago_estado
    FROM deliveries
    WHERE order_id = NEW.id
    LIMIT 1;

    IF v_pago_estado IS NOT NULL THEN
        SELECT pago_estado_key INTO v_estado_pago_key
        FROM dim_estados_pago
        WHERE codigo_estado = v_pago_estado;
    END IF;

    IF v_fecha_asignacion IS NOT NULL THEN
        SELECT tiempo_key INTO v_tiempo_asignacion_key
        FROM dim_tiempo
        WHERE fecha_completa = DATE(v_fecha_asignacion);
    END IF;

    IF v_fecha_entrega IS NOT NULL THEN
        SELECT tiempo_key INTO v_tiempo_entrega_key
        FROM dim_tiempo
        WHERE fecha_completa = DATE(v_fecha_entrega);
    END IF;

    INSERT INTO fact_pedidos (
        usuario_key, tiempo_creacion_key, tiempo_asignacion_key, tiempo_entrega_key,
        ubicacion_origen_key, ubicacion_destino_key, estado_pedido_key, estado_pago_key,
        pedido_id_original, conductor_id_original,
        presupuesto_estimado, costo_real_producto, tarifa_delivery, monto_total,
        comision_plataforma, ganancia_conductor,
        tiempo_espera_asignacion_min, tiempo_compra_min, tiempo_entrega_min, tiempo_total_min,
        es_express, fue_cancelado, tiene_foto_ticket,
        fecha_actualizacion
    )
    VALUES (
        v_usuario_key, v_tiempo_key, v_tiempo_asignacion_key, v_tiempo_entrega_key,
        v_ubicacion_origen_key, v_ubicacion_destino_key, v_estado_key, v_estado_pago_key,
        NEW.id, v_conductor_id,
        -- Ciclo 19: sin COALESCE — quedan NULL, no 0.
        NEW.estimated_budget, NEW.actual_product_cost,
        COALESCE(NEW.delivery_fee, 0),
        COALESCE(NEW.delivery_fee, 0),
        -- Los escribe fn_sincronizar_pago desde `payments`: una sola fuente.
        NULL, NULL,
        CASE WHEN v_fecha_asignacion IS NOT NULL
             THEN EXTRACT(EPOCH FROM (v_fecha_asignacion - NEW.created_at)) / 60
             ELSE NULL END,
        CASE WHEN v_fecha_asignacion IS NOT NULL AND v_fecha_entrega IS NOT NULL
             THEN EXTRACT(EPOCH FROM (v_fecha_entrega - v_fecha_asignacion)) / 60
             ELSE NULL END,
        CASE WHEN v_fecha_entrega IS NOT NULL
             THEN EXTRACT(EPOCH FROM (v_fecha_entrega - v_fecha_asignacion)) / 60
             ELSE NULL END,
        CASE WHEN v_fecha_entrega IS NOT NULL
             THEN EXTRACT(EPOCH FROM (v_fecha_entrega - NEW.created_at)) / 60
             ELSE NULL END,
        false,
        NEW.status = 'CANCELLED',
        NEW.receipt_image_url IS NOT NULL,
        now()
    )
    ON CONFLICT (pedido_id_original)
    DO UPDATE SET
        estado_pedido_key = EXCLUDED.estado_pedido_key,
        estado_pago_key = EXCLUDED.estado_pago_key,
        ubicacion_origen_key = EXCLUDED.ubicacion_origen_key,
        ubicacion_destino_key = EXCLUDED.ubicacion_destino_key,
        costo_real_producto = EXCLUDED.costo_real_producto,
        -- La tarifa es negociable mientras el pedido espera repartidor.
        tarifa_delivery = EXCLUDED.tarifa_delivery,
        monto_total = EXCLUDED.monto_total,
        -- comision_plataforma / ganancia_conductor NO se tocan acá: son de
        -- fn_sincronizar_pago. Pisarlos era el recálculo silencioso.
        tiene_foto_ticket = EXCLUDED.tiene_foto_ticket,
        fue_cancelado = EXCLUDED.fue_cancelado,
        fecha_actualizacion = now();

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 4. fn_sincronizar_pago — única fuente de los montos financieros
-- ============================================================

CREATE OR REPLACE FUNCTION fn_sincronizar_pago()
RETURNS TRIGGER AS $$
DECLARE
    v_estado_pago_key INTEGER;
BEGIN
    SELECT pago_estado_key INTO v_estado_pago_key
    FROM dim_estados_pago
    WHERE codigo_estado = NEW.status;

    IF v_estado_pago_key IS NULL THEN
        INSERT INTO dim_estados_pago (codigo_estado, nombre_estado, categoria, descripcion)
        VALUES (
            NEW.status,
            CASE NEW.status
                WHEN 'PENDING' THEN 'Pendiente'
                WHEN 'PAID' THEN 'Pagado'
                WHEN 'VOIDED' THEN 'Anulado'
                WHEN 'FAILED' THEN 'Fallido'
                -- Códigos del modelo Stripe, previos al ciclo 22.
                WHEN 'AUTHORIZED' THEN 'Autorizado'
                WHEN 'CAPTURED' THEN 'Capturado'
                WHEN 'REFUNDED' THEN 'Reembolsado'
                ELSE NEW.status
            END,
            CASE NEW.status
                WHEN 'PENDING' THEN 'PENDIENTE'
                WHEN 'PAID' THEN 'PROCESADO'
                WHEN 'VOIDED' THEN 'RECHAZADO'
                WHEN 'FAILED' THEN 'RECHAZADO'
                WHEN 'AUTHORIZED' THEN 'PENDIENTE'
                WHEN 'CAPTURED' THEN 'PROCESADO'
                WHEN 'REFUNDED' THEN 'RECHAZADO'
                ELSE 'DESCONOCIDO'
            END,
            NULL
        )
        RETURNING pago_estado_key INTO v_estado_pago_key;
    END IF;

    -- Ciclo 19: los montos vienen de `payments`, que es donde los escribe
    -- `priceOrder()` en el backend. Antes el hecho los recalculaba por su
    -- cuenta con una fórmula que ni siquiera cuadraba
    -- (comisión + ganancia ≠ total).
    UPDATE fact_pedidos
    SET
        estado_pago_key = v_estado_pago_key,
        monto_total = COALESCE(NEW.total_amount, monto_total),
        comision_plataforma = NEW.platform_commission,
        ganancia_conductor = NEW.driver_earnings,
        fecha_actualizacion = now()
    WHERE pedido_id_original = NEW.order_id;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 5. v_resumen_diario — métrica de ingresos que no depende del presupuesto
-- ============================================================
-- `total_presupuesto` y `total_costo_real` quedan NULL para los pedidos del
-- modelo de recojo; sin esta columna el resumen diario pierde el ingreso.
-- La columna va al final porque CREATE OR REPLACE VIEW no permite reordenar
-- ni quitar columnas existentes, solo agregar al final.

CREATE OR REPLACE VIEW v_resumen_diario AS
SELECT
    t.fecha_completa,
    t.nombre_dia,
    t.nombre_mes,
    t.anio,
    t.trimestre,
    t.es_finde,
    
    -- Conteo de pedidos
    COUNT(*) AS total_pedidos,
    COUNT(*) FILTER (WHERE e.categoria = 'PENDIENTE') AS pedidos_pendientes,
    COUNT(*) FILTER (WHERE e.categoria = 'EN_PROCESO') AS pedidos_en_proceso,
    COUNT(*) FILTER (WHERE e.categoria = 'COMPLETADO') AS pedidos_completados,
    COUNT(*) FILTER (WHERE e.categoria = 'CANCELADO') AS pedidos_cancelados,
    
    -- Métricas financieras
    SUM(p.presupuesto_estimado) AS total_presupuesto,
    SUM(p.costo_real_producto) AS total_costo_real,
    SUM(p.monto_total) AS total_ventas,
    SUM(p.comision_plataforma) AS total_comisiones,
    SUM(p.ganancia_conductor) AS total_ganancias_conductores,
    
    -- Promedios
    AVG(p.monto_total) AS promedio_venta,
    AVG(p.tiempo_total_min) AS promedio_tiempo_entrega,
    
    -- Tasa de éxito
    ROUND(
        (COUNT(*) FILTER (WHERE e.categoria = 'COMPLETADO')::DECIMAL / 
         NULLIF(COUNT(*), 0)) * 100, 2
    ) AS tasa_exito_porcentaje,

    -- Ciclo 19: `total_presupuesto` y `total_costo_real` quedan NULL para los
    -- pedidos del modelo de recojo. La métrica viva de ingresos es esta.
    -- Va al final: CREATE OR REPLACE VIEW solo admite columnas nuevas al final.
    SUM(p.tarifa_delivery) AS total_tarifas

FROM fact_pedidos p
JOIN dim_tiempo t ON p.tiempo_creacion_key = t.tiempo_key
JOIN dim_estados_pedido e ON p.estado_pedido_key = e.estado_key
GROUP BY
    t.fecha_completa, t.nombre_dia, t.nombre_mes, t.anio,
    t.trimestre, t.es_finde
ORDER BY t.fecha_completa DESC;
