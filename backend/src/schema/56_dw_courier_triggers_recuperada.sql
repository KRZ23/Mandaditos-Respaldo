-- ============================================================
-- 56 — Triggers del DW de courier (recuperada)
-- ============================================================
-- ⚠ Este archivo NO se escribió acá: se RECUPERÓ de la base de producción el
-- 2026-09-25 con pg_get_functiondef / pg_get_triggerdef. Las tres funciones y
-- sus triggers se habían aplicado por fuera del repo y no quedaron en ningún
-- archivo, ni en la historia de migraciones de Supabase.
--
-- Se descubrió al probar el esquema sobre el Postgres de Railway: el 57 les
-- hace REVOKE y fallaba con "function fn_sincronizar_merchant_data() does not
-- exist". El replay no lo había detectado antes porque compara columnas, no
-- funciones ni triggers. Sin este archivo, una base reconstruida desde el repo
-- dejaba el DW de courier sin alimentar —dim_merchant y dim_menu_item vacías,
-- fact_pedidos sin merchant_key— sin ningún error.
--
-- Va como 56 y no al final: el 57 las referencia, y todo lo que usan (merchants
-- 37, menu_items 38, dim_merchant / dim_menu_item / merchant_key 53) ya existe.
-- Idempotente: aplicarlo sobre producción no cambia nada.
-- ============================================================

-- Mantiene dim_merchant al día con cada alta o cambio de comercio.
CREATE OR REPLACE FUNCTION public.fn_sync_dim_merchant()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
    INSERT INTO dim_merchant (merchant_id, name, kind, address, commission_rate)
    VALUES (NEW.id, NEW.name, NEW.kind, NEW.address, NEW.commission_rate)
    ON CONFLICT (merchant_id) DO UPDATE SET
        name = EXCLUDED.name, kind = EXCLUDED.kind,
        address = EXCLUDED.address, commission_rate = EXCLUDED.commission_rate;
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE TRIGGER trg_sync_dim_merchant
    AFTER INSERT OR UPDATE ON public.merchants
    FOR EACH ROW EXECUTE FUNCTION fn_sync_dim_merchant();

-- Mantiene dim_menu_item al día, con el nombre de la categoría desnormalizado.
CREATE OR REPLACE FUNCTION public.fn_sync_dim_menu_item()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
    v_category_name VARCHAR(80);
BEGIN
    SELECT mc.name INTO v_category_name
    FROM menu_categories mc WHERE mc.id = NEW.category_id;

    INSERT INTO dim_menu_item (menu_item_id, merchant_id, name, category_name, price)
    VALUES (NEW.id, NEW.merchant_id, NEW.name, v_category_name, NEW.price)
    ON CONFLICT (menu_item_id) DO UPDATE SET
        name = EXCLUDED.name, category_name = EXCLUDED.category_name, price = EXCLUDED.price;
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE TRIGGER trg_sync_dim_menu_item
    AFTER INSERT OR UPDATE ON public.menu_items
    FOR EACH ROW EXECUTE FUNCTION fn_sync_dim_menu_item();

-- Asigna merchant_key en fact_pedidos a cada pedido de courier. Si el comercio
-- todavía no está en dim_merchant, lo da de alta en el momento.
CREATE OR REPLACE FUNCTION public.fn_sincronizar_merchant_data()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
    v_merchant_key INTEGER;
BEGIN
    IF NEW.merchant_id IS NULL THEN RETURN NEW; END IF;

    SELECT merchant_key INTO v_merchant_key
    FROM dim_merchant WHERE merchant_id = NEW.merchant_id;

    IF v_merchant_key IS NULL THEN
        INSERT INTO dim_merchant (merchant_id, name, kind, address, commission_rate)
        SELECT id, name, kind, address, commission_rate
        FROM merchants WHERE id = NEW.merchant_id
        RETURNING merchant_key INTO v_merchant_key;
    END IF;

    UPDATE fact_pedidos SET merchant_key = v_merchant_key
    WHERE pedido_id_original = NEW.id;

    RETURN NEW;
END;
$function$;

CREATE OR REPLACE TRIGGER trg_sincronizar_merchant_data
    AFTER INSERT OR UPDATE ON public.orders
    FOR EACH ROW EXECUTE FUNCTION fn_sincronizar_merchant_data();
