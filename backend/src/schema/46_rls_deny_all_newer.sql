-- ============================================================
-- 46 — RLS DENY ALL NEWER TABLES (recuperada)
-- ============================================================
-- ⚠ Este archivo NO se escribió acá: se RECUPERÓ de la historia de migraciones
-- de Supabase el 2026-08-18. Se había aplicado por MCP y nunca llegó al repo,
-- así que vivía en un solo sitio — si el proyecto de Supabase desaparecía, se
-- perdía con él.
--
-- RLS en las tablas que fueron naciendo después, con el mismo criterio: activado y sin políticas.
--
-- Va al final de la numeración a propósito: activar RLS sobre una tabla exige
-- que la tabla exista, y al final existen todas. El estado que deja es el mismo
-- que tenía la base, y así el orden de los archivos vuelve a ser replayable de
-- principio a fin.
-- ============================================================

ALTER TABLE order_bids ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_resets ENABLE ROW LEVEL SECURITY;
ALTER TABLE dim_categorias_encargo ENABLE ROW LEVEL SECURITY;
