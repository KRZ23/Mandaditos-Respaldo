-- ============================================================
-- 21 — CATEGORÍA Y MODALIDAD EN EL MODELO ESTRELLA (ciclo 23)
-- ============================================================
-- La categoría del encargo es justo el atributo que el modelo quiere cruzar:
-- qué se manda más, cuánto se paga por cada cosa, qué se cancela más seguido.
-- Sin esto vive solo en `orders` y no llega a ningún reporte.
--
-- `categoria_key` queda nullable: los hechos ya cargados no tienen categoría, y
-- una fila "SIN_CATEGORIA" mentiría diciendo que alguien la eligió.
--
-- La modalidad va como atributo degenerado (columna en el hecho, sin dimensión
-- propia): son dos valores fijos, una dimensión de dos filas solo agrega un
-- JOIN a cada consulta.
--
-- ⚠ `fn_sincronizar_pedido()` se reemplaza partiendo de la versión de
-- `13_dw_modelo_recojo.sql`, que es la vigente — NO de la de `03_triggers.sql`.
-- Copiar la vieja revertiría el ciclo 19 (montos derivados) en silencio.
-- ============================================================

-- ============================================================
-- 1. Dimensión de categorías
-- ============================================================

CREATE TABLE IF NOT EXISTS dim_categorias_encargo (
    categoria_key     SERIAL PRIMARY KEY,
    codigo_categoria  VARCHAR(20) UNIQUE NOT NULL,
    nombre_categoria  VARCHAR(50) NOT NULL,
    descripcion       TEXT
);

INSERT INTO dim_categorias_encargo (codigo_categoria, nombre_categoria, descripcion) VALUES
    ('ALIMENTOS',    'Alimentos',    'Comida preparada, mercado, encargos de restaurante'),
    ('ROPA',         'Ropa',         'Prendas, calzado, encargos de tienda de ropa'),
    ('DOCUMENTOS',   'Documentos',   'Sobres, trámites, papelería'),
    ('ELECTRONICOS', 'Electrónicos', 'Equipos y accesorios, encargos frágiles'),
    ('FARMACIA',     'Farmacia',     'Medicamentos y productos farmacéuticos'),
    ('OTROS',        'Otros',        'Lo que no entra en las demás categorías')
ON CONFLICT (codigo_categoria) DO NOTHING;

-- ============================================================
-- 2. Columnas nuevas en el hecho
-- ============================================================

ALTER TABLE fact_pedidos
    ADD COLUMN IF NOT EXISTS categoria_key     INTEGER REFERENCES dim_categorias_encargo(categoria_key),
    ADD COLUMN IF NOT EXISTS modalidad_entrega VARCHAR(20);

-- ============================================================
-- 3. fn_sincronizar_pedido — ahora también carga categoría y modalidad
-- ============================================================
-- Único cambio respecto de la versión de `13_dw_modelo_recojo.sql`: la
-- resolución de `v_categoria_key` y las dos columnas nuevas en el INSERT y en
-- el ON CONFLICT. Todo lo demás va idéntico.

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

    INSERT INTO fact_pedidos (
        usuario_key, tiempo_creacion_key, tiempo_asignacion_key, tiempo_entrega_key,
        ubicacion_origen_key, ubicacion_destino_key, estado_pedido_key, estado_pago_key,
        categoria_key, modalidad_entrega,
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
        v_categoria_key, NEW.delivery_mode,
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
-- 4. Reporte: qué se manda y cuánto se paga por cada cosa
-- ============================================================
-- Los pedidos sin categoría (anteriores al ciclo 23) quedan fuera a propósito:
-- agruparlos bajo un "sin categoría" que fue de todo no dice nada.

CREATE OR REPLACE VIEW v_categorias_populares AS
SELECT
    c.codigo_categoria,
    c.nombre_categoria,
    COUNT(*)                                                   AS total_pedidos,
    ROUND(AVG(f.tarifa_delivery), 2)                           AS tarifa_promedio,
    ROUND(AVG(f.tiempo_espera_asignacion_min), 1)              AS espera_promedio_min,
    COUNT(*) FILTER (WHERE f.fue_cancelado)                    AS cancelados,
    COUNT(*) FILTER (WHERE f.modalidad_entrega = 'AL_INMUEBLE') AS al_inmueble
FROM fact_pedidos f
JOIN dim_categorias_encargo c ON c.categoria_key = f.categoria_key
GROUP BY c.codigo_categoria, c.nombre_categoria
ORDER BY total_pedidos DESC;

-- RLS activada sin políticas = denegar todo al rol anon (mismo patrón
-- que las demás dimensiones).
ALTER TABLE dim_categorias_encargo ENABLE ROW LEVEL SECURITY;
