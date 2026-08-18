-- ============================================================
-- 39 — COURIER: EL TRAMO DEL COMERCIO (ciclo 44)
-- ============================================================
-- El pedido NACE en preparación. No hay estado de espera a que el comercio
-- diga que sí, porque aceptar no es una decisión: si se afilió, es para
-- atender pedidos, y un pedido pagado no se rechaza.
--
-- Eso quita un botón y con él un modo de fallo entero: antes, si nadie
-- apretaba "aceptar", el pedido quedaba invisible y el cliente no veía
-- progreso. Ahora el silencio no mata nada — lo que escala es el aviso.
--
-- Lo único que la cocina toca al entrar el pedido es el tiempo de preparación,
-- y hasta eso tiene default.
-- ============================================================

CREATE TABLE IF NOT EXISTS merchant_orders (
    -- 1:1 con `orders`, y por eso la PK es la FK. `orders` ya carga treinta
    -- columnas y la mayoría de los mandados nunca tendrán comercio: una tabla
    -- aparte mantiene los NULL fuera de la tabla caliente.
    order_id UUID PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
    merchant_id UUID NOT NULL REFERENCES merchants(id),

    status VARCHAR(20) NOT NULL DEFAULT 'PREPARING'
        CHECK (status IN ('PREPARING','READY','PICKED_UP','FAILED','CANCELLED')),

    prep_minutes SMALLINT NOT NULL CHECK (prep_minutes > 0),
    ready_eta_at TIMESTAMPTZ NOT NULL,   -- la promesa
    -- Lo REAL. `ready_at - created_at` contra `prep_minutes` es el dato que
    -- dice cuánto tarda de verdad cada comercio, por producto y por hora. Es lo
    -- que habilita la v2 (publicar a la flota antes de que esté listo): sin
    -- medirlo primero, adelantar el despacho sería inventarse los tiempos.
    ready_at     TIMESTAMPTZ,
    picked_up_at TIMESTAMPTZ,

    merchant_note TEXT,

    -- Código de recojo, mismo patrón que el de entrega (ciclo 28) y el de
    -- relevo (ciclo 38): se guarda el SHA-256, nunca el código.
    pickup_code_hash VARCHAR(64),

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    -- Marcar LISTO publica el pedido a la flota. Sin la marca de tiempo no hay
    -- forma de saber si el comercio cumplió su promesa.
    CONSTRAINT merchant_orders_listo_con_hora CHECK (
        status <> 'READY' OR ready_at IS NOT NULL
    ),
    -- FAILED después de READY sería declarar que no se puede cumplir un pedido
    -- que ya se declaró listo. Cuando llegue el cobro real, además, para
    -- entonces el dinero ya se movió.
    CONSTRAINT merchant_orders_no_falla_tras_listo CHECK (
        status <> 'FAILED' OR ready_at IS NULL
    )
);

COMMENT ON TABLE merchant_orders IS
    'Ciclo 44. Tramo del comercio de un pedido MERCHANT. Nace en PREPARING: no existe paso de aceptación, porque aceptar es obligación contractual y no una decisión.';
COMMENT ON COLUMN merchant_orders.ready_at IS
    'Ciclo 44. Cuándo estuvo listo DE VERDAD. Contra ready_eta_at mide la puntualidad del comercio, y es el dato que habilita la publicación anticipada a la flota.';

CREATE INDEX IF NOT EXISTS merchant_orders_tablero_idx
    ON merchant_orders (merchant_id, status)
    WHERE status IN ('PREPARING','READY');
-- El escalado busca los que llevan demasiado sin que nadie los toque.
CREATE INDEX IF NOT EXISTS merchant_orders_sin_atender_idx
    ON merchant_orders (ready_eta_at) WHERE status = 'PREPARING';

-- ============================================================
-- Las líneas del pedido: FOTOGRAFÍA, no referencia
-- ============================================================
-- El precio de un producto cambia; lo que se cobró aquel día no puede cambiar
-- con él. Esta tabla sostiene la boleta, cualquier reclamo, y es la prueba que
-- gana un contracargo. Por eso `menu_item_id` es ON DELETE SET NULL: si el
-- comercio borra el producto, la línea histórica sobrevive.
CREATE TABLE IF NOT EXISTS merchant_order_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    menu_item_id UUID REFERENCES menu_items(id) ON DELETE SET NULL,

    name_snapshot       VARCHAR(120) NOT NULL,
    unit_price_snapshot NUMERIC(10,2) NOT NULL CHECK (unit_price_snapshot >= 0),
    quantity SMALLINT NOT NULL CHECK (quantity > 0),
    options_snapshot JSONB,          -- [{grupo, opción, delta}]
    promo_snapshot   JSONB,          -- qué promoción se aplicó y cuánto descontó
    line_total NUMERIC(10,2) NOT NULL CHECK (line_total >= 0),

    -- Si el producto exigía verificar edad, la línea lo recuerda. El repartidor
    -- lo necesita al entregar, y borrar la bandera del catálogo después no
    -- puede cambiar lo que se pidió aquel día.
    requires_age_check BOOLEAN NOT NULL DEFAULT false,

    note TEXT
);

CREATE INDEX IF NOT EXISTS merchant_order_items_por_pedido_idx
    ON merchant_order_items (order_id);

-- ============================================================
-- La válvula: "no puedo cumplir"
-- ============================================================
-- El comercio no tiene botón de rechazar. Tiene un incidente, con motivo
-- obligatorio, que queda registrado y cuenta contra su fiabilidad. Mismo
-- criterio que el panel admin del ciclo 39: sin motivo no hay acción.
--
-- Hacen falta las tres herramientas preventivas para que esto sea excepcional
-- y no un rechazo con otro nombre: horario con corte, `is_available` y
-- `paused_until`. Prohibir el rechazo sin darlas hace que se rechace por la
-- puerta de atrás.
CREATE TABLE IF NOT EXISTS merchant_incidents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id    UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    merchant_id UUID NOT NULL REFERENCES merchants(id),
    kind VARCHAR(20) NOT NULL CHECK (kind IN ('SIN_STOCK','CIERRE_IMPREVISTO','OTRO')),
    notes TEXT,                      -- obligatorio con OTRO; lo valida la ruta
    reported_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE merchant_incidents IS
    'Ciclo 44. La válvula del comercio, auditada. CIERRE_IMPREVISTO apaga el comercio automáticamente: si se fue la luz, el siguiente cliente no debe caer en el mismo hoyo diez segundos después.';

CREATE INDEX IF NOT EXISTS merchant_incidents_fiabilidad_idx
    ON merchant_incidents (merchant_id, created_at DESC);

-- ============================================================
-- Calificación del comercio
-- ============================================================
-- Tabla aparte y no una columna en `driver_reviews`: esa tiene UNIQUE
-- (order_id), y en un pedido de comercio hay DOS cosas que calificar. Con una
-- sola fila por pedido se califica a uno y el otro no existe.
CREATE TABLE IF NOT EXISTS merchant_reviews (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id    UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
    merchant_id UUID NOT NULL REFERENCES merchants(id),
    client_id   UUID NOT NULL REFERENCES users(id),
    rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS merchant_reviews_por_comercio_idx
    ON merchant_reviews (merchant_id);
