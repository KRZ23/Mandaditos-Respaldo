-- ============================================================
-- 86 — INICIO DE SESIÓN CON GOOGLE (plan 90)
-- ============================================================
-- `google_sub` es el `sub` del idToken: la identidad estable de Google. El
-- correo puede cambiar; el sub no. Nunca se enlaza por correo sin que la
-- cuenta haya demostrado antes que controla el buzón (ciclo 76).
--
-- Una cuenta que solo entra con Google no tiene contraseña: `password_hash`
-- pasa a admitir NULL. `/auth/login` la rechaza igual (compara contra un hash
-- de relleno, mismo tiempo), y `/auth/forgot-password` puede darle una.
--
-- Ver plan/90-login-google.md.
-- ============================================================

BEGIN;

-- Antes del índice único por correo: si hubiera dos cuentas vivas con el mismo
-- correo en distinta caja, el CREATE fallaría con un mensaje críptico y el
-- despliegue se abortaría sin decir por qué. Así lo dice.
DO $$
DECLARE
  repetidos TEXT;
BEGIN
  SELECT string_agg(correo, ', ') INTO repetidos
    FROM (SELECT lower(email) AS correo FROM users
           WHERE deleted_at IS NULL GROUP BY 1 HAVING count(*) > 1) d;
  IF repetidos IS NOT NULL THEN
    RAISE EXCEPTION 'Hay cuentas vivas con el mismo correo (distinta caja): %. Resolverlas antes de aplicar 86_login_google.sql', repetidos;
  END IF;
END $$;

ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub VARCHAR(255);

COMMENT ON COLUMN users.google_sub IS
  'Plan 90. `sub` del idToken de Google. NULL = la cuenta no entra con Google. El borrado de cuenta lo limpia.';

CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_unico
    ON users (google_sub) WHERE google_sub IS NOT NULL;

ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;

-- Ninguna cuenta viva puede quedar sin ninguna credencial. Las lápidas del
-- ciclo 66 llevan password_hash = '!' y no entran por ninguna puerta.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_con_credencial;
ALTER TABLE users
  ADD CONSTRAINT users_con_credencial
  CHECK (password_hash IS NOT NULL OR google_sub IS NOT NULL);

-- El login ya busca por lower(email); esto lo garantiza. Sin él, Google podría
-- crear `ana@x.com` cuando existe `Ana@x.com`. Parcial: las lápidas reescriben
-- el correo, pero la regla queda explícita.
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_unico
    ON users (lower(email)) WHERE deleted_at IS NULL;

COMMIT;
