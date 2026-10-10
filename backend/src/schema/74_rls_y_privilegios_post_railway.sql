-- ============================================================
-- 74 — RLS y privilegios que la migración a Railway dejó atrás
-- ============================================================
-- Lo encontró perf/verificar_bd.sql (2026-10-07) sobre la copia local de
-- producción, restaurada con el mismo procedimiento que Railway:
--
-- 1. `pg_restore --no-privileges` (infra/postgres/README.md) no restaura los
--    REVOKE: las 12 funciones internas que el 57 le había quitado a PUBLIC
--    volvieron a ser ejecutables por cualquier rol.
-- 2. `driver_shift_subscriptions` (60) y `account_deletion_requests` (66)
--    nacieron después del 57 y nadie les activó RLS.
--
-- Hoy no hay forma de explotarlo: la base solo escucha en la red privada de
-- Railway y el único rol es `postgres`, dueño de todo. Es la defensa en
-- profundidad que el 57 dejó escrita, y tiene que seguir siendo cierta el día
-- que exista un segundo rol (réplica de lectura, BI, un panel).
--
-- Numerado 74 porque el 72 y el 73 ya existen en las ramas
-- feat-chat-reportes-y-notificaciones y feat-verificacion-correo (y sus tablas
-- ya están en producción).
--
-- Idempotente: se puede correr de nuevo sin efecto.
-- ============================================================

ALTER TABLE driver_shift_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_deletion_requests ENABLE ROW LEVEL SECURITY;

-- Mismo criterio que el 57: lo interno no se ejecuta desde fuera. pg_cron y el
-- backend corren como `postgres` (dueño), al que el REVOKE no le alcanza.
DO $$
DECLARE f regprocedure;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname LIKE 'fn\_%'
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
  END LOOP;
END $$;
