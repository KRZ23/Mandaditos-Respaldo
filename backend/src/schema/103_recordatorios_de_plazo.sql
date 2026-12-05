-- ============================================================
-- 103 · Recordatorios antes de quitar el mandado (2026-12-05)
-- ============================================================
-- El repartidor recibía un solo aviso antes de perder el mandado. Ahora, ya
-- avisado, se le recuerda cuando le quedan 3 y 1 minutos.
--
-- `stale_reminded_min`: el último recordatorio que se le mandó (3 o 1), para
-- no repetirlo en cada vuelta del barrido. NULL = ninguno.
-- `stale_reason`: por qué se le avisó ('offline' | 'sin_avanzar'). Con eso el
-- barrido retira el aviso de "no recibimos tu ubicación" cuando el GPS vuelve.
--
-- Aditiva y nullable: no toca filas existentes.
BEGIN;

ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS stale_reminded_min SMALLINT;
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS stale_reason VARCHAR(20);

COMMIT;
