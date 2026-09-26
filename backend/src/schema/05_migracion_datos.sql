-- ============================================================
-- SCRIPT DE MIGRACIÓN: CARGA INICIAL DE DATOS
-- ============================================================
-- Este script carga los datos existentes del OLTP al Data Warehouse.
-- Ejecutar después de crear el esquema de dimensiones y hechos.
-- ============================================================

-- ============================================================
-- 1. CARGAR DIMENSIÓN DE TIEMPO (próximos 5 años)
-- ============================================================
DO $$
DECLARE
    v_fecha DATE := '2024-01-01';
    v_fecha_fin DATE := '2029-12-31';
BEGIN
    WHILE v_fecha <= v_fecha_fin LOOP
        INSERT INTO dim_tiempo (
            fecha_completa, anio, mes, nombre_mes, dia_mes,
            dia_semana, nombre_dia, semana_anio, trimestre, es_finde
        )
        VALUES (
            v_fecha,
            EXTRACT(YEAR FROM v_fecha),
            EXTRACT(MONTH FROM v_fecha),
            CASE EXTRACT(MONTH FROM v_fecha)
                WHEN 1 THEN 'Enero' WHEN 2 THEN 'Febrero' WHEN 3 THEN 'Marzo'
                WHEN 4 THEN 'Abril' WHEN 5 THEN 'Mayo' WHEN 6 THEN 'Junio'
                WHEN 7 THEN 'Julio' WHEN 8 THEN 'Agosto' WHEN 9 THEN 'Septiembre'
                WHEN 10 THEN 'Octubre' WHEN 11 THEN 'Noviembre' WHEN 12 THEN 'Diciembre'
            END,
            EXTRACT(DAY FROM v_fecha),
            EXTRACT(DOW FROM v_fecha) + 1,
            CASE EXTRACT(DOW FROM v_fecha)
                WHEN 0 THEN 'Domingo' WHEN 1 THEN 'Lunes' WHEN 2 THEN 'Martes'
                WHEN 3 THEN 'Miércoles' WHEN 4 THEN 'Jueves' WHEN 5 THEN 'Viernes'
                WHEN 6 THEN 'Sábado'
            END,
            EXTRACT(WEEK FROM v_fecha),
            EXTRACT(QUARTER FROM v_fecha),
            EXTRACT(DOW FROM v_fecha) IN (0, 6)
        );
        v_fecha := v_fecha + INTERVAL '1 day';
    END LOOP;
END $$;

-- ============================================================
-- 2. CARGAR DIMENSIÓN DE ESTADOS DE PEDIDO
-- ============================================================
INSERT INTO dim_estados_pedido (codigo_estado, nombre_estado, categoria, orden_flujo, descripcion)
VALUES
    ('PENDING_ASSIGNMENT', 'Pendiente de Asignación', 'PENDIENTE', 1, 'El cliente creó el pedido, esperando que un conductor lo tome'),
    ('ASSIGNED', 'Asignado', 'EN_PROCESO', 2, 'Un conductor aceptó el pedido'),
    ('PURCHASING', 'Recogido', 'EN_PROCESO', 3, 'El repartidor recogió el encargo en el punto de origen'),
    ('IN_TRANSIT', 'En Tránsito', 'EN_PROCESO', 4, 'El repartidor va hacia la dirección de entrega'),
    ('DELIVERED', 'Entregado', 'COMPLETADO', 5, 'El encargo fue entregado al cliente'),
    ('COMPLETED_CONFIRMED', 'Completado y Confirmado', 'COMPLETADO', 6, 'El cliente confirmó la recepción del encargo'),
    ('CANCELLED', 'Cancelado', 'CANCELADO', 7, 'El pedido fue cancelado')
ON CONFLICT (codigo_estado) DO NOTHING;

