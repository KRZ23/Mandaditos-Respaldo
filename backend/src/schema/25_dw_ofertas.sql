-- ============================================================
-- 25 — EL ALMACÉN SABE CÓMO SE NEGOCIÓ CADA MANDADO (ciclo 27)
-- ============================================================
-- El hecho guardaba `tarifa_delivery`, que ahora es el precio ACORDADO. Lo que
-- no guardaba es cómo se llegó a él: cuánta gente compitió, si el repartidor
-- aceptó lo publicado o pidió más, y cuánto tardó en aparecer la primera oferta.
--
-- Sin eso no hay forma de responder si la subasta mejoró o empeoró la
-- asignación, que es exactamente lo que este ciclo hay que poder evaluar.
--
-- Todos son atributos degenerados, como `modalidad_entrega` y `es_para_tercero`:
-- una dimensión de dos valores solo agregaría un JOIN.
--
-- El trigger parte de la versión de `23_dw_destinatario.sql`, que es la vigente
-- (verificado con `pg_get_functiondef` antes de escribir esto). Partir de
-- `21_dw_categorias.sql` revertiría el ciclo 26.
-- ============================================================

ALTER TABLE fact_pedidos
    ADD COLUMN IF NOT EXISTS ofertas_recibidas       INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS precio_publicado        DECIMAL(10,2),
    ADD COLUMN IF NOT EXISTS fue_contraoferta        BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS segundos_primera_oferta INTEGER;

COMMENT ON COLUMN fact_pedidos.ofertas_recibidas IS
    'Repartidores distintos que ofertaron. No cuenta el regateo: quien baja su precio tres veces sigue siendo uno compitiendo.';
COMMENT ON COLUMN fact_pedidos.precio_publicado IS
    'Lo que el cliente pidió pagar. `tarifa_delivery` es lo que terminó pagando.';
COMMENT ON COLUMN fact_pedidos.fue_contraoferta IS
    'La oferta aceptada pedía algo distinto de lo publicado.';

-- ============================================================
-- TRIGGER: la foto se toma cuando el pedido cambia de estado
-- ============================================================
-- Las ofertas se insertan en `order_bids`, que no dispara este trigger. La
-- carga ocurre en el siguiente UPDATE de `orders` — que en la práctica es el
-- que importa: aceptar una oferta pone `ASSIGNED`, y cancelar pone `CANCELLED`
-- antes de borrar. En los dos casos las ofertas todavía están ahí.
--
-- Un mandado que nunca se acepta ni se cancela queda con `ofertas_recibidas` en
-- 0 aunque las haya recibido. No se resuelve con otro trigger sobre
-- `order_bids`: sería escribir en el hecho desde dos sitios, y el orden entre
-- ellos no está garantizado.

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
    v_categoria_key INTEGER;
    v_conductor_id UUID;
    v_fecha_asignacion TIMESTAMP;
    v_fecha_entrega TIMESTAMP;
    v_pago_estado VARCHAR(20);
    -- Ciclo 27
    v_ofertas INTEGER;
    v_primera_oferta TIMESTAMP;
    v_precio_publicado DECIMAL(10,2);
    v_contraoferta BOOLEAN;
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

    -- Ciclo 23. Sin categoría el pedido entra igual: la columna queda NULL, que
    -- es la verdad (nadie eligió nada), y no una categoría de relleno.
    IF NEW.item_category IS NOT NULL THEN
        SELECT categoria_key INTO v_categoria_key
        FROM dim_categorias_encargo
        WHERE codigo_categoria = NEW.item_category;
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

    -- ── Ciclo 27: cómo se negoció ──
    -- Repartidores DISTINTOS, no filas: quien baja su precio tres veces deja
    -- tres filas (la anterior queda WITHDRAWN) y sigue siendo uno compitiendo.
    SELECT count(DISTINCT driver_id), min(created_at)
      INTO v_ofertas, v_primera_oferta
      FROM order_bids
     WHERE order_id = NEW.id;

    -- De la oferta aceptada sale lo que el cliente pedía pagar y si hubo
    -- regateo. Mientras nadie acepte, el precio publicado es el vigente.
    SELECT published_fee, amount <> published_fee
      INTO v_precio_publicado, v_contraoferta
      FROM order_bids
     WHERE order_id = NEW.id AND status = 'ACCEPTED'
     LIMIT 1;

    INSERT INTO fact_pedidos (
        usuario_key, tiempo_creacion_key, tiempo_asignacion_key, tiempo_entrega_key,
        ubicacion_origen_key, ubicacion_destino_key, estado_pedido_key, estado_pago_key,
        categoria_key, modalidad_entrega, es_para_tercero,
        ofertas_recibidas, precio_publicado, fue_contraoferta, segundos_primera_oferta,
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
        v_categoria_key, NEW.delivery_mode, NEW.recipient_type = 'OTHER',
        COALESCE(v_ofertas, 0),
        COALESCE(v_precio_publicado, NEW.delivery_fee),
        COALESCE(v_contraoferta, false),
        CASE WHEN v_primera_oferta IS NOT NULL
             THEN EXTRACT(EPOCH FROM (v_primera_oferta - NEW.created_at))
             ELSE NULL END,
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
        -- El cliente puede corregir los detalles mientras el pedido espera.
        categoria_key = EXCLUDED.categoria_key,
        modalidad_entrega = EXCLUDED.modalidad_entrega,
        es_para_tercero = EXCLUDED.es_para_tercero,
        -- Las ofertas siguen llegando mientras el pedido espera; el número final
        -- es el del momento en que se asigna o se cancela.
        ofertas_recibidas = EXCLUDED.ofertas_recibidas,
        precio_publicado = EXCLUDED.precio_publicado,
        fue_contraoferta = EXCLUDED.fue_contraoferta,
        -- La primera oferta ocurre una sola vez: si ya se registró, no se pisa
        -- con el recálculo de un UPDATE posterior.
        segundos_primera_oferta =
            COALESCE(fact_pedidos.segundos_primera_oferta, EXCLUDED.segundos_primera_oferta),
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
-- VISTA: cómo se está negociando
-- ============================================================
-- Las tres preguntas que decide este ciclo: si aparece competencia, cuánto
-- cuesta esa competencia y cuánto se tarda en tener a alguien.

CREATE OR REPLACE VIEW v_ofertas_resumen AS
SELECT
    t.anio,
    t.mes,
    t.nombre_mes,
    count(*)                                             AS pedidos,
    count(*) FILTER (WHERE f.ofertas_recibidas > 0)      AS con_ofertas,
    round(avg(f.ofertas_recibidas), 2)                   AS ofertas_promedio,
    count(*) FILTER (WHERE f.ofertas_recibidas > 1)      AS con_competencia,
    count(*) FILTER (WHERE f.fue_contraoferta)           AS con_contraoferta,
    -- Lo que el regateo le costó (o le ahorró) al cliente.
    round(avg(f.tarifa_delivery - f.precio_publicado)
          FILTER (WHERE f.precio_publicado IS NOT NULL), 2) AS prima_promedio,
    round(avg(f.segundos_primera_oferta), 0)             AS segundos_primera_oferta,
    round(avg(f.tiempo_espera_asignacion_min), 2)        AS minutos_hasta_asignar
FROM fact_pedidos f
JOIN dim_tiempo t ON t.tiempo_key = f.tiempo_creacion_key
GROUP BY t.anio, t.mes, t.nombre_mes
ORDER BY t.anio DESC, t.mes DESC;

COMMENT ON VIEW v_ofertas_resumen IS
    'Ciclo 27: competencia por mandado, prima pagada sobre el precio publicado y cuánto tarda la primera oferta.';
