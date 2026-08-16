-- ============================================================
-- 32 — POR QUÉ SE PIERDEN LOS MANDADOS (ciclo 38)
-- ============================================================
-- El hecho ya sabía que un pedido fue cancelado (`fue_cancelado`), pero no POR
-- QUÉ. Con 34 cancelados en la base y ninguna forma de separarlos, la pregunta
-- que de verdad importa —¿estamos perdiendo pedidos por falta de repartidores?—
-- no se podía responder.
--
-- Eso es justo lo que decide cuándo ampliar la flota, así que la diferencia
-- entre "no había nadie disponible" y "el cliente cambió de idea" tiene que
-- estar en el modelo, no en la cabeza de quien lea el informe.
--
-- El motivo llega por `orders.cancel_reason_code`, que la aplicación escribe en
-- el MISMO UPDATE que pone CANCELLED. Es la única vía posible: el trigger solo
-- ve `NEW`, y abrir una segunda escritura al fact rompería la regla que
-- sostiene todo el modelo.
-- ============================================================

CREATE TABLE IF NOT EXISTS dim_motivos_cancelacion (
    motivo_key            SERIAL PRIMARY KEY,
    codigo_motivo         VARCHAR(40)  NOT NULL UNIQUE,
    nombre_motivo         VARCHAR(80)  NOT NULL,
    -- Quién lo provocó. No es para culpar a nadie: es para saber si el problema
    -- se arregla contratando, hablando con un repartidor o cambiando la app.
    responsable           VARCHAR(20)  NOT NULL,
    categoria             VARCHAR(30)  NOT NULL,
    -- La columna que hace útil la dimensión: separa "había trabajo y no había
    -- quien lo hiciera" de "el cliente cambió de idea".
    es_perdida_de_demanda BOOLEAN      NOT NULL,
    descripcion           TEXT,
    fecha_carga           TIMESTAMP DEFAULT now()
);

COMMENT ON COLUMN dim_motivos_cancelacion.es_perdida_de_demanda IS
    'Ciclo 38: TRUE cuando hubo un mandado que nadie pudo atender. Es la base de la métrica de cuándo ampliar la flota.';

INSERT INTO dim_motivos_cancelacion
    (codigo_motivo, nombre_motivo, responsable, categoria, es_perdida_de_demanda, descripcion)
VALUES
    ('SIN_OFERTAS', 'Nadie ofertó', 'SISTEMA', 'SIN_OFERTA', true,
     'Venció el plazo sin recibir una sola oferta. Demanda real que la flota no alcanzó a cubrir.'),
    ('SIN_ELECCION', 'El cliente no eligió', 'CLIENTE', 'ABANDONO_CLIENTE', false,
     'Hubo ofertas y venció el plazo sin que el cliente eligiera. La flota estaba; falló la decisión.'),
    ('DRIVER_INACTIVO', 'El repartidor no avanzó', 'SISTEMA', 'ABANDONO_DRIVER', true,
     'Agotó las reasignaciones sin que ningún repartidor lo llevara a cabo.'),
    ('DRIVER_PERCANCE', 'Percance del repartidor', 'REPARTIDOR', 'PERCANCE', false,
     'El repartidor reportó un problema y soltó el mandado. El texto queda en order_audit.'),
    ('CLIENTE_DESISTIO', 'El cliente canceló', 'CLIENTE', 'DECISION_CLIENTE', false,
     'Cancelación normal, antes de que el encargo fuera recogido.'),
    ('CLIENTE_DESISTIO_CON_ENCARGO', 'El cliente canceló con el encargo recogido', 'CLIENTE', 'DECISION_CLIENTE', false,
     'Cancelación tardía: el repartidor ya tenía el encargo y puede disponer de él.'),
    ('RELEVO_FALLIDO', 'Nadie recogió el encargo del relevo', 'SISTEMA', 'ABANDONO_DRIVER', true,
     'Un encargo quedó en manos de un repartidor y ningún otro fue a buscarlo a tiempo.'),
    ('ADMIN', 'Cancelado por la plataforma', 'SISTEMA', 'OPERATIVO', false,
     'Intervención manual.')
ON CONFLICT (codigo_motivo) DO NOTHING;

-- ── El hecho ──

ALTER TABLE fact_pedidos
    ADD COLUMN IF NOT EXISTS motivo_cancelacion_key   INTEGER REFERENCES dim_motivos_cancelacion(motivo_key),
    ADD COLUMN IF NOT EXISTS veces_reasignado         SMALLINT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS minutos_hasta_cancelacion INTEGER,
    ADD COLUMN IF NOT EXISTS traspasos_con_encargo    SMALLINT DEFAULT 0;

COMMENT ON COLUMN fact_pedidos.minutos_hasta_cancelacion IS
    'Ciclo 38: desde que el mandado fue visible hasta que murió. Con SIN_OFERTAS mide cuánto aguantó la demanda sin respuesta.';
COMMENT ON COLUMN fact_pedidos.traspasos_con_encargo IS
    'Ciclo 38: veces que el encargo cambió de manos en la calle. Cifra a vigilar.';

CREATE INDEX IF NOT EXISTS fact_pedidos_motivo_idx
    ON fact_pedidos (motivo_cancelacion_key)
    WHERE motivo_cancelacion_key IS NOT NULL;