-- ============================================================
-- 3. CARGAR DIMENSIÓN DE ESTADOS DE PAGO
-- ============================================================
-- Ciclo 22: los tres primeros son los códigos vigentes. Los de Stripe
-- (AUTHORIZED / CAPTURED / REFUNDED) se conservan porque `fact_pedidos` los
-- referencia por clave en las filas anteriores a `17_estados_pago_reales.sql`;
-- borrarlos partiría la serie histórica.
INSERT INTO dim_estados_pago (codigo_estado, nombre_estado, categoria, descripcion)
VALUES
    ('PENDING', 'Pendiente', 'PENDIENTE', 'El mandado existe y todavía no se pagó'),
    ('PAID', 'Pagado', 'PROCESADO', 'El cliente pagó: en mano al entregar, o por pasarela'),
    ('VOIDED', 'Anulado', 'RECHAZADO', 'El mandado se canceló sin que hubiera cobro'),
    ('FAILED', 'Fallido', 'RECHAZADO', 'El pago falló o fue rechazado'),
    ('AUTHORIZED', 'Autorizado', 'PENDIENTE', 'Histórico — modelo Stripe, previo al ciclo 22'),
    ('CAPTURED', 'Capturado', 'PROCESADO', 'Histórico — modelo Stripe, previo al ciclo 22'),
    ('REFUNDED', 'Reembolsado', 'RECHAZADO', 'Histórico — modelo Stripe, previo al ciclo 22')
ON CONFLICT (codigo_estado) DO NOTHING;

-- ============================================================
-- 4. CARGAR DIMENSIÓN DE USUARIOS EXISTENTES
-- ============================================================
INSERT INTO dim_usuarios (usuario_id, correo, nombres, apellidos, telefono, rol, fecha_registro)
SELECT
    id,
    email,
    first_name,
    last_name,
    phone,
    role,
    created_at
FROM users
ON CONFLICT (usuario_id) DO UPDATE SET
    correo = EXCLUDED.correo,
    nombres = EXCLUDED.nombres,
    apellidos = EXCLUDED.apellidos,
    telefono = EXCLUDED.telefono,
    rol = EXCLUDED.rol,
    fecha_carga = now();

-- ============================================================
-- 5. CARGAR DIMENSIÓN DE UBICACIONES EXISTENTES
-- ============================================================
-- Insertar ubicaciones únicas de las órdenes existentes
INSERT INTO dim_ubicaciones (direccion_texto, tipo_ubicacion)
SELECT DISTINCT pickup_address, 'ORIGEN'
FROM orders
WHERE pickup_address IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO dim_ubicaciones (direccion_texto, tipo_ubicacion)
SELECT DISTINCT delivery_address, 'DESTINO'
FROM orders
WHERE delivery_address IS NOT NULL
ON CONFLICT DO NOTHING;

-- ============================================================
-- 6. CARGAR TABLA DE HECHOS (Pedidos existentes)
-- ============================================================
-- Inserta datos usando los valores calculados de las tablas OLTP
-- ON CONFLICT evita duplicados si ya existe el pedido_id_original

DO $$
DECLARE
    v_pedido RECORD;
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
    v_monto_total DECIMAL(10,2);
    v_comision DECIMAL(10,2);
