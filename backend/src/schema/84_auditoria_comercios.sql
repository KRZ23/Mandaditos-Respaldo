-- ============================================================
-- 84 — LA AUDITORÍA ACEPTA LAS ACCIONES SOBRE COMERCIOS
-- ============================================================
-- `admin_audit.target_type` nació en el ciclo 39 con
-- CHECK (target_type IN ('ORDER','USER','DOCUMENT')), y el panel de comercios
-- (ciclo 44, `routes/adminMerchants.ts`) audita con 'MERCHANT': crear, editar,
-- aprobar, suspender y restaurar un comercio. Ningún archivo amplió el CHECK.
--
-- Como esas rutas auditan DESPUÉS de escribir, la acción ocurría y la respuesta
-- era 500: el admin veía un error por algo que sí había hecho, reintentaba y lo
-- repetía, y de ninguna de esas acciones quedaba constancia.
--
-- Solo se toca si el CHECK actual no admite 'MERCHANT'. Si alguien ya lo
-- amplió a mano en una base —quizá con más valores que estos cuatro—, se deja
-- como está: reemplazarlo podría quitarle valores que ya usa.
--
-- Producción ya lo tenía (comprobado el 2026-10-29: alguien lo amplió a mano y
-- ningún archivo lo registró). Ahí este archivo no hace nada; existe para que
-- una base reconstruida desde `src/schema/` no vuelva a tener el 500.
-- ============================================================

BEGIN;

DO $$
DECLARE
    v_def text;
BEGIN
    SELECT pg_get_constraintdef(oid) INTO v_def
      FROM pg_constraint
     WHERE conrelid = 'admin_audit'::regclass
       AND conname = 'admin_audit_target_type_check';

    IF v_def IS NULL OR v_def NOT LIKE '%MERCHANT%' THEN
        ALTER TABLE admin_audit DROP CONSTRAINT IF EXISTS admin_audit_target_type_check;
        ALTER TABLE admin_audit ADD CONSTRAINT admin_audit_target_type_check
            CHECK (target_type IN ('ORDER', 'USER', 'DOCUMENT', 'MERCHANT'));
    END IF;
END $$;

COMMIT;
