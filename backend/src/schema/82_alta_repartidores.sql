-- ============================================================
-- 82 — ALTA DE REPARTIDORES DESDE EL PANEL (ciclo 85)
-- ============================================================
-- El repartidor ya no se registra solo: lo da de alta el admin y recibe un
-- enlace para crear su contraseña. Estas columnas dicen en qué punto está esa
-- invitación.
--
--   invited_at   IS NULL                       → la cuenta no la creó el panel
--   invited_at   NOT NULL, activated_at NULL   → invitación pendiente
--   activated_at NOT NULL                      → ya creó su contraseña
--
-- `activated_at` es lo que deja al panel pedir un enlace nuevo SOLO mientras la
-- invitación está pendiente. Si pudiera pedirlo siempre, cualquier admin podría
-- fijar la contraseña de un repartidor activo y entrar como él. Ya activa, la
-- cuenta se recupera con "olvidé mi contraseña", que va a su propio correo.
--
-- No hace falta tocar `password_resets`: el plazo de cada enlace ya vive en su
-- `expires_at`, y la invitación usa esa misma tabla con 72 horas en vez de 30
-- minutos.
-- ============================================================

BEGIN;

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS invited_by   UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS invited_at   TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ;

COMMENT ON COLUMN users.invited_by IS
    'Ciclo 85. El admin que creó la cuenta desde el panel. NULL = se registró sola.';
COMMENT ON COLUMN users.invited_at IS
    'Ciclo 85. Cuándo la creó el panel. Con activated_at NULL, la invitación está pendiente.';
COMMENT ON COLUMN users.activated_at IS
    'Ciclo 85. Cuándo la persona invitada creó su contraseña. Lo escribe resetPassword().';

-- Una cuenta no puede estar activada sin haber sido invitada.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'users_activacion_tras_invitacion'
    ) THEN
        ALTER TABLE users ADD CONSTRAINT users_activacion_tras_invitacion
            CHECK (activated_at IS NULL OR invited_at IS NOT NULL);
    END IF;
END $$;

COMMIT;
