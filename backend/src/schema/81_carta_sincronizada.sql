-- ============================================================
-- 81 — CARTA SINCRONIZADA CON COMANDAS (ciclo 82, parte 2)
-- ============================================================
-- Con integración, cada campo tiene UN dueño:
--
--   Comandas  → nombre, precio base, código PLU, agotado por local y por tamaño
--   Mandaditos→ foto, descripción, categoría y orden en la carta, grupos de
--               opciones, promociones, publicado, y el precio delivery
--
-- Las reglas que sostienen esto (plan 82):
--   · Nada se borra: un producto que desaparece de Comandas se ARCHIVA aquí.
--   · Nada se pisa sin dejar el valor anterior: `menu_sync_log`.
--   · Un precio distinto al vincular no se pierde: pasa a `delivery_price`.
--   · Antes de vincular se guarda una foto de las dos cartas.
-- ============================================================

BEGIN;

ALTER TABLE menu_items
    ADD COLUMN IF NOT EXISTS comandas_product_id UUID,
    -- Última versión aplicada: un aviso viejo que llega tarde no pisa uno nuevo.
    ADD COLUMN IF NOT EXISTS comandas_version INTEGER,
    -- Precio propio de delivery (Mandaditos). NULL = el de Comandas.
    ADD COLUMN IF NOT EXISTS delivery_price NUMERIC(10,2) CHECK (delivery_price IS NULL OR delivery_price > 0),
    -- Ya no existe en Comandas: deja de venderse, pero el historial de pedidos
    -- lo sigue referenciando.
    ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS menu_items_comandas_unico
    ON menu_items (group_id, comandas_product_id) WHERE comandas_product_id IS NOT NULL;
COMMENT ON COLUMN menu_items.comandas_product_id IS
    'Ciclo 82: producto de Comandas vinculado. Con valor, nombre, precio base y PLU se editan en Comandas.';

-- Tamaño de Comandas ↔ opción de Mandaditos (el agotado por tamaño viaja por aquí).
CREATE TABLE IF NOT EXISTS menu_variant_links (
    option_id UUID PRIMARY KEY REFERENCES menu_options(id) ON DELETE CASCADE,
    comandas_variant_id UUID NOT NULL
);
ALTER TABLE menu_variant_links ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS menu_sync_snapshots (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    group_id UUID NOT NULL REFERENCES merchant_groups(id) ON DELETE CASCADE,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    mandaditos JSONB NOT NULL,
    comandas JSONB NOT NULL
);
ALTER TABLE menu_sync_snapshots ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS menu_sync_log (
    id BIGSERIAL PRIMARY KEY,
    group_id UUID NOT NULL REFERENCES merchant_groups(id) ON DELETE CASCADE,
    item_id UUID REFERENCES menu_items(id) ON DELETE SET NULL,
    field VARCHAR(40) NOT NULL,
    before_value TEXT,
    after_value TEXT,
    -- ASISTENTE: al vincular. COMANDAS: un aviso o la reconciliación.
    origin VARCHAR(12) NOT NULL CHECK (origin IN ('ASISTENTE','COMANDAS','DESVINCULAR')),
    actor UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS menu_sync_log_por_item_idx ON menu_sync_log (item_id, created_at DESC);
ALTER TABLE menu_sync_log ENABLE ROW LEVEL SECURITY;

ALTER TABLE group_integrations ADD COLUMN IF NOT EXISTS menu_linked_at TIMESTAMPTZ;
ALTER TABLE group_integrations ADD COLUMN IF NOT EXISTS menu_reconciled_at TIMESTAMPTZ;

-- ============================================================
-- La carta de un local, ahora con precio delivery y archivados
-- ============================================================
-- Partiendo de la versión de la 79. Cambian dos cosas: lo archivado no se
-- vende, y el precio base es el de delivery si el local puso uno.
CREATE OR REPLACE FUNCTION fn_carta_del_local(p_merchant UUID, p_list UUID DEFAULT NULL)
RETURNS TABLE (
    item_id UUID,
    list_id UUID,
    category_id UUID,
    name VARCHAR,
    description TEXT,
    photo_url TEXT,
    base_price NUMERIC,
    price NUMERIC,
    is_available BOOLEAN,
    stock SMALLINT,
    prep_minutes_override SMALLINT,
    requires_age_check BOOLEAN,
    sale_starts_at TIME,
    sale_ends_at TIME,
    sort_order SMALLINT,
    owner_merchant_id UUID,
    price_locked BOOLEAN,
    is_hidden BOOLEAN,
    local_price NUMERIC,
    list_price_override NUMERIC,
    sold_out BOOLEAN
) AS $$
    WITH en_cartas AS (
        SELECT DISTINCT ON (i.id)
               i.id AS item_id, li.list_id, li.category_id, li.sort_order AS orden, li.price_override
          FROM merchants m
          JOIN merchant_menu_lists ml ON ml.merchant_id = m.id
          JOIN menu_lists l ON l.id = ml.list_id
          JOIN menu_list_items li ON li.list_id = l.id
          JOIN menu_items i ON i.id = li.item_id
         WHERE m.id = p_merchant
           AND (p_list IS NULL OR l.id = p_list)
           AND i.group_id = m.group_id
           AND NOT i.is_archived
           AND (i.owner_merchant_id IS NULL OR i.owner_merchant_id = m.id)
         ORDER BY i.id, l.sort_order, l.created_at, l.id
    ),
    sueltos AS (
        SELECT i.id AS item_id, NULL::uuid AS list_id, NULL::uuid AS category_id,
               i.sort_order AS orden, NULL::numeric AS price_override
          FROM menu_items i
         WHERE p_list IS NULL
           AND i.owner_merchant_id = p_merchant
           AND NOT i.is_archived
           AND NOT EXISTS (SELECT 1 FROM en_cartas e WHERE e.item_id = i.id)
    ),
    todos AS (SELECT * FROM en_cartas UNION ALL SELECT * FROM sueltos)
    SELECT t.item_id, t.list_id, t.category_id, i.name, i.description, i.photo_url,
           COALESCE(i.delivery_price, i.price),
           CASE WHEN i.price_locked THEN COALESCE(t.price_override, i.delivery_price, i.price)
                ELSE COALESCE(o.price, t.price_override, i.delivery_price, i.price) END,
           i.is_available AND NOT COALESCE(o.sold_out, false),
           o.stock,
           i.prep_minutes_override, i.requires_age_check, i.sale_starts_at, i.sale_ends_at,
           t.orden, i.owner_merchant_id, i.price_locked,
           COALESCE(o.is_hidden, false), o.price, t.price_override, COALESCE(o.sold_out, false)
      FROM todos t
      JOIN menu_items i ON i.id = t.item_id
      LEFT JOIN menu_item_local_overrides o ON o.merchant_id = p_merchant AND o.item_id = t.item_id
$$ LANGUAGE sql STABLE SET search_path = public;

REVOKE EXECUTE ON FUNCTION fn_carta_del_local(UUID, UUID) FROM PUBLIC;

COMMIT;
