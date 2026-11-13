-- ============================================================
-- 93 — Pedido rápido: el comercio sin cocina no hace esperar (plan 93, fase 1)
-- ============================================================
-- El checkout nuevo de Courier (2026-11-11) deja el destino para cuando la cocina
-- marca LISTO. Para una farmacia o una licorería eso es una espera que no existe:
-- el producto se baja del estante. Al confirmarse el pago, su pedido pasa solo a
-- READY y el cliente puede poner la dirección de inmediato.
--
-- `ready_auto` distingue ese READY del que marca una persona. Sin él, Finanzas
-- compararía "cocina real vs prometida" con un READY instantáneo y toda farmacia
-- aparecería con cero minutos de cocina y sin un solo retraso.
BEGIN;

ALTER TABLE merchant_orders
    ADD COLUMN IF NOT EXISTS ready_auto BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN merchant_orders.ready_auto IS
    'Plan 93: READY puesto por el sistema al pagarse (comercio sin cocina), no por el local. Finanzas no lo cuenta como cocina.';

COMMIT;
