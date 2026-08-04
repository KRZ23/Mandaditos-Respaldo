-- ============================================================
-- CICLO 31 — Recuperación de contraseña
-- ============================================================
-- Depende de: 00_oltp_base.sql (users)
--
-- 1. password_resets: tokens de un solo uso. En la tabla vive solo el SHA-256
--    del token; el token en claro viaja en el correo y muere en la memoria.
-- 2. users.token_version: cada reset invalida los JWT emitidos antes. El token
--    lleva la versión al firmarse y la verificación la compara contra la base.

ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0;

CREATE TABLE password_resets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMP NOT NULL,
    used_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT now()
);

-- La única consulta con el token es la que lo busca por su hash para
-- consumirlo. Que el índice sea sobre el hash hace ese lookup directo.
CREATE INDEX password_resets_user_idx ON password_resets (user_id);

-- RLS activada sin políticas = denegar todo al rol anon; el backend entra
-- con el rol de servicio, que la ignora (mismo patrón que users/orders).
ALTER TABLE password_resets ENABLE ROW LEVEL SECURITY;
