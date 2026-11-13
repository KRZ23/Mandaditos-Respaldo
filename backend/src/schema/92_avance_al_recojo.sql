-- ============================================================
-- 92 · Solo se quita el mandado a quien no avanza (2026-11-12)
-- ============================================================
-- El barrido le quitaba el mandado a todo repartidor que no llegaba al recojo
-- en 12 minutos, aunque fuera en camino: en una prueba se lo quitó en la
-- puerta del local, y le contó un abandono. Llegar tarde no es abandonar.
--
-- Ahora el barrido anota el avance: la distancia al recojo y cuándo se acercó
-- por última vez. Pasado el plazo, solo se libera la entrega que lleva un rato
-- sin acercarse; la que avanza solo recibe un "vas con demora".
--
-- `stale_release_at` guarda cuándo se le quitará, tal como se le avisó, para
-- que la app cuente el mismo reloj. Si vuelve a acercarse, el aviso se borra.
--
-- `arrive_by` es el plazo de llegada, calculado con la distancia que tenía el
-- repartidor al recojo cuando se le asignó: tres cuadras y medio pueblo no
-- pueden tener el mismo plazo. NULL = el plazo fijo de siempre.
--
-- Aditiva y nullable: no toca filas existentes.

ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS progress_dist_m INTEGER;
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS progress_at TIMESTAMPTZ;
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS stale_release_at TIMESTAMPTZ;
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS arrive_by TIMESTAMPTZ;
