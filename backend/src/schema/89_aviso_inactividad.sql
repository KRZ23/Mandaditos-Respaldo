-- ============================================================
-- 89 · Aviso antes de quitar el mandado (2026-11-09)
-- ============================================================
-- El barrido le quita el mandado al repartidor que no llega al recojo a
-- tiempo (`liberarAsignadosMuertos`), y lo hacía sin avisar a nadie antes.
-- Ahora avisa unos minutos antes, una sola vez por entrega: esta columna dice
-- cuándo, para no repetir el aviso en cada pasada de 15 s.
--
-- Aditiva y nullable: no toca filas existentes.

ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS stale_warned_at TIMESTAMPTZ;
