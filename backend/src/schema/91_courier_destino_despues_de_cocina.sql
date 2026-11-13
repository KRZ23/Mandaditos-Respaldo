-- Courier nuevo: comprar primero, confirmar destino cuando el local marca listo.
-- Los pedidos anteriores conservan su dirección y el comportamiento ya confirmado.
BEGIN;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_delivery_pending BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN orders.courier_delivery_pending IS 'Courier: falta confirmar destino tras READY; no se publica a la flota hasta confirmarlo.';
COMMIT;
