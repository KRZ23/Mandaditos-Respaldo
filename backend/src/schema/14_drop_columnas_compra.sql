-- ============================================================
-- MANDADITOS SAC - Ciclo 19: limpieza diferida
-- ============================================================
-- NO EJECUTAR JUNTO CON 12_modelo_recojo.sql.
--
-- Requisitos antes de correrlo:
--   1. `SELECT count(*) FROM orders WHERE estimated_budget IS NOT NULL` = 0
--      (o los pedidos que quedan ya están cerrados y no se consultan).
--   2. Las tres Edge Functions ya no leen las columnas — verificado:
--      `grep -rn "estimated_budget\|actual_product_cost" supabase/functions/`
--      sin resultados. Usan `select("*")`, que sobrevive al DROP.
--   3. La app desplegada no muestra "Presupuesto" en ninguna pantalla.
--
-- `order_audit.snapshot` es JSONB: los snapshots viejos conservan los campos
-- aunque la columna desaparezca. Ninguna vista cuelga de `orders` — las de
-- `04_vistas_reportes.sql` salen de `fact_pedidos`—, así que el DROP no
-- arrastra nada.

BEGIN;

ALTER TABLE orders DROP COLUMN IF EXISTS estimated_budget;
ALTER TABLE orders DROP COLUMN IF EXISTS actual_product_cost;

COMMIT;
