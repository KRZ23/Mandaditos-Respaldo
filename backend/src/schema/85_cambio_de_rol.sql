-- ============================================================
-- 85 — UN REPARTIDOR PUEDE PASAR A MODO CLIENTE (ciclo 89)
-- ============================================================
-- `role` mezclaba dos cosas: lo que la persona ES —repartidor habilitado, con
-- documentos y turnos— y cómo está usando la app AHORA. Se separan:
--
--   is_driver   lo habilitó el admin como repartidor. Solo lo escribe el panel.
--   role        el modo actual: CLIENT o DRIVER. Lo cambia la persona con
--               POST /auth/switch-role, solo si is_driver.
--
-- `role` sigue siendo lo que lee todo el código (JWT, requireRole, la app), así
-- que esto no cambia ningún permiso existente.
--
-- La adenda de repartidor (custodia, traspaso, soltar, cobro) es parte de los
-- términos que acepta un repartidor, y un cliente convertido nunca la vio:
-- driver_terms_version guarda la versión aceptada DESDE el modo repartidor.
--
-- Ver plan/89-cambio-de-rol.md.
-- ============================================================

BEGIN;

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS is_driver BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS driver_terms_version VARCHAR(20),
    ADD COLUMN IF NOT EXISTS driver_terms_accepted_at TIMESTAMPTZ;

COMMENT ON COLUMN users.is_driver IS
    'Ciclo 89. Habilitado como repartidor por el admin. role es el modo actual (CLIENT o DRIVER).';
COMMENT ON COLUMN users.driver_terms_version IS
    'Ciclo 89. Versión de los términos aceptada desde el modo repartidor, con su adenda.';

-- Los repartidores de hoy: habilitados, y con la adenda aceptada si aceptaron
-- los términos (en su modo solo existía la versión con adenda).
UPDATE users
   SET is_driver = true,
       driver_terms_version = COALESCE(driver_terms_version, terms_version),
       driver_terms_accepted_at = COALESCE(driver_terms_accepted_at, terms_accepted_at)
 WHERE role = 'DRIVER' AND NOT is_driver;

-- Una cuenta que NACE repartidora (alta del panel, seeds, pruebas) nace
-- habilitada: sin esto, cada INSERT con role = 'DRIVER' tendría que acordarse
-- de is_driver y el CHECK de abajo lo rechazaría. Solo en el INSERT: después,
-- pasar a DRIVER sin estar habilitado es justo lo que el CHECK tiene que frenar.
CREATE OR REPLACE FUNCTION fn_repartidor_nace_habilitado() RETURNS TRIGGER AS $$
BEGIN
    IF NEW.role = 'DRIVER' THEN
        NEW.is_driver := true;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_repartidor_nace_habilitado ON users;
CREATE TRIGGER trg_repartidor_nace_habilitado BEFORE INSERT ON users
    FOR EACH ROW EXECUTE FUNCTION fn_repartidor_nace_habilitado();

REVOKE EXECUTE ON FUNCTION fn_repartidor_nace_habilitado() FROM PUBLIC;

-- El modo repartidor no se alcanza por ninguna otra vía.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_modo_repartidor_habilitado') THEN
        ALTER TABLE users ADD CONSTRAINT users_modo_repartidor_habilitado
            CHECK (role <> 'DRIVER' OR is_driver);
    END IF;
END $$;

-- El filtro "Repartidores" del panel y Finanzas buscan por acá.
CREATE INDEX IF NOT EXISTS users_repartidores_idx ON users (id) WHERE is_driver;

COMMIT;
