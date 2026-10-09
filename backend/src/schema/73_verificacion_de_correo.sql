-- ============================================================
-- Ciclo 76, fase B — Verificación de correo por código
-- ============================================================
-- El registro creaba la cuenta y devolvía la sesión en la misma respuesta:
-- cualquiera podía registrarse con un correo ajeno. Y eso es lo que hace
-- peligroso el login con Google (fase C): si alguien registra
-- `victima@gmail.com` con su contraseña y después la víctima entra con Google,
-- la contraseña del intruso seguiría abriendo la cuenta.

-- ── 1. Estado de verificación ──
--
-- Dos columnas y no una: las cuentas existentes no se verifican (decisión del
-- dueño). Marcarlas con `email_verified_at = created_at` diría que se
-- verificaron, y no es cierto. `email_verification_required` dice lo que de
-- verdad pasa: esta cuenta TIENE que verificar. Con DEFAULT false, todas las
-- filas existentes —y las altas de comercios que hace el admin— quedan exentas
-- sin tocarlas; solo el registro público la pone en true.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verification_required BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN users.email_verified_at IS
  'Ciclo 76. Cuándo demostró el buzón: con el código, al completar un reset de contraseña o (fase C) con Google.';
COMMENT ON COLUMN users.email_verification_required IS
  'Ciclo 76. true = no recibe sesión hasta verificar. false = exenta (cuentas previas al ciclo 76 y altas del admin).';

-- El barrido de cuentas abandonadas busca justo estas.
CREATE INDEX IF NOT EXISTS idx_users_sin_verificar
    ON users (created_at)
 WHERE email_verification_required AND email_verified_at IS NULL AND deleted_at IS NULL;

-- ── 2. El código vigente ──
--
-- Una fila por usuario: pedir un código nuevo REEMPLAZA al anterior, que deja
-- de servir. El código se guarda como HMAC-SHA256 con un secreto del servidor,
-- nunca en claro: con un hash simple, el millón de combinaciones de 6 dígitos
-- se recorre en milisegundos si la tabla se filtra.
CREATE TABLE IF NOT EXISTS email_verifications (
    user_id       UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    code_hash     TEXT        NOT NULL,
    expires_at    TIMESTAMPTZ NOT NULL,
    attempts      INT         NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    last_sent_at  TIMESTAMPTZ NOT NULL
);

COMMENT ON TABLE email_verifications IS
  'Ciclo 76. Código de verificación vigente (HMAC). 10 minutos de vida, 5 intentos, reenvío cada 2 minutos.';

ALTER TABLE email_verifications ENABLE ROW LEVEL SECURITY;
