-- ============================================================
-- FUNCIONES Y TRIGGERS PARA SINCRONIZACIÓN OLTP → DW
-- ============================================================
-- Estos triggers se ejecutan automáticamente cuando se
-- insertan o actualizan datos en las tablas operacionales.
-- ============================================================

-- ============================================================
-- FUNCIÓN: Sincronizar usuario cuando se crea o actualiza
-- ============================================================
CREATE OR REPLACE FUNCTION fn_sincronizar_usuario()
RETURNS TRIGGER AS $$
BEGIN
    -- Insertar o actualizar en dim_usuarios
    INSERT INTO dim_usuarios (usuario_id, correo, nombres, apellidos, telefono, rol, fecha_registro)
    VALUES (NEW.id, NEW.email, NEW.first_name, NEW.last_name, NEW.phone, NEW.role, NEW.created_at)
    ON CONFLICT (usuario_id)
    DO UPDATE SET
        correo = EXCLUDED.correo,
        nombres = EXCLUDED.nombres,
        apellidos = EXCLUDED.apellidos,
        telefono = EXCLUDED.telefono,
        rol = EXCLUDED.rol,
        fecha_carga = now();
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger para usuarios
CREATE TRIGGER trg_usuario_creado
    AFTER INSERT OR UPDATE ON users
    FOR EACH ROW
    EXECUTE FUNCTION fn_sincronizar_usuario();

-- ============================================================
-- FUNCIÓN: Sincronizar pedido cuando se crea o actualiza
-- ============================================================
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
    -- Obtener usuario_key del cliente
    SELECT usuario_key INTO v_usuario_key
    FROM dim_usuarios
    WHERE usuario_id = NEW.client_id;
    
    -- Si no existe el usuario, lo creamos
    IF v_usuario_key IS NULL THEN
        INSERT INTO dim_usuarios (usuario_id, correo, nombres, apellidos, telefono, rol, fecha_registro)
        SELECT id, email, first_name, last_name, phone, role, created_at
        FROM users WHERE id = NEW.client_id
        RETURNING usuario_key INTO v_usuario_key;
    END IF;
    
    -- Obtener o crear tiempo_key para fecha de creación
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
            EXTRACT(DOW FROM NEW.created_at) + 1,  -- PostgreSQL: 0=Dom, 1=Lun
            CASE EXTRACT(DOW FROM NEW.created_at)
                WHEN 0 THEN 'Domingo' WHEN 1 THEN 'Lunes' WHEN 2 THEN 'Martes'
                WHEN 3 THEN 'Miércoles' WHEN 4 THEN 'Jueves' WHEN 5 THEN 'Viernes'
                WHEN 6 THEN 'Sábado'
            END,
            EXTRACT(WEEK FROM NEW.created_at),
            EXTRACT(QUARTER FROM NEW.created_at),
            EXTRACT(DOW FROM NEW.created_at) IN (0, 6),  -- Fines de semana
            EXTRACT(HOUR FROM NEW.created_at),
            EXTRACT(MINUTE FROM NEW.created_at)
        )
        RETURNING tiempo_key INTO v_tiempo_key;
    END IF;
    
    -- Obtener ubicación de origen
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
    
    -- Obtener ubicación de destino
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
    
    -- Obtener estado del pedido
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
                WHEN 'PURCHASING' THEN 'Comprando'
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
    
    -- Obtener información de entrega y conductor
    SELECT driver_id, assigned_at, delivered_at, status
    INTO v_conductor_id, v_fecha_asignacion, v_fecha_entrega, v_pago_estado
    FROM deliveries
    WHERE order_id = NEW.id
    LIMIT 1;
    
    -- Obtener estado de pago si existe
    IF v_pago_estado IS NOT NULL THEN
        SELECT pago_estado_key INTO v_estado_pago_key
        FROM dim_estados_pago
        WHERE codigo_estado = v_pago_estado;
    END IF;
    
    -- Obtener tiempo_key para asignación
    IF v_fecha_asignacion IS NOT NULL THEN
        SELECT tiempo_key INTO v_tiempo_asignacion_key
        FROM dim_tiempo
        WHERE fecha_completa = DATE(v_fecha_asignacion);
    END IF;
    
    -- Obtener tiempo_key para entrega
    IF v_fecha_entrega IS NOT NULL THEN
        SELECT tiempo_key INTO v_tiempo_entrega_key
        FROM dim_tiempo
        WHERE fecha_completa = DATE(v_fecha_entrega);
    END IF;
    
    -- Insertar o actualizar el hecho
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
        COALESCE(NEW.estimated_budget, 0), NEW.actual_product_cost, COALESCE(NEW.delivery_fee, 0),
        COALESCE(NEW.estimated_budget, 0) + COALESCE(NEW.delivery_fee, 0),
        (COALESCE(NEW.estimated_budget, 0) + COALESCE(NEW.delivery_fee, 0)) * 0.15,
        COALESCE(NEW.delivery_fee, 0),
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
        false,  -- es_express (pendiente de lógica)
        NEW.status = 'CANCELLED',
        false,  -- tiene_foto_ticket (pendiente de lógica)
        now()
    )
    ON CONFLICT (pedido_id_original)
    DO UPDATE SET
        estado_pedido_key = EXCLUDED.estado_pedido_key,
        estado_pago_key = EXCLUDED.estado_pago_key,
        ubicacion_origen_key = EXCLUDED.ubicacion_origen_key,
        ubicacion_destino_key = EXCLUDED.ubicacion_destino_key,
        costo_real_producto = EXCLUDED.costo_real_producto,
        monto_total = EXCLUDED.monto_total,
        comision_plataforma = EXCLUDED.comision_plataforma,
        ganancia_conductor = EXCLUDED.ganancia_conductor,
        fue_cancelado = EXCLUDED.fue_cancelado,
        fecha_actualizacion = now();
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger para pedidos
CREATE TRIGGER trg_pedido_creado
    AFTER INSERT OR UPDATE ON orders
    FOR EACH ROW
    EXECUTE FUNCTION fn_sincronizar_pedido();

