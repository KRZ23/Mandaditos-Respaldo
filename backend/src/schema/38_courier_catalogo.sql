-- ============================================================
-- 38 — COURIER: EL CATÁLOGO DEL COMERCIO (ciclo 44)
-- ============================================================
-- Categorías, productos, grupos de opciones y promociones. Todo esto lo
-- escribe el panel web y el móvil solo lo lee.
--
-- Regla que atraviesa el archivo entero: **el móvil nunca manda precios**.
-- Manda `{itemId, cantidad, opciones[]}` y el backend recalcula contra estas
-- tablas. Un carrito que manda importes es un carrito que un cliente
-- modificado cobra a S/0.10.
-- ============================================================

CREATE TABLE IF NOT EXISTS menu_categories (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    name VARCHAR(80) NOT NULL,
    sort_order SMALLINT NOT NULL DEFAULT 0,
    is_visible BOOLEAN NOT NULL DEFAULT true
);

CREATE INDEX IF NOT EXISTS menu_categories_por_comercio_idx
    ON menu_categories (merchant_id, sort_order);

CREATE TABLE IF NOT EXISTS menu_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    category_id UUID REFERENCES menu_categories(id) ON DELETE SET NULL,
    name VARCHAR(120) NOT NULL,
    description TEXT,
    price NUMERIC(10,2) NOT NULL CHECK (price > 0),

    -- Bucket PÚBLICO, no la ruta autenticada del ciclo 28. Esa se creó para
    -- servir DNI y recibos; la foto de un lomo saltado es lo contrario — la ve
    -- todo el mundo antes de pedir, y pasarla por un GET con sesión plato a
    -- plato mata el catálogo. Tres caminos distintos porque son tres
    -- sensibilidades distintas: catálogo público, documentos autenticados,
    -- comprobantes autenticados.
    photo_url TEXT,

    -- LA verdad operativa. El botón "se acabó", de un toque y sin abrir el
    -- editor, es lo que evita el grueso de los incumplimientos: si no está, no
    -- se vende, y no hay nada que rechazar.
    is_available BOOLEAN NOT NULL DEFAULT true,

    -- Inventario OPCIONAL (D13). Una cocina no sabe cuántos pollos le quedan;
    -- una bodega sí sabe cuántas Pilsen tiene. Cuando no es NULL y llega a
    -- cero, apaga `is_available`. Nunca al revés: un número desactualizado
    -- vende lo que no hay.
    stock SMALLINT CHECK (stock IS NULL OR stock >= 0),

    -- El pollo a la brasa no tarda lo que un jugo, y el CORTE de pedidos se
    -- calcula con esto: un producto lento deja de venderse antes que uno rápido.
    prep_minutes_override SMALLINT CHECK (prep_minutes_override IS NULL OR prep_minutes_override > 0),

    -- ── Rubros regulados (ciclo 44) ──
    -- Las dos banderas van en el PRODUCTO y no en el comercio porque una bodega
    -- vende cerveza y gaseosa desde la misma carta.

    -- Exige ver documento de identidad en la entrega. El repartidor lo
    -- confirma junto con el código; si no hay mayor de edad, no se entrega y
    -- aplica la regla del cliente ausente. Va dicho en el checkout, antes de
    -- pagar, como todo lo que no tiene vuelta atrás.
    requires_age_check BOOLEAN NOT NULL DEFAULT false,

    -- Franja de venta PROPIA del producto, independiente del horario del local:
    -- el toque de queda municipal del alcohol no es la hora a la que cierra la
    -- bodega. Fuera de su franja el producto no se vende aunque el local esté
    -- abierto.
    sale_starts_at TIME,
    sale_ends_at   TIME,

    sort_order SMALLINT NOT NULL DEFAULT 0,

    CONSTRAINT menu_items_franja_completa CHECK (
        (sale_starts_at IS NULL AND sale_ends_at IS NULL) OR
        (sale_starts_at IS NOT NULL AND sale_ends_at IS NOT NULL AND sale_ends_at > sale_starts_at)
    )
);

COMMENT ON COLUMN menu_items.is_available IS
    'Ciclo 44. El "se acabó". Es la verdad operativa de la disponibilidad; `stock` es un apoyo opcional que puede apagarla pero nunca encenderla.';
COMMENT ON COLUMN menu_items.requires_age_check IS
    'Ciclo 44. Alcohol y similares: el repartidor verifica mayoría de edad al entregar. Si no hay mayor de edad, no se entrega y aplica la regla del cliente ausente.';
COMMENT ON COLUMN menu_items.sale_starts_at IS
    'Ciclo 44. Franja de venta del producto, INDEPENDIENTE del horario del comercio. Existe para el horario municipal de venta de alcohol.';

CREATE INDEX IF NOT EXISTS menu_items_por_comercio_idx
    ON menu_items (merchant_id, sort_order);
CREATE INDEX IF NOT EXISTS menu_items_disponibles_idx
    ON menu_items (merchant_id) WHERE is_available = true;

-- ============================================================
-- Opciones ("Elige tu bebida", "Sin ají")
-- ============================================================
CREATE TABLE IF NOT EXISTS menu_option_groups (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    item_id UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    name VARCHAR(80) NOT NULL,
    min_select SMALLINT NOT NULL DEFAULT 0 CHECK (min_select >= 0),
    max_select SMALLINT NOT NULL DEFAULT 1 CHECK (max_select >= 1),
    sort_order SMALLINT NOT NULL DEFAULT 0,
    -- Un mínimo mayor que el máximo es un grupo que nadie puede completar: el
    -- producto entero queda imposible de pedir y el comercio no entiende por qué.
    CONSTRAINT menu_option_groups_rango_valido CHECK (min_select <= max_select)
);

