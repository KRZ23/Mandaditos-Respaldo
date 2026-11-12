-- ============================================================
-- 94 — Traspaso urgente (plan 93, fase 2)
-- ============================================================
-- Un mandado que vuelve a la bolsa con el encargo todavía en la moto de quien lo
-- soltó es un paquete sin dueño en la calle. `urgent_at` lo marca: la flota lo
-- ve primero y con la etiqueta URGENTE, los admins reciben aviso y pueden
-- asignarlo a mano tras coordinar con un repartidor. Se limpia al asignarse.
BEGIN;

ALTER TABLE orders ADD COLUMN IF NOT EXISTS urgent_at TIMESTAMPTZ;

COMMENT ON COLUMN orders.urgent_at IS
    'Plan 93: desde cuándo el mandado espera repartidor con urgencia (traspaso sin dueño). NULL al asignarse.';

CREATE INDEX IF NOT EXISTS orders_urgentes_idx
    ON orders (urgent_at) WHERE urgent_at IS NOT NULL AND status = 'PENDING_ASSIGNMENT';

COMMIT;