-- ============================================================
-- FUNCIÓN: Sincronizar entrega cuando se actualiza
-- ============================================================
CREATE OR REPLACE FUNCTION fn_sincronizar_entrega()
RETURNS TRIGGER AS $$
DECLARE
    v_pedido_id UUID;
    v_conductor_id UUID;
BEGIN
    -- Obtener el order_id
    v_pedido_id := NEW.order_id;
    v_conductor_id := NEW.driver_id;
    
    -- Actualizar el hecho existente con datos de la entrega
    UPDATE fact_pedidos
    SET
        conductor_id_original = v_conductor_id,
        tiempo_asignacion_key = (
            SELECT tiempo_key FROM dim_tiempo
            WHERE fecha_completa = DATE(NEW.assigned_at)
        ),
        tiempo_entrega_key = (
            CASE WHEN NEW.delivered_at IS NOT NULL
                 THEN (SELECT tiempo_key FROM dim_tiempo WHERE fecha_completa = DATE(NEW.delivered_at))
                 ELSE NULL END
        ),
        tiempo_espera_asignacion_min = (
            SELECT EXTRACT(EPOCH FROM (NEW.assigned_at - o.created_at)) / 60
            FROM orders o WHERE o.id = v_pedido_id
        ),
        tiempo_compra_min = (
            CASE WHEN NEW.picked_up_at IS NOT NULL AND NEW.assigned_at IS NOT NULL
                 THEN EXTRACT(EPOCH FROM (NEW.picked_up_at - NEW.assigned_at)) / 60
                 ELSE NULL END
        ),
        tiempo_entrega_min = (
            CASE WHEN NEW.delivered_at IS NOT NULL AND NEW.picked_up_at IS NOT NULL
                 THEN EXTRACT(EPOCH FROM (NEW.delivered_at - NEW.picked_up_at)) / 60
                 ELSE NULL END
        ),
        tiempo_total_min = (
            SELECT EXTRACT(EPOCH FROM (COALESCE(NEW.delivered_at, now()) - o.created_at)) / 60
            FROM orders o WHERE o.id = v_pedido_id
        ),
        fecha_actualizacion = now()
    WHERE pedido_id_original = v_pedido_id;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger para entregas
CREATE TRIGGER trg_entrega_actualizada
    AFTER INSERT OR UPDATE ON deliveries
    FOR EACH ROW
    EXECUTE FUNCTION fn_sincronizar_entrega();

-- ============================================================
-- FUNCIÓN: Sincronizar pago cuando se actualiza
-- ============================================================
CREATE OR REPLACE FUNCTION fn_sincronizar_pago()
RETURNS TRIGGER AS $$
DECLARE
    v_estado_pago_key INTEGER;
BEGIN
    -- Obtener o crear el estado de pago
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
    
    -- Actualizar el hecho con el estado de pago
    UPDATE fact_pedidos
    SET
        estado_pago_key = v_estado_pago_key,
        fecha_actualizacion = now()
    WHERE pedido_id_original = NEW.order_id;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger para pagos
CREATE TRIGGER trg_pago_actualizado
    AFTER INSERT OR UPDATE ON payments
    FOR EACH ROW
    EXECUTE FUNCTION fn_sincronizar_pago();