CREATE TABLE IF NOT EXISTS menu_options (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    group_id UUID NOT NULL REFERENCES menu_option_groups(id) ON DELETE CASCADE,
    name VARCHAR(80) NOT NULL,
    price_delta NUMERIC(10,2) NOT NULL DEFAULT 0,
    is_available BOOLEAN NOT NULL DEFAULT true,
    sort_order SMALLINT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS menu_option_groups_por_item_idx
    ON menu_option_groups (item_id, sort_order);
CREATE INDEX IF NOT EXISTS menu_options_por_grupo_idx
    ON menu_options (group_id, sort_order);

-- ============================================================
-- Promociones
-- ============================================================
-- Las pone el comercio, las cubre el comercio, y responde por ellas. La
-- plataforma NO tiene instrumento de descuento propio ni debe tenerlo: un
-- "te damos S/5 para tu próximo pedido" es saldo almacenado, y eso es dinero
-- electrónico con la SBS de por medio.
--
-- Y el cálculo lo hace SIEMPRE el backend. El móvil solo las muestra.
CREATE TABLE IF NOT EXISTS menu_promotions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    name VARCHAR(80) NOT NULL,

    -- CANTIDAD cubre el 2x1, el 3x2 y sus parientes. No se puede expresar como
    -- porcentaje sin mentir en el ticket: un 2x1 sobre cuatro unidades no es
    -- "50% de descuento en cuatro".
    kind VARCHAR(15) NOT NULL
        CHECK (kind IN ('PORCENTAJE','MONTO','PRECIO_FIJO','CANTIDAD')),
    value NUMERIC(10,2),
    buy_qty SMALLINT,
    pay_qty SMALLINT,

    scope VARCHAR(10) NOT NULL CHECK (scope IN ('ITEM','CATEGORIA','PEDIDO')),
    target_id UUID,                  -- item o categoría; NULL si scope = PEDIDO
    min_order NUMERIC(10,2),

    weekdays SMALLINT[],             -- NULL = todos los días
    starts_at TIMESTAMPTZ,
    ends_at   TIMESTAMPTZ,           -- la app muestra cuenta atrás

    -- Cupo de canjes: "solo para las primeras 10 personas". NULL = sin cupo.
    -- Lo CONSUMIDO no se guarda acá: se cuenta desde `promo_redemptions`.
    max_redemptions SMALLINT CHECK (max_redemptions IS NULL OR max_redemptions > 0),

    -- Obligatorio. Una promoción anunciada sin sus condiciones es publicidad
    -- engañosa, y quien la publica es la app aunque el descuento sea del
    -- comercio.
    conditions_text VARCHAR(200) NOT NULL,

    is_active BOOLEAN NOT NULL DEFAULT true,
    banner_url TEXT,

    CONSTRAINT menu_promotions_bien_formada CHECK (
        (kind <> 'CANTIDAD' AND value IS NOT NULL AND value > 0) OR
        (kind =  'CANTIDAD' AND buy_qty IS NOT NULL AND pay_qty IS NOT NULL
                            AND buy_qty > pay_qty AND pay_qty > 0)
    ),
    CONSTRAINT menu_promotions_scope_coherente CHECK (
        (scope = 'PEDIDO' AND target_id IS NULL) OR
        (scope <> 'PEDIDO' AND target_id IS NOT NULL)
    ),
    CONSTRAINT menu_promotions_vigencia_valida CHECK (
        starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at
    )
);

COMMENT ON COLUMN menu_promotions.conditions_text IS
    'Ciclo 44. Condiciones visibles junto al precio. Obligatorio: la plataforma publica la promoción, así que responde por informarla completa aunque el descuento lo cubra el comercio.';
COMMENT ON COLUMN menu_promotions.max_redemptions IS
    'Ciclo 44. Cupo total de canjes. Lo consumido NO vive acá: se cuenta desde promo_redemptions, para no decrementar un contador (escritura destructiva y carrera).';

CREATE INDEX IF NOT EXISTS menu_promotions_vigentes_idx
    ON menu_promotions (merchant_id) WHERE is_active = true;

-- ============================================================
-- Canjes de promoción
-- ============================================================
-- Una fila por pedido que usó la promo. El cupo disponible se DERIVA contando
-- filas vivas, no se guarda en un contador:
--
--   SELECT p.max_redemptions - count(r.*)
--     FROM menu_promotions p
--     LEFT JOIN promo_redemptions r ON r.promotion_id = p.id
--     LEFT JOIN orders o ON o.id = r.order_id
--    WHERE p.id = $1 AND (o.status IS NULL OR o.status <> 'CANCELLED')
--    GROUP BY p.max_redemptions;
--
-- Misma disciplina que el ledger del ciclo 21 —"el saldo es SUM(monto)", nunca
-- un UPDATE— y que `deliveries` en el ciclo 38: la fila no se borra ni se
-- decrementa, deja de contar sola cuando el pedido muere. Un reembolso PARCIAL
-- no la toca (la promoción sí se usó); una cancelación entera libera el cupo
-- sin que nadie escriba nada.
--
-- La comprobación corre dentro de la transacción del cobro con
-- `pg_advisory_xact_lock` sobre la promoción, igual que el ciclo 27 lo hace por
-- repartidor al aceptar una oferta: sin eso, dos checkouts simultáneos se
-- llevan el mismo último cupo.
CREATE TABLE IF NOT EXISTS promo_redemptions (
    promotion_id UUID NOT NULL REFERENCES menu_promotions(id) ON DELETE CASCADE,
    order_id     UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (promotion_id, order_id)
);

CREATE INDEX IF NOT EXISTS promo_redemptions_por_pedido_idx
    ON promo_redemptions (order_id);