BEGIN
    FOR v_pedido IN SELECT * FROM orders LOOP
        -- Obtener usuario_key
        SELECT usuario_key INTO v_usuario_key
        FROM dim_usuarios
        WHERE usuario_id = v_pedido.client_id;
        
        -- Obtener tiempo_key
        SELECT tiempo_key INTO v_tiempo_key
        FROM dim_tiempo
        WHERE fecha_completa = DATE(v_pedido.created_at);
        
        -- Obtener ubicaciones
        SELECT ubicacion_key INTO v_ubicacion_origen_key
        FROM dim_ubicaciones
        WHERE direccion_texto = v_pedido.pickup_address;
        
        SELECT ubicacion_key INTO v_ubicacion_destino_key
        FROM dim_ubicaciones
        WHERE direccion_texto = v_pedido.delivery_address;
        
        -- Obtener estado
        SELECT estado_key INTO v_estado_key
        FROM dim_estados_pedido
        WHERE codigo_estado = v_pedido.status;
        
        -- Obtener información de entrega
        SELECT driver_id, assigned_at, delivered_at, status
        INTO v_conductor_id, v_fecha_asignacion, v_fecha_entrega, v_pago_estado
        FROM deliveries
        WHERE order_id = v_pedido.id
        LIMIT 1;
        
        -- Obtener estado de pago
        v_estado_pago_key := NULL;
        IF v_pago_estado IS NOT NULL THEN
            SELECT pago_estado_key INTO v_estado_pago_key
            FROM dim_estados_pago
            WHERE codigo_estado = v_pago_estado;
        END IF;
        
        -- Obtener tiempos
        v_tiempo_asignacion_key := NULL;
        v_tiempo_entrega_key := NULL;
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
        
        -- Ciclo 19: la tarifa ES el precio total; la comisión se cobra fuera
        -- de la app (D1). Los montos definitivos los pisa fn_sincronizar_pago
        -- desde `payments` — esto es solo el valor de carga inicial.
        v_monto_total := COALESCE(v_pedido.delivery_fee, 0);
        v_comision := 0;
        
        -- Insertar el hecho con ON CONFLICT para evitar duplicados
        INSERT INTO fact_pedidos (
            usuario_key, tiempo_creacion_key, tiempo_asignacion_key, tiempo_entrega_key,
            ubicacion_origen_key, ubicacion_destino_key, estado_pedido_key, estado_pago_key,
            pedido_id_original, conductor_id_original,
            presupuesto_estimado, costo_real_producto, tarifa_delivery, monto_total,
            comision_plataforma, ganancia_conductor,
            tiempo_espera_asignacion_min, tiempo_compra_min, tiempo_entrega_min, tiempo_total_min,
            es_express, fue_cancelado, tiene_foto_ticket
        )
        VALUES (
            v_usuario_key,
            v_tiempo_key,
            v_tiempo_asignacion_key,
            v_tiempo_entrega_key,
            v_ubicacion_origen_key,
            v_ubicacion_destino_key,
            v_estado_key,
            v_estado_pago_key,
            v_pedido.id,
            v_conductor_id,
            -- REPARACIÓN 2026-08-18 (ciclo 44). `fact_pedidos.presupuesto_estimado`
            -- nace NOT NULL en el 02 y no se relaja hasta el 13, así que este
            -- INSERT solo funcionaba mientras el pedido semilla del 00 traía
            -- presupuesto. El ciclo 19 lo dejó en NULL —el repartidor ya no
            -- compra— y con eso este archivo dejó de poder correr sobre una base
            -- limpia: la secuencia entera se rompía acá, en el quinto paso.
            --
            -- COALESCE a 0 y no DROP NOT NULL antes de tiempo: mover la relajación
            -- al 02 reescribiría el diseño original, y lo que había en un pedido
            -- sin presupuesto era exactamente eso, cero. Los montos definitivos los
            -- pisa `fn_sincronizar_pago` desde `payments`, así que este valor es de
            -- carga inicial y nada lo lee entre medias.
            COALESCE(v_pedido.estimated_budget, 0),
            COALESCE(v_pedido.actual_product_cost, 0),
            COALESCE(v_pedido.delivery_fee, 0),
            v_monto_total,
            v_comision,
            COALESCE(v_pedido.delivery_fee, 0),
            CASE WHEN v_fecha_asignacion IS NOT NULL
                 THEN EXTRACT(EPOCH FROM (v_fecha_asignacion - v_pedido.created_at)) / 60
                 ELSE NULL END,
            CASE WHEN v_fecha_asignacion IS NOT NULL AND v_fecha_entrega IS NOT NULL
                 THEN EXTRACT(EPOCH FROM (v_fecha_entrega - v_fecha_asignacion)) / 60
                 ELSE NULL END,
            CASE WHEN v_fecha_entrega IS NOT NULL AND v_fecha_asignacion IS NOT NULL
                 THEN EXTRACT(EPOCH FROM (v_fecha_entrega - v_fecha_asignacion)) / 60
                 ELSE NULL END,
            CASE WHEN v_fecha_entrega IS NOT NULL
                 THEN EXTRACT(EPOCH FROM (v_fecha_entrega - v_pedido.created_at)) / 60
                 ELSE NULL END,
            false,
            v_pedido.status = 'CANCELLED',
            v_pedido.receipt_image_url IS NOT NULL
        )
        ON CONFLICT (pedido_id_original) DO NOTHING;
    END LOOP;
END $$;

-- ============================================================
-- VERIFICACIÓN: Mostrar estadísticas de carga
-- ============================================================
SELECT '=== DIMENSIONES CARGADAS ===' AS informacion;
SELECT 'dim_usuarios' AS tabla, COUNT(*) AS registros FROM dim_usuarios
UNION ALL
SELECT 'dim_tiempo', COUNT(*) FROM dim_tiempo
UNION ALL
SELECT 'dim_ubicaciones', COUNT(*) FROM dim_ubicaciones
UNION ALL
SELECT 'dim_estados_pedido', COUNT(*) FROM dim_estados_pedido
UNION ALL
SELECT 'dim_estados_pago', COUNT(*) FROM dim_estados_pago;

SELECT '=== HECHOS CARGADOS ===' AS informacion;
SELECT COUNT(*) AS total_pedidos_cargados FROM fact_pedidos;
