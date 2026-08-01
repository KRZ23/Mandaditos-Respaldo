-- ============================================================
-- MANDADITOS SAC - MÉTODO DE PAGO EN LA ORDEN
-- El cliente elige cómo pagará al crear el mandado (YAPE, PLIN,
-- TARJETA o EFECTIVO). El cobro lo gestiona externamente el
-- repartidor + quien recibe; la app solo registra el método.
-- Las pasarelas (Stripe/TAYPI) quedan en standby, sin exponerse.
-- ============================================================
-- Aditivo: no toca el flujo existente.

ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method VARCHAR(20) NOT NULL DEFAULT 'EFECTIVO'
  CHECK (payment_method IN ('YAPE', 'PLIN', 'TARJETA', 'EFECTIVO'));
