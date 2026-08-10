-- Ciclo 42: tokens de refresco, para que nadie tenga que volver a loguear cada
-- 7 días. El acceso (JWT) dura 7 días; el refresco dura 30 y se ROTA en cada
-- uso: el viejo muere al instante y nace uno nuevo, así un token robado solo
-- sirve una vez.
--
-- Solo se guarda el SHA-256 del token en claro — mismo patrón que
-- `password_resets`: la tabla no le sirve a quien consiga una copia de la base.
--
-- `token_version` se copia de `users` al emitir. El refresh lo compara con el
-- valor actual en el momento de consumirse: un reset de contraseña (ciclo 31) o
-- una suspensión (ciclo 39) suben la versión, y todos los refresh emitidos
-- antes mueren por comparación, sin tocar esta tabla desde esas rutas.
CREATE TABLE refresh_tokens (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL UNIQUE,   -- SHA-256 hex del token en claro
    token_version INTEGER NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at TIMESTAMPTZ                     -- se marca al rotar; NULL = vigente
);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id) WHERE revoked_at IS NULL;
