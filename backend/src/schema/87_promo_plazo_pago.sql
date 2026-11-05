-- ============================================================
-- 87 · La promoción con cupo se reserva 10 minutos para pagar (plan 92)
-- ============================================================
-- Un pedido de Courier sin pagar quema su cupo de promoción desde que se crea
-- (`promo_redemptions`) y lo retenía hasta vencer solo a los 35 min. Ahora, si
-- usó una promo con cupo limitado, tiene 10 min para pagar (más 5 de gracia si
-- empezó a pagar antes); si no, pierde esas promos, el cupo vuelve y el pedido
-- sigue vivo con el precio completo.
--
-- Todo aditivo. Las columnas quedan en NULL en los pedidos sin promo con cupo.

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS promo_pay_deadline   TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS promo_pay_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS promo_expired_at     TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS promo_before_expiry  JSONB;

COMMENT ON COLUMN orders.promo_pay_deadline IS
  'Plan 92. Hasta cuándo se reservan las promos con cupo si no se paga. NULL = el pedido no usó promos con cupo.';
COMMENT ON COLUMN orders.promo_pay_started_at IS
  'Plan 92. Primer intento de pago antes del plazo (pedir el link, cobrar con Yape o abrir el QR). Da la gracia una sola vez.';
COMMENT ON COLUMN orders.promo_expired_at IS
  'Plan 92. Cuándo se quitaron las promos con cupo por no pagar a tiempo.';
COMMENT ON COLUMN orders.promo_before_expiry IS
  'Plan 92. Precios de antes de quitar la promo (líneas, cargo y canjes). Permite restaurarla si llega un pago con el monto viejo.';

-- El barrido busca los que vencieron y siguen con la promo.
CREATE INDEX IF NOT EXISTS orders_promo_por_vencer_idx
  ON orders (promo_pay_deadline)
  WHERE promo_pay_deadline IS NOT NULL AND promo_expired_at IS NULL;
