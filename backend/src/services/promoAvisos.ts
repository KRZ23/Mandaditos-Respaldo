import { query, queryOne } from '../db'
import { notifyMerchant, notifyUsers } from './notifications'
import { courierHabilitado } from './ajustes'

// ============================================================
// Avisos de promociones (2026-11-15) — ver plan/99-notificaciones.md
// ============================================================

/**
 * Promo nueva o reactivada: a quien ya pidió en ese local en los últimos 120
 * días (incluye a quien la usó antes: "tu promo favorita vuelve"). Es
 * promocional: respeta preferencias, horario y tope diario.
 */
export async function avisarPromoNueva(promoId: string): Promise<void> {
  // Con Courier apagado (Ajustes del admin) no se invita a pedir comida: la
  // notificación llevaría a un catálogo que el servidor rechaza.
  if (!(await courierHabilitado())) return
  const p = await queryOne<{ id: string; merchant_id: string; name: string; conditions_text: string; merchant: string; reactivada: boolean }>(
    `SELECT p.id, p.merchant_id, p.name, p.conditions_text, m.name AS merchant,
            EXISTS (SELECT 1 FROM promo_redemptions r WHERE r.promotion_id = p.id) AS reactivada
       FROM menu_promotions p JOIN merchants m ON m.id = p.merchant_id
      WHERE p.id = $1 AND p.is_active AND m.status = 'ACTIVE'
        AND (p.starts_at IS NULL OR p.starts_at <= now())
        AND (p.ends_at IS NULL OR p.ends_at > now())`,
    [promoId],
  )
  if (!p) return
  const clientes = await query<{ client_id: string }>(
    `SELECT DISTINCT client_id FROM orders
      WHERE merchant_id = $1 AND order_kind = 'MERCHANT' AND status = 'COMPLETED_CONFIRMED'
        AND (created_at AT TIME ZONE 'UTC') > now() - interval '120 days'`,
    [p.merchant_id],
  )
  if (clientes.length === 0) return
  await notifyUsers(
    clientes.map((c) => c.client_id),
    p.reactivada ? `Volvió "${p.name}" en ${p.merchant}` : `Nueva promo en ${p.merchant}: ${p.name}`,
    p.conditions_text,
    { type: 'promo_new', merchantId: p.merchant_id, promotionId: p.id },
    { clave: `promo_new:${p.id}`, cadaMinutos: 7 * 24 * 60 },
  )
}

/**
 * Tras un pedido: si alguna de sus promos llegó a su cupo total, el local se
 * entera (una sola vez por promo).
 */
export async function avisarPromosAgotadas(orderId: string): Promise<void> {
  const agotadas = await query<{ id: string; merchant_id: string; name: string }>(
    `SELECT p.id, p.merchant_id, p.name
       FROM promo_redemptions r JOIN menu_promotions p ON p.id = r.promotion_id
      WHERE r.order_id = $1 AND p.max_redemptions IS NOT NULL
        AND p.max_redemptions <= CASE
          WHEN p.redemption_mode = 'APPLICATIONS'
            THEN (SELECT COALESCE(sum(u.uses), 0) FROM promo_usage u WHERE u.promotion_id = p.id)
          ELSE (SELECT count(*) FROM promo_redemptions x JOIN orders o ON o.id = x.order_id
                 WHERE x.promotion_id = p.id AND o.status <> 'CANCELLED')
        END`,
    [orderId],
  )
  for (const p of agotadas) {
    await notifyMerchant(
      p.merchant_id,
      'Tu promoción agotó su cupo',
      `"${p.name}" llegó a su límite total y ya no se aplica. Puedes ampliar el cupo desde el panel.`,
      { type: 'merchant_promo_sold_out', promoId: p.id },
      { clave: `promo_sold_out:${p.id}`, cadaMinutos: 24 * 60 },
    )
  }
}
