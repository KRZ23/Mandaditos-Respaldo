-- ============================================================
-- 45 — ORDER AUDIT ENABLE RLS (recuperada)
-- ============================================================
-- ⚠ Este archivo NO se escribió acá: se RECUPERÓ de la historia de migraciones
-- de Supabase el 2026-08-18. Se había aplicado por MCP y nunca llegó al repo,
-- así que vivía en un solo sitio — si el proyecto de Supabase desaparecía, se
-- perdía con él.
--
-- RLS en order_audit: la auditoría no se consulta desde el cliente, solo desde el backend.
--
-- Va al final de la numeración a propósito: activar RLS sobre una tabla exige
-- que la tabla exista, y al final existen todas. El estado que deja es el mismo
-- que tenía la base, y así el orden de los archivos vuelve a ser replayable de
-- principio a fin.
-- ============================================================

-- `order_audit` era la única tabla de `public` con RLS deshabilitado, y
-- PostgREST la sirve: con la anon key —que viaja dentro del bundle de la app—
-- se podían leer los snapshots completos de pedidos cancelados (direcciones de
-- recojo y entrega, descripción, id del cliente).
--
-- Sin políticas = deny-all, igual que el resto de las tablas. No rompe nada:
-- todo el acceso real pasa por el pool `pg` del backend, que usa el rol
-- postgres y no está sujeto a RLS.
ALTER TABLE order_audit ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE order_audit IS
  'Snapshots de pedidos cerrados/cancelados (ciclo 18). RLS habilitado sin políticas a propósito: deny-all para PostgREST; el backend accede por el pool pg.';
