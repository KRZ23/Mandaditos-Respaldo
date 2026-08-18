-- ============================================================
-- 41 — COURIER: EL ROL MERCHANT (ciclo 44)
-- ============================================================
-- El panel del comercio entra por el mismo `/auth/login` que todo el mundo:
-- una tabla de usuarios, un rol más. Lo alternativo —una tabla de cuentas
-- aparte— duplicaría contraseñas, reset de contraseña, refresh tokens,
-- suspensiones y `token_version`, cinco mecanismos que ya funcionan.
--
-- A qué comercio pertenece NO va en `users`: va en `merchant_users`, porque una
-- persona puede llevar dos locales. Por la misma razón el JWT no lleva
-- `merchantId` — un claim fijo obligaría a re-loguearse para cambiar de local.
--
-- Un MERCHANT hereda gratis lo que ya existe: `account_status` para
-- suspenderlo (ciclo 39), `suspended_until` para hacerlo con plazo (ciclo 43) y
-- `token_version` para matarle las sesiones al resetear la contraseña.
-- ============================================================

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;

ALTER TABLE users ADD CONSTRAINT users_role_check
    CHECK (role IN ('CLIENT','DRIVER','PLATFORM_ADMIN','MERCHANT'));

COMMENT ON COLUMN users.role IS
    'CLIENT / DRIVER / PLATFORM_ADMIN / MERCHANT (ciclo 44). El rol MERCHANT solo dice que esta persona opera un comercio; CUÁL comercio lo dice merchant_users, porque puede llevar más de uno.';

-- Un comercio sin ningún OWNER es un comercio al que nadie puede entrar, y el
-- escalado de avisos no tendría a quién avisar. No se puede expresar como
-- CHECK —mira otra tabla—, así que queda como consulta de auditoría para el
-- panel admin.
--
--   SELECT m.id, m.name FROM merchants m
--    WHERE NOT EXISTS (SELECT 1 FROM merchant_users mu
--                       WHERE mu.merchant_id = m.id AND mu.merchant_role = 'OWNER');
