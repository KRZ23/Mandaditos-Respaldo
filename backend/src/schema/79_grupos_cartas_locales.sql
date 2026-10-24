-- ============================================================
-- 79 — GRUPOS, CARTAS Y LOCALES (ciclo 83)
-- ============================================================
-- Hasta acá un comercio era todo a la vez: la marca, la carta y el local donde
-- se cocina. Eso no alcanza para una franquicia (una carta en diez locales) ni
-- para un grupo con varios conceptos (tres cartas, cada local con la suya).
-- Se separan en tres niveles:
--
--   grupo  → dueño de la biblioteca de productos y de las cartas
--   carta  → qué productos se ofrecen, en qué categoría y orden
--   local  → `merchants`: donde se cocina, se cobra y se reparte
--
-- No hay "comercio sin grupo": cada comercio de hoy pasa a ser un grupo con una
-- carta y un local. El grupo de uno es invisible en el panel y en la app, y el
-- día que abre un segundo local no hay nada que mover.
--
-- Lo que la app publicada ve NO cambia: sigue pidiendo la carta por comercio y
-- mandando `{itemId, cantidad, opciones}`. El backend resuelve la carta del
-- local con `fn_carta_del_local`, que es la ÚNICA fuente de "qué vende este
-- local y a cuánto": la usan la carta pública, el checkout y el panel. Si dos
-- consultas resolvieran el precio por su cuenta, el cliente podría ver uno y
-- pagar otro.
--
-- Detalle y razones: plan/83-grupos-cartas-y-locales.md.
-- ============================================================

BEGIN;

