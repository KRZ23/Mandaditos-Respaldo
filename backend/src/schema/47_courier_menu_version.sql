-- ============================================================
-- 47 — COURIER: `menu_version` SE SUBE SOLA (ciclo 44)
-- ============================================================
-- El carrito del cliente guarda la versión de carta que vio, y el checkout la
-- compara: si cambió y afecta a algo suyo, responde 409 con el diff en vez de
-- cobrar y avisar después.
--
-- Ese mecanismo vale exactamente lo que valga la disciplina de subir el número
-- en cada escritura. Y esa disciplina, dejada en manos de las rutas, se rompe
-- el día que alguien añade un endpoint nuevo y no se acuerda — que es el día
-- que un cliente paga un precio viejo y nadie entiende cómo.
--
-- Así que no lo hacen las rutas: lo hace la base. Un trigger por tabla del
-- catálogo, y el número sube aunque el cambio venga de un `UPDATE` a mano en
-- psql.
-- ============================================================

CREATE OR REPLACE FUNCTION fn_subir_menu_version() RETURNS TRIGGER AS $$
DECLARE
    v_merchant_id UUID;
    v_fila RECORD;
BEGIN
    -- En DELETE la fila viva es OLD; en el resto, NEW.
    v_fila := COALESCE(NEW, OLD);

    -- De dónde sale el comercio depende de la tabla: las de primer nivel lo
    -- llevan encima, las opciones hay que subirlas por el grupo y el producto.
    CASE TG_TABLE_NAME
        WHEN 'menu_categories', 'menu_items', 'menu_promotions' THEN
            v_merchant_id := v_fila.merchant_id;
        WHEN 'menu_option_groups' THEN
            SELECT i.merchant_id INTO v_merchant_id
              FROM menu_items i WHERE i.id = v_fila.item_id;
        WHEN 'menu_options' THEN
            SELECT i.merchant_id INTO v_merchant_id
              FROM menu_option_groups g
              JOIN menu_items i ON i.id = g.item_id
             WHERE g.id = v_fila.group_id;
    END CASE;

    IF v_merchant_id IS NOT NULL THEN
        UPDATE merchants SET menu_version = menu_version + 1 WHERE id = v_merchant_id;
    END IF;

    RETURN NULL;  -- AFTER trigger: lo que devuelva da igual
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

COMMENT ON FUNCTION fn_subir_menu_version() IS
    'Ciclo 44. Sube merchants.menu_version en cada escritura de catálogo. Va en la base y no en las rutas para que una ruta nueva no pueda olvidarlo.';

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['menu_categories','menu_items','menu_option_groups','menu_options','menu_promotions']
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_menu_version ON %I', t);
        EXECUTE format(
            'CREATE TRIGGER trg_menu_version AFTER INSERT OR UPDATE OR DELETE ON %I
             FOR EACH ROW EXECUTE FUNCTION fn_subir_menu_version()', t);
    END LOOP;
END $$;
