-- ============================================================
-- 96 — Tarifa de servicio: la comisión de la pasarela la paga quien causa el cobro
-- ============================================================
-- Mercado Pago descuenta su comisión de la cuenta del comercio (S/1.18 + 4.13 %
-- medido en el sandbox). Para que al comercio le llegue el precio de su carta,
-- `charged_amount` pasa a ser comida + tarifa de servicio, y esa tarifa queda en
-- su propia columna para que la cuenta siga cuadrando:
--
--     items_subtotal − discount_amount + gateway_fee = charged_amount
--
-- `mp_fee` y `mp_net_received` guardan lo que Mercado Pago REALMENTE descontó,
-- para comprobar que la tarifa cubre y recalibrarla si hace falta.
--
-- Reembolsos: Mercado Pago NO devuelve su comisión al reembolsar (el pago
-- reembolsado del sandbox sigue mostrando la suya). Por eso quién falló decide
-- quién la absorbe, y `CLIENT` entra como culpa y como quien paga.
BEGIN;

ALTER TABLE merchant_charges
    ADD COLUMN IF NOT EXISTS gateway_fee NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (gateway_fee >= 0),
    ADD COLUMN IF NOT EXISTS mp_fee NUMERIC(10,2),
    ADD COLUMN IF NOT EXISTS mp_net_received NUMERIC(10,2);

COMMENT ON COLUMN merchant_charges.gateway_fee IS
    'Tarifa de servicio incluida en charged_amount: cubre la comisión de la pasarela. 0 en QR manual y en pedidos anteriores al ciclo 92.';
COMMENT ON COLUMN merchant_charges.mp_fee IS
    'Comisión que Mercado Pago descontó de verdad (fee_details). NULL hasta que el pago se confirma.';

ALTER TABLE refunds DROP CONSTRAINT IF EXISTS refunds_fault_check;
ALTER TABLE refunds ADD CONSTRAINT refunds_fault_check
    CHECK (fault IN ('MERCHANT','DRIVER','PLATFORM','CLIENT'));
ALTER TABLE refunds DROP CONSTRAINT IF EXISTS refunds_borne_by_check;
ALTER TABLE refunds ADD CONSTRAINT refunds_borne_by_check
    CHECK (borne_by IN ('MERCHANT','PLATFORM','CLIENT'));

COMMIT;