-- ── El grupo ──
CREATE TABLE IF NOT EXISTS merchant_groups (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(120) NOT NULL,
    logo_file_name VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE merchant_groups ENABLE ROW LEVEL SECURITY;

ALTER TABLE merchants ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES merchant_groups(id);
CREATE INDEX IF NOT EXISTS merchants_por_grupo_idx ON merchants (group_id);

-- Quién maneja el grupo entero. El personal de UN local sigue en
-- `merchant_users`: la franquiciada de Paita no ve Malecón.
CREATE TABLE IF NOT EXISTS group_users (
    group_id UUID NOT NULL REFERENCES merchant_groups(id) ON DELETE CASCADE,
    user_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    group_role VARCHAR(15) NOT NULL CHECK (group_role IN ('GROUP_OWNER','GROUP_MANAGER')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS group_users_por_usuario_idx ON group_users (user_id);
ALTER TABLE group_users ENABLE ROW LEVEL SECURITY;

-- ── Las cartas ──
CREATE TABLE IF NOT EXISTS menu_lists (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    group_id UUID NOT NULL REFERENCES merchant_groups(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL,
    logo_file_name VARCHAR(255),
    is_published BOOLEAN NOT NULL DEFAULT true,
    sort_order SMALLINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS menu_lists_nombre_unico
    ON menu_lists (group_id, lower(name));
ALTER TABLE menu_lists ENABLE ROW LEVEL SECURITY;

-- Qué cartas vende cada local. Un local puede vender varias (una cocina, dos
-- conceptos) y una carta venderse en varios (franquicia).
CREATE TABLE IF NOT EXISTS merchant_menu_lists (
    merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    list_id     UUID NOT NULL REFERENCES menu_lists(id) ON DELETE CASCADE,
    PRIMARY KEY (merchant_id, list_id)
);
CREATE INDEX IF NOT EXISTS merchant_menu_lists_por_carta_idx ON merchant_menu_lists (list_id);
ALTER TABLE merchant_menu_lists ENABLE ROW LEVEL SECURITY;

-- ── Las categorías pasan a ser de la carta ──
ALTER TABLE menu_categories ADD COLUMN IF NOT EXISTS list_id UUID REFERENCES menu_lists(id) ON DELETE CASCADE;
COMMENT ON COLUMN menu_categories.merchant_id IS
    'Ciclo 83: local desde el que se creó. NO decide dónde se vende: eso lo dice list_id (la carta) y merchant_menu_lists.';

-- ── La biblioteca de productos ──
ALTER TABLE menu_items
    ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES merchant_groups(id) ON DELETE CASCADE,
    -- NULL = del grupo; con valor = exclusivo de ese local, aunque esté en una
    -- carta compartida. El alcance sale del dueño, como en Toast.
    ADD COLUMN IF NOT EXISTS owner_merchant_id UUID REFERENCES merchants(id) ON DELETE CASCADE,
    -- El local no puede cambiarle el precio.
    ADD COLUMN IF NOT EXISTS price_locked BOOLEAN NOT NULL DEFAULT false,
    -- Código estable para la integración con Comandas (plan 82).
    ADD COLUMN IF NOT EXISTS plu VARCHAR(40);
COMMENT ON COLUMN menu_items.merchant_id IS
    'Ciclo 83: local desde el que se dio de alta (lo usa dim_menu_item). NO decide dónde se vende: eso lo dicen group_id, owner_merchant_id y las cartas.';
COMMENT ON COLUMN menu_items.is_available IS
    'Ciclo 83: activo en toda la marca. El "se acabó" de un local va en menu_item_local_overrides.sold_out.';
CREATE INDEX IF NOT EXISTS menu_items_por_grupo_idx ON menu_items (group_id);
CREATE UNIQUE INDEX IF NOT EXISTS menu_items_plu_unico
    ON menu_items (group_id, plu) WHERE plu IS NOT NULL;

-- Qué productos lleva cada carta, en qué categoría, orden y precio propio.
CREATE TABLE IF NOT EXISTS menu_list_items (
    list_id UUID NOT NULL REFERENCES menu_lists(id) ON DELETE CASCADE,
    item_id UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    category_id UUID REFERENCES menu_categories(id) ON DELETE SET NULL,
    sort_order SMALLINT NOT NULL DEFAULT 0,
    price_override NUMERIC(10,2) CHECK (price_override IS NULL OR price_override > 0),
    PRIMARY KEY (list_id, item_id)
);
CREATE INDEX IF NOT EXISTS menu_list_items_por_item_idx ON menu_list_items (item_id);
ALTER TABLE menu_list_items ENABLE ROW LEVEL SECURITY;

-- ── Lo que se queda en el local ──
-- Precio propio, oculto, agotado y stock. El agotado es del LOCAL y no de la
-- carta: si se acaba la chicha en el Centro, desaparece de Pizzas y de
-- Parrillas a la vez, porque es la misma jarra.
CREATE TABLE IF NOT EXISTS menu_item_local_overrides (
    merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    item_id     UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    price NUMERIC(10,2) CHECK (price IS NULL OR price > 0),
    is_hidden BOOLEAN NOT NULL DEFAULT false,
    sold_out  BOOLEAN NOT NULL DEFAULT false,
    -- Inventario opcional (D13), ahora por local: cada cocina tiene sus Pilsen.
    stock SMALLINT CHECK (stock IS NULL OR stock >= 0),
    PRIMARY KEY (merchant_id, item_id)
);
CREATE INDEX IF NOT EXISTS menu_item_local_overrides_por_item_idx ON menu_item_local_overrides (item_id);
ALTER TABLE menu_item_local_overrides ENABLE ROW LEVEL SECURITY;

-- Agotado por variante: si se acaba el 1/4 de pollo, el entero sigue.
CREATE TABLE IF NOT EXISTS menu_option_local_overrides (
    merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    option_id   UUID NOT NULL REFERENCES menu_options(id) ON DELETE CASCADE,
    price_delta NUMERIC(10,2),
    sold_out BOOLEAN NOT NULL DEFAULT false,
    PRIMARY KEY (merchant_id, option_id)
);
ALTER TABLE menu_option_local_overrides ENABLE ROW LEVEL SECURITY;

-- Feriados y días especiales: mandan sobre `merchant_hours` ese día. Sin
-- franja = cerrado todo el día.
CREATE TABLE IF NOT EXISTS merchant_hour_exceptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    day DATE NOT NULL,
    opens_at  TIME,
    closes_at TIME,
    note VARCHAR(80),
    CONSTRAINT merchant_hour_exceptions_franja CHECK (
        (opens_at IS NULL AND closes_at IS NULL) OR
        (opens_at IS NOT NULL AND closes_at IS NOT NULL AND closes_at > opens_at)
    )
);
CREATE INDEX IF NOT EXISTS merchant_hour_exceptions_por_dia_idx
    ON merchant_hour_exceptions (merchant_id, day);
ALTER TABLE merchant_hour_exceptions ENABLE ROW LEVEL SECURITY;

-- De qué carta es el pedido. NULL si el local vende varias y la app (la
-- publicada no lo sabe) no la dijo y el carrito no la deja deducir.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS menu_list_id UUID REFERENCES menu_lists(id) ON DELETE SET NULL;

-- ============================================================
-- Migración sin pérdida: cada comercio de hoy, un grupo con una carta
-- ============================================================
-- Mismos IDs de producto y de categoría, mismo orden, mismos precios. Lo
-- agotado y el stock pasan a la excepción del local, que es donde viven ahora.
DO $$
DECLARE
    m RECORD;
    v_group UUID;
    v_list UUID;
BEGIN
    -- Desactivar el trigger de versión mientras se migra: no es un cambio de
    -- carta, y subir la versión invalidaría los carritos abiertos sin motivo.
    ALTER TABLE menu_items DISABLE TRIGGER trg_menu_version;
    ALTER TABLE menu_categories DISABLE TRIGGER trg_menu_version;
    ALTER TABLE menu_options DISABLE TRIGGER trg_menu_version;

    FOR m IN SELECT id, name, logo_file_name FROM merchants WHERE group_id IS NULL LOOP
        INSERT INTO merchant_groups (name, logo_file_name) VALUES (m.name, m.logo_file_name)
        RETURNING id INTO v_group;
        UPDATE merchants SET group_id = v_group WHERE id = m.id;

        INSERT INTO menu_lists (group_id, name, logo_file_name) VALUES (v_group, m.name, m.logo_file_name)
        RETURNING id INTO v_list;
        INSERT INTO merchant_menu_lists (merchant_id, list_id) VALUES (m.id, v_list);

        UPDATE menu_categories SET list_id = v_list WHERE merchant_id = m.id;

        UPDATE menu_items SET group_id = v_group WHERE merchant_id = m.id;
        INSERT INTO menu_list_items (list_id, item_id, category_id, sort_order)
        SELECT v_list, i.id, i.category_id, i.sort_order FROM menu_items i WHERE i.merchant_id = m.id;

        INSERT INTO menu_item_local_overrides (merchant_id, item_id, sold_out, stock)
        SELECT m.id, i.id, NOT i.is_available, i.stock
          FROM menu_items i
         WHERE i.merchant_id = m.id AND (NOT i.is_available OR i.stock IS NOT NULL);

        INSERT INTO menu_option_local_overrides (merchant_id, option_id, sold_out)
        SELECT m.id, o.id, true
          FROM menu_options o
          JOIN menu_option_groups g ON g.id = o.group_id
          JOIN menu_items i ON i.id = g.item_id
         WHERE i.merchant_id = m.id AND NOT o.is_available;

        -- Los dueños de hoy son dueños de su grupo de uno.
        INSERT INTO group_users (group_id, user_id, group_role)
        SELECT v_group, mu.user_id, 'GROUP_OWNER'
          FROM merchant_users mu WHERE mu.merchant_id = m.id AND mu.merchant_role = 'OWNER'
        ON CONFLICT DO NOTHING;
    END LOOP;

    UPDATE menu_items SET is_available = true WHERE NOT is_available;
    UPDATE menu_options SET is_available = true WHERE NOT is_available;

    ALTER TABLE menu_items ENABLE TRIGGER trg_menu_version;
    ALTER TABLE menu_categories ENABLE TRIGGER trg_menu_version;
    ALTER TABLE menu_options ENABLE TRIGGER trg_menu_version;
END $$;

ALTER TABLE merchants ALTER COLUMN group_id SET NOT NULL;
ALTER TABLE menu_categories ALTER COLUMN list_id SET NOT NULL;
ALTER TABLE menu_items ALTER COLUMN group_id SET NOT NULL;

-- La categoría y el stock ya no viven en el producto: la categoría es de su
-- lugar en cada carta, y el stock de cada local. Dejarlas sería tener dos
-- verdades y una de ellas vieja.
DROP INDEX IF EXISTS menu_items_disponibles_idx;
ALTER TABLE menu_items DROP COLUMN IF EXISTS category_id;
ALTER TABLE menu_items DROP COLUMN IF EXISTS stock;

-- ── Todo comercio nace en un grupo ──
-- Lo hace la base y no cada ruta de alta (admin, panel, pruebas, seeds), por
-- la misma razón que `menu_version` (47): el día que alguien agregue otra ruta
-- de alta, el comercio igual nace con su grupo y su carta.
CREATE OR REPLACE FUNCTION fn_grupo_por_defecto() RETURNS TRIGGER AS $$
BEGIN
    IF NEW.group_id IS NULL THEN
        INSERT INTO merchant_groups (name, logo_file_name) VALUES (NEW.name, NEW.logo_file_name)
        RETURNING id INTO NEW.group_id;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS trg_grupo_por_defecto ON merchants;
CREATE TRIGGER trg_grupo_por_defecto BEFORE INSERT ON merchants
    FOR EACH ROW EXECUTE FUNCTION fn_grupo_por_defecto();

-- Un grupo sin cartas recibe una con el nombre del local. Un local nuevo de un
-- grupo que ya tiene cartas no recibe ninguna sola: quien lo abre elige cuáles
-- vende (el panel las asigna en la misma transacción).
CREATE OR REPLACE FUNCTION fn_carta_por_defecto() RETURNS TRIGGER AS $$
DECLARE v_list UUID;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM menu_lists WHERE group_id = NEW.group_id) THEN
        INSERT INTO menu_lists (group_id, name, logo_file_name) VALUES (NEW.group_id, NEW.name, NEW.logo_file_name)
        RETURNING id INTO v_list;
        INSERT INTO merchant_menu_lists (merchant_id, list_id) VALUES (NEW.id, v_list);
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS trg_carta_por_defecto ON merchants;
CREATE TRIGGER trg_carta_por_defecto AFTER INSERT ON merchants
    FOR EACH ROW EXECUTE FUNCTION fn_carta_por_defecto();

-- El dueño del ÚNICO local de un grupo es dueño del grupo: es el restaurante
-- independiente, y el día que abra otro local ya puede hacerlo. El dueño de un
-- local de un grupo que ya tiene otros (un franquiciado) no lo es.
CREATE OR REPLACE FUNCTION fn_dueno_de_grupo_de_uno() RETURNS TRIGGER AS $$
BEGIN
    IF NEW.merchant_role = 'OWNER' THEN
        INSERT INTO group_users (group_id, user_id, group_role)
        SELECT m.group_id, NEW.user_id, 'GROUP_OWNER'
          FROM merchants m
         WHERE m.id = NEW.merchant_id
           AND (SELECT count(*) FROM merchants x WHERE x.group_id = m.group_id) = 1
        ON CONFLICT DO NOTHING;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS trg_dueno_de_grupo_de_uno ON merchant_users;
CREATE TRIGGER trg_dueno_de_grupo_de_uno AFTER INSERT ON merchant_users
    FOR EACH ROW EXECUTE FUNCTION fn_dueno_de_grupo_de_uno();

-- Un producto exclusivo es de un local de SU grupo.
CREATE OR REPLACE FUNCTION fn_validar_dueno_producto() RETURNS TRIGGER AS $$
BEGIN
    IF NEW.owner_merchant_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM merchants WHERE id = NEW.owner_merchant_id AND group_id = NEW.group_id
    ) THEN
        RAISE EXCEPTION 'El local dueño del producto no es del grupo' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS trg_validar_dueno_producto ON menu_items;
CREATE TRIGGER trg_validar_dueno_producto BEFORE INSERT OR UPDATE OF owner_merchant_id, group_id ON menu_items
    FOR EACH ROW EXECUTE FUNCTION fn_validar_dueno_producto();

-- Una carta lleva productos de su grupo, en categorías suyas.
CREATE OR REPLACE FUNCTION fn_validar_item_de_carta() RETURNS TRIGGER AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM menu_lists l JOIN menu_items i ON i.group_id = l.group_id
         WHERE l.id = NEW.list_id AND i.id = NEW.item_id
    ) THEN
        RAISE EXCEPTION 'El producto no es del grupo de la carta' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.category_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM menu_categories c WHERE c.id = NEW.category_id AND c.list_id = NEW.list_id
    ) THEN
        RAISE EXCEPTION 'La categoría no es de la carta' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS trg_validar_item_de_carta ON menu_list_items;
