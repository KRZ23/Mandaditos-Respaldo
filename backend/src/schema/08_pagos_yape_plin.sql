-- ============================================================
-- MANDADITOS SAC - PAGOS YAPE/PLIN (TAYPI QR)
-- Cambio 2: pagos QR interoperables (CCE) como método alternativo
-- a la tarjeta (Stripe).
-- ============================================================
-- Aditivo: no toca el flujo Stripe existente.

-- Método de pago elegido por el cliente: CARD (Stripe) | QR (TAYPI)
ALTER TABLE payments ADD COLUMN IF NOT EXISTS payment_method VARCHAR(20) DEFAULT 'CARD';

-- Proveedor que procesó el pago: STRIPE | TAYPI
ALTER TABLE payments ADD COLUMN IF NOT EXISTS provider VARCHAR(20) DEFAULT 'STRIPE';

-- ID del pago en el proveedor (session de Stripe o payment_id de TAYPI)
ALTER TABLE payments ADD COLUMN IF NOT EXISTS provider_payment_id VARCHAR(255);

-- Billetera con la que pagó el cliente (yape, plin, bcp, bbva, ...)
ALTER TABLE payments ADD COLUMN IF NOT EXISTS payer_wallet VARCHAR(20);

-- Vencimiento del QR TAYPI (15 minutos desde la creación)
ALTER TABLE payments ADD COLUMN IF NOT EXISTS expires_at TIMESTAMP;

-- Índice para consulta idempotente por provider_payment_id
CREATE INDEX IF NOT EXISTS idx_payments_provider_payment_id
    ON payments (provider_payment_id);
