-- ============================================================
-- Banner del comercio (2026-11-17)
-- ============================================================
-- El logo es un cuadrado chico; la ficha del local en la app necesita una
-- imagen ancha para la portada. El dueño la sube desde Configuración del panel
-- (POST /merchant/:id/banner). NULL = la app usa una foto de la carta.
BEGIN;

ALTER TABLE merchants ADD COLUMN IF NOT EXISTS banner_file_name VARCHAR(255);

COMMIT;