CREATE TRIGGER trg_validar_item_de_carta BEFORE INSERT OR UPDATE ON menu_list_items
    FOR EACH ROW EXECUTE FUNCTION fn_validar_item_de_carta();

-- Un local vende cartas de su grupo.
CREATE OR REPLACE FUNCTION fn_validar_carta_del_local() RETURNS TRIGGER AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM merchants m JOIN menu_lists l ON l.group_id = m.group_id
         WHERE m.id = NEW.merchant_id AND l.id = NEW.list_id
    ) THEN
        RAISE EXCEPTION 'La carta no es del grupo del local' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS trg_validar_carta_del_local ON merchant_menu_lists;
CREATE TRIGGER trg_validar_carta_del_local BEFORE INSERT OR UPDATE ON merchant_menu_lists
    FOR EACH ROW EXECUTE FUNCTION fn_validar_carta_del_local();

-- ============================================================
-- La carta de un local: la ÚNICA respuesta a "qué vende y a cuánto"
-- ============================================================
-- Precio: local > carta > base, salvo que el grupo lo haya bloqueado (entonces
-- carta > base). Un producto aparece UNA vez aunque esté en dos cartas del
-- mismo local: se queda con su lugar en la primera (por `sort_order` de la
-- carta). Así la app publicada, que no sabe de cartas, ve y paga el mismo
-- precio. `p_list` restringe a una carta (la app nueva lo usará).
--
-- Los exclusivos del local que no están en ninguna carta suya salen igual,
-- sin categoría: un producto no puede desaparecer por un descuido al
-- organizarla (misma regla que `uncategorized`).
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
           AND (i.owner_merchant_id IS NULL OR i.owner_merchant_id = m.id)
         ORDER BY i.id, l.sort_order, l.created_at, l.id
    ),
    sueltos AS (
        SELECT i.id AS item_id, NULL::uuid AS list_id, NULL::uuid AS category_id,
               i.sort_order AS orden, NULL::numeric AS price_override
          FROM menu_items i
         WHERE p_list IS NULL
           AND i.owner_merchant_id = p_merchant
           AND NOT EXISTS (SELECT 1 FROM en_cartas e WHERE e.item_id = i.id)
    ),
    todos AS (SELECT * FROM en_cartas UNION ALL SELECT * FROM sueltos)
    SELECT t.item_id, t.list_id, t.category_id, i.name, i.description, i.photo_url,
           i.price,
           CASE WHEN i.price_locked THEN COALESCE(t.price_override, i.price)
                ELSE COALESCE(o.price, t.price_override, i.price) END,
           i.is_available AND NOT COALESCE(o.sold_out, false),
           o.stock,
           i.prep_minutes_override, i.requires_age_check, i.sale_starts_at, i.sale_ends_at,
           t.orden, i.owner_merchant_id, i.price_locked,
           COALESCE(o.is_hidden, false), o.price, t.price_override, COALESCE(o.sold_out, false)
      FROM todos t
      JOIN menu_items i ON i.id = t.item_id
      LEFT JOIN menu_item_local_overrides o ON o.merchant_id = p_merchant AND o.item_id = t.item_id