-- ── El trigger ──
--
-- Parte de la versión vigente en la base (leída con `pg_get_functiondef` antes
-- de escribir esto, no de la copia de un archivo anterior: los ciclos 21, 23 y
-- 25 lo fueron ampliando y arrancar del archivo equivocado revertiría alguno).

CREATE OR REPLACE FUNCTION public.fn_sincronizar_pedido()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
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
    v_motivo_key INTEGER;
    v_traspasos INTEGER;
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

    -- Ciclo 38: por qué murió el mandado. El código lo escribe la aplicación en
    -- el MISMO UPDATE que pone CANCELLED, que es la única forma de que el
    -- trigger lo vea: acá solo existe NEW.
    IF NEW.cancel_reason_code IS NOT NULL THEN
        SELECT motivo_key INTO v_motivo_key
        FROM dim_motivos_cancelacion
        WHERE codigo_motivo = NEW.cancel_reason_code;
    END IF;

    -- Cuántas veces el encargo cambió de manos en la calle. Cada uno es un
    -- paquete que pasó de una moto a otra, con todo lo que puede salir mal.
    SELECT count(*) INTO v_traspasos
    FROM deliveries d
    WHERE d.order_id = NEW.id
      AND d.custody_state IN ('PENDING_HANDOFF', 'HANDED_OFF');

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
        motivo_cancelacion_key, veces_reasignado, minutos_hasta_cancelacion,
        traspasos_con_encargo,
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
        v_motivo_key,
        COALESCE(NEW.released_count, 0),
        -- Cuánto aguantó desde que fue visible. Con SIN_OFERTAS es la medida de
        -- cuánto tiempo hubo demanda sin nadie que la atendiera.
        CASE WHEN NEW.status = 'CANCELLED' AND NEW.published_at IS NOT NULL
             THEN EXTRACT(EPOCH FROM (now() - NEW.published_at)) / 60
             ELSE NULL END,
        COALESCE(v_traspasos, 0),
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
        -- El motivo se escribe una sola vez, al morir: un UPDATE posterior
        -- —el de `fn_sincronizar_pago`, por ejemplo— no debe borrarlo.
        motivo_cancelacion_key =
            COALESCE(EXCLUDED.motivo_cancelacion_key, fact_pedidos.motivo_cancelacion_key),
        minutos_hasta_cancelacion =
            COALESCE(fact_pedidos.minutos_hasta_cancelacion, EXCLUDED.minutos_hasta_cancelacion),
        -- Estos dos solo crecen mientras el mandado sigue vivo.
        veces_reasignado = EXCLUDED.veces_reasignado,
        traspasos_con_encargo = EXCLUDED.traspasos_con_encargo,
        fecha_actualizacion = now();

    RETURN NEW;
END;
$function$;


-- ── La pregunta del negocio ──
--
-- Cuánta demanda se pierde, dónde y a qué hora. Cruza lo nuevo con lo que el
-- ciclo 27 ya guardaba: si un día y una zona concentran pérdidas Y el tiempo
-- hasta la primera oferta es alto, ahí falta flota — y a esa hora, no en
-- general.
-- DROP y no `CREATE OR REPLACE`: reemplazar una vista **no cambia el tipo de
-- sus columnas**, así que sobre una base que ya tenga la versión sin castear
-- los `count(*)` seguirían siendo bigint —y llegando a la app como cadena— por
-- mucho que este archivo diga `::int`. Sin el DROP, reaplicar esto no arregla
-- nada y encima lo aparenta.
DROP VIEW IF EXISTS v_demanda_perdida;

CREATE VIEW v_demanda_perdida AS
SELECT
    t.fecha_completa,
    t.nombre_dia,
    t.hora,
    u.distrito,
    -- `::int` y `::float8`: `count()`/`sum()` devuelven bigint y `round(numeric)`
    -- numeric, y node-postgres serializa ambos como string — la app los suma y
    -- concatena en vez de sumar. El cast deja el contrato del tipo en su sitio.
    count(*)::int                                                   AS publicados,
    count(*) FILTER (WHERE m.es_perdida_de_demanda)::int            AS perdidos,
    round(100.0 * count(*) FILTER (WHERE m.es_perdida_de_demanda)
          / NULLIF(count(*), 0), 1)::float8                         AS pct_perdido,
    round(avg(f.segundos_primera_oferta))::float8                   AS seg_hasta_primera_oferta,
    round(avg(f.ofertas_recibidas), 1)::float8                      AS ofertas_promedio,
    round(avg(f.minutos_hasta_cancelacion) FILTER (WHERE m.es_perdida_de_demanda), 1)::float8
                                                                    AS min_aguantando,
    sum(f.traspasos_con_encargo)::int                               AS traspasos
FROM fact_pedidos f
JOIN dim_tiempo t ON t.tiempo_key = f.tiempo_creacion_key
LEFT JOIN dim_ubicaciones u ON u.ubicacion_key = f.ubicacion_origen_key
LEFT JOIN dim_motivos_cancelacion m ON m.motivo_key = f.motivo_cancelacion_key
GROUP BY t.fecha_completa, t.nombre_dia, t.hora, u.distrito;

COMMENT ON VIEW v_demanda_perdida IS
    'Ciclo 38: mandados publicados vs. perdidos por falta de flota, por día, hora y zona. Es la base para decidir cuándo contratar.';
