-- ============================================================
-- 65 — Foto de perfil (ciclo 64)
-- ============================================================
-- El nombre del archivo, no la imagen: los bytes viven en `uploads/` con el
-- resto, y la columna solo apunta. Mismo patrón que `merchants.logo_file_name`.
--
-- El nombre lo genera el servidor (`generateAvatarFilename`), nunca el cliente:
-- un nombre elegido por quien sube convierte la columna en un puntero libre a
-- cualquier archivo del directorio.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS photo_file_name VARCHAR(255);

COMMENT ON COLUMN users.photo_file_name IS
  'Ciclo 64. Archivo de la foto de perfil en uploads/. NULL = sin foto, y la app pinta la inicial.';