$$ LANGUAGE sql STABLE SET search_path = public;

COMMENT ON FUNCTION fn_carta_del_local(UUID, UUID) IS
    'Ciclo 83. Lo que vende un local, con precio y disponibilidad ya resueltos. Incluye lo oculto (is_hidden) para el panel: la carta pública y el checkout lo filtran.';

-- Las franjas de HOY de un local: la excepción de la fecha manda sobre el
-- horario semanal. Una excepción sin franja es "cerrado todo el día".
CREATE OR REPLACE FUNCTION fn_franjas_hoy(p_merchant UUID, p_tz TEXT)
RETURNS TABLE (opens_at TIME, closes_at TIME) AS $$
    SELECT e.opens_at, e.closes_at
      FROM merchant_hour_exceptions e
     WHERE e.merchant_id = p_merchant
       AND e.day = (now() AT TIME ZONE p_tz)::date
       AND e.opens_at IS NOT NULL
    UNION ALL
    SELECT h.opens_at, h.closes_at
      FROM merchant_hours h
     WHERE h.merchant_id = p_merchant
       AND h.weekday = EXTRACT(DOW FROM (now() AT TIME ZONE p_tz))
       AND NOT EXISTS (
           SELECT 1 FROM merchant_hour_exceptions e
            WHERE e.merchant_id = p_merchant AND e.day = (now() AT TIME ZONE p_tz)::date
       )
