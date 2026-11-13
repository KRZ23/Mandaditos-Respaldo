-- ============================================================
-- 88 · DNI y fecha de nacimiento en el registro (2026-11-09)
-- ============================================================
-- El registro pide ahora el DNI —una cuenta por persona— y la fecha de
-- nacimiento —el servicio es para mayores de 18 (política de privacidad,
-- sección "Menores")—.
--
-- Todo aditivo y sin romper lo que ya existe:
-- - Las dos columnas aceptan NULL. Las cuentas de antes, las que crea el panel
--   (repartidores, comercios) y las de "Continuar con Google" no las tienen, y
--   no se les inventa nada. La obligación vive en `POST /auth/register`.
-- - El DNI es único solo entre las cuentas vivas: una cuenta borrada (lápida
--   del ciclo 66) lo libera, y además el borrado lo pone en NULL.
-- - La edad NO se guarda: se calcula de la fecha cada vez, porque cambia sola.
--
-- El formato se comprueba también aquí, no solo en la API: lo que entre por
-- otro lado (un script, el panel mañana) tiene que cumplir lo mismo.

BEGIN;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS dni        VARCHAR(8),
  ADD COLUMN IF NOT EXISTS birth_date DATE;

COMMENT ON COLUMN users.dni IS
  'DNI peruano, 8 dígitos. Único entre cuentas vivas (users_dni_unico). NULL en cuentas anteriores al 2026-11-09, del panel y de Google. PII: el borrado de cuenta lo limpia.';
COMMENT ON COLUMN users.birth_date IS
  'Fecha de nacimiento declarada en el registro. La edad se calcula, no se guarda. PII: el borrado de cuenta la limpia.';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_dni_formato') THEN
    ALTER TABLE users ADD CONSTRAINT users_dni_formato
      CHECK (dni IS NULL OR dni ~ '^[0-9]{8}$');
  END IF;
  -- Solo el piso: "mayor de 18" depende de hoy y un CHECK no puede usar now().
  -- Esa regla la aplica la API.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_birth_date_rango') THEN
    ALTER TABLE users ADD CONSTRAINT users_birth_date_rango
      CHECK (birth_date IS NULL OR birth_date >= DATE '1900-01-01');
  END IF;
END $$;

-- Una cuenta viva por DNI. El nombre lo usa la API para distinguir este choque
-- del de correo (los dos llegan como 23505).
CREATE UNIQUE INDEX IF NOT EXISTS users_dni_unico
  ON users (dni)
  WHERE dni IS NOT NULL AND deleted_at IS NULL;

COMMIT;
