-- ============================================================
-- 40 — COURIER: RLS EN LAS TABLAS NUEVAS (ciclo 44)
-- ============================================================
-- Una tabla nueva en el schema `public` de Supabase **nace expuesta**:
-- PostgREST la publica y la anon key la lee y la escribe. Los ciclos
-- anteriores ya tropezaron con esto —de ahí las migraciones `08_enable_rls` y
-- `rls_deny_all_newer_tables`— y las trece tablas del ciclo 44 nacieron igual
-- de abiertas.
--
-- El patrón de la casa es `order_audit`: **RLS activado y NINGUNA política**.
-- Sin políticas, PostgREST no puede leer ni escribir nada; el backend Express
-- entra por `DATABASE_URL` con el rol del pooler, que no pasa por RLS. Es
-- deliberado: quien decide qué ve cada quien es `mapOrder(row, viewer?)` y las
-- rutas, no una política SQL duplicada que se olvidaría de actualizar.
--
-- El catálogo es público en la app, sí, pero se sirve por la API con sus
-- reglas —comercio ACTIVE, abierto, dentro de horario y de radio—, no
-- abriendo la tabla entera a internet.
-- ============================================================

ALTER TABLE merchants            ENABLE ROW LEVEL SECURITY;
ALTER TABLE merchant_users       ENABLE ROW LEVEL SECURITY;
ALTER TABLE merchant_hours       ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_categories      ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_items           ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_option_groups   ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_options         ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_promotions      ENABLE ROW LEVEL SECURITY;
ALTER TABLE promo_redemptions    ENABLE ROW LEVEL SECURITY;
ALTER TABLE merchant_orders      ENABLE ROW LEVEL SECURITY;
ALTER TABLE merchant_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE merchant_incidents   ENABLE ROW LEVEL SECURITY;
ALTER TABLE merchant_reviews     ENABLE ROW LEVEL SECURITY;

-- Comprobación: si alguna quedó fuera, esto lo dice en el momento de correr el
-- archivo en vez de dentro de seis meses en una auditoría.
DO $$
DECLARE abiertas TEXT;
BEGIN
    SELECT string_agg(c.relname, ', ') INTO abiertas
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relkind = 'r'
       AND c.relrowsecurity = false
       AND c.relname IN (
           'merchants','merchant_users','merchant_hours','menu_categories',
           'menu_items','menu_option_groups','menu_options','menu_promotions',
           'promo_redemptions','merchant_orders','merchant_order_items',
           'merchant_incidents','merchant_reviews'
       );
    IF abiertas IS NOT NULL THEN
        RAISE EXCEPTION 'Tablas del ciclo 44 sin RLS: %', abiertas;
    END IF;
END $$;