$$ LANGUAGE sql STABLE SET search_path = public;

-- ============================================================
-- `menu_version` sigue siendo del LOCAL, y ahora un cambio en el grupo o en
-- una carta toca a varios locales a la vez.
-- ============================================================
CREATE OR REPLACE FUNCTION fn_subir_menu_version() RETURNS TRIGGER AS $$
DECLARE
    v_fila RECORD;
    v_group UUID;
    v_list UUID;
    v_merchant UUID;
BEGIN
    v_fila := COALESCE(NEW, OLD);

    CASE TG_TABLE_NAME
        WHEN 'menu_items' THEN
            v_group := v_fila.group_id;
        WHEN 'menu_option_groups' THEN
            SELECT i.group_id INTO v_group FROM menu_items i WHERE i.id = v_fila.item_id;
        WHEN 'menu_options' THEN
            SELECT i.group_id INTO v_group
              FROM menu_option_groups g JOIN menu_items i ON i.id = g.item_id
             WHERE g.id = v_fila.group_id;
        WHEN 'menu_categories', 'menu_list_items' THEN
            v_list := v_fila.list_id;
        WHEN 'menu_lists' THEN
            v_group := v_fila.group_id;
        WHEN 'merchant_menu_lists', 'menu_item_local_overrides', 'menu_option_local_overrides', 'menu_promotions' THEN
            v_merchant := v_fila.merchant_id;
    END CASE;

    IF v_merchant IS NOT NULL THEN
        UPDATE merchants SET menu_version = menu_version + 1 WHERE id = v_merchant;
    ELSIF v_list IS NOT NULL THEN
        UPDATE merchants SET menu_version = menu_version + 1
         WHERE id IN (SELECT merchant_id FROM merchant_menu_lists WHERE list_id = v_list);
    ELSIF v_group IS NOT NULL THEN
        UPDATE merchants SET menu_version = menu_version + 1 WHERE group_id = v_group;
    END IF;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['menu_categories','menu_items','menu_option_groups','menu_options','menu_promotions',
                             'menu_lists','menu_list_items','merchant_menu_lists',
                             'menu_item_local_overrides','menu_option_local_overrides']
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_menu_version ON %I', t);
        EXECUTE format(
            'CREATE TRIGGER trg_menu_version AFTER INSERT OR UPDATE OR DELETE ON %I
             FOR EACH ROW EXECUTE FUNCTION fn_subir_menu_version()', t);
    END LOOP;
END $$;

-- ============================================================
-- DW: la categoría del producto sale de su primera carta
-- ============================================================
-- `menu_items.category_id` ya no existe. dim_menu_item guarda un nombre de
-- categoría para los reportes por plato; se toma el de su primera carta.
CREATE OR REPLACE FUNCTION public.fn_sync_dim_menu_item()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
    v_category_name VARCHAR(80);
BEGIN
    SELECT mc.name INTO v_category_name
      FROM menu_list_items li
      JOIN menu_lists l ON l.id = li.list_id
      JOIN menu_categories mc ON mc.id = li.category_id
     WHERE li.item_id = NEW.id
     ORDER BY l.sort_order, l.created_at
     LIMIT 1;

    INSERT INTO dim_menu_item (menu_item_id, merchant_id, name, category_name, price)
    VALUES (NEW.id, NEW.merchant_id, NEW.name, v_category_name, NEW.price)
    ON CONFLICT (menu_item_id) DO UPDATE SET
        name = EXCLUDED.name, category_name = EXCLUDED.category_name, price = EXCLUDED.price;
    RETURN NEW;
END;
$function$;

-- Mover un producto de categoría cambia su nombre de categoría en el DW.
CREATE OR REPLACE FUNCTION fn_sync_dim_menu_item_categoria() RETURNS TRIGGER AS $$
BEGIN
    UPDATE menu_items SET name = name WHERE id = NEW.item_id;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS trg_sync_dim_menu_item_categoria ON menu_list_items;
CREATE TRIGGER trg_sync_dim_menu_item_categoria AFTER INSERT OR UPDATE OF category_id ON menu_list_items
    FOR EACH ROW EXECUTE FUNCTION fn_sync_dim_menu_item_categoria();

REVOKE EXECUTE ON FUNCTION fn_carta_del_local(UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_franjas_hoy(UUID, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_validar_dueno_producto() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_validar_item_de_carta() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_validar_carta_del_local() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_sync_dim_menu_item_categoria() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_grupo_por_defecto() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_carta_por_defecto() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_dueno_de_grupo_de_uno() FROM PUBLIC;

COMMIT;
