BEGIN;

-- Conserva la semántica de promociones anteriores. El API crea APPLICATIONS explícitamente.
ALTER TABLE menu_promotions
  ADD COLUMN redemption_mode text NOT NULL DEFAULT 'LEGACY' CHECK (redemption_mode IN ('LEGACY','APPLICATIONS')),
  ADD COLUMN max_per_order integer CHECK (max_per_order > 0),
  ADD COLUMN max_per_customer integer CHECK (max_per_customer > 0);
ALTER TABLE promo_redemptions
  ADD COLUMN uses integer NOT NULL DEFAULT 1 CHECK (uses > 0),
  ADD COLUMN released_at timestamptz,
  ADD COLUMN release_reason text;
CREATE INDEX promo_redemptions_vigentes ON promo_redemptions(promotion_id,order_id) WHERE released_at IS NULL;
-- Pagado una vez sigue consumido incluso con cancelación/reembolso.
-- Un intento MP pendiente conserva cupo hasta resolución; una cancelación no lo evade.
CREATE VIEW promo_usage AS
SELECT r.promotion_id,r.order_id,o.client_id,r.uses,
       (mc.paid_at IS NOT NULL OR o.payment_status = 'paid') AS consumed
FROM promo_redemptions r JOIN orders o ON o.id=r.order_id
LEFT JOIN merchant_charges mc ON mc.order_id=o.id
WHERE r.released_at IS NULL AND
 (o.status <> 'CANCELLED' OR mc.paid_at IS NOT NULL OR o.payment_status='paid'
  OR (o.promo_pay_started_at IS NOT NULL AND mc.provider='MERCADOPAGO'
      AND mc.status NOT IN ('FAILED','REFUNDED')));

COMMIT;
