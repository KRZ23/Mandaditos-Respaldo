// ============================================================
// Promoción con plazo de pago (plan 92)
// ============================================================
// Un pedido de Courier que usó una promo con cupo limitado la reserva
// `PROMO_PAY_MINUTES`. Si empieza a pagar antes del plazo, se le dan
// `PROMO_PAY_GRACE_MINUTES` más, una sola vez. Pasado eso sin pagar, se quitan
// las promos con cupo: el cupo vuelve y el pedido sigue vivo con el precio
// completo. El cliente se entera por push y por socket.
//
// La regla de fondo: un pago aprobado NUNCA queda ignorado por culpa de este
// plazo. Si llega un pago por el monto con promo de un pedido que ya la perdió,
// `restaurarPromo` la devuelve tal cual estaba (foto en `promo_before_expiry`).

import type { PoolClient } from 'pg'
import { query, queryOne, withTransaction } from '../db'
import { getIo } from '../ws/io'
import { notifyUser } from './notifications'
import { PROMO_PAY_GRACE_MINUTES } from '../config/orderLifetime'
import { redondear, MINIMO_COBRABLE } from './merchantOrders'
import { cargoConPasarela } from '../config/gatewayFee'

/**
 * Hasta cuándo sigue reservada la promo: el plazo, o el inicio del pago más la
 * gracia si empezó antes del plazo. `promo_pay_started_at` solo se escribe
 * antes del plazo, así que el GREATEST basta.
 */
const SQL_RESERVADA_HASTA = `GREATEST(
  o.promo_pay_deadline,
  COALESCE(o.promo_pay_started_at + make_interval(mins => ${Number(PROMO_PAY_GRACE_MINUTES)}), o.promo_pay_deadline)
)`

/**
 * El cliente empezó a pagar (pidió el link de Checkout Pro, mandó el cobro de
 * Yape o abrió el QR). Si fue antes del plazo y es el primer intento, abre la
 * gracia. Devuelve hasta cuándo queda reservada la promo, o `null` si el pedido
 * no tiene una promo reservada.
 */
export async function marcarInicioDePago(orderId: string): Promise<Date | null> {
  await query(
    `UPDATE orders SET promo_pay_started_at = now()
      WHERE id = $1
        AND promo_pay_deadline IS NOT NULL
        AND promo_expired_at IS NULL
        AND promo_pay_started_at IS NULL
        AND now() <= promo_pay_deadline`,
    [orderId],
  )
  return promoReservadaHasta(orderId)
}

/** Hasta cuándo está reservada la promo, o `null` si no hay ninguna reservada. */
export async function promoReservadaHasta(orderId: string): Promise<Date | null> {
  const fila = await queryOne<{ hasta: Date | null }>(
    `SELECT CASE WHEN o.promo_pay_deadline IS NULL OR o.promo_expired_at IS NOT NULL
                   OR o.payment_status = 'paid'
                 THEN NULL ELSE ${SQL_RESERVADA_HASTA} END AS hasta
       FROM orders o WHERE o.id = $1`,
    [orderId],
  )
  return fila?.hasta ?? null
}

// ── Quitar ──

interface LineaGuardada {
  id: string
  unit_price_snapshot: string
  quantity: number
  options_snapshot: Array<{ delta?: number }> | null
  promo_snapshot: { id?: string; kind?: string; discount?: number; basePrice?: number; limited?: boolean } | null
  line_total: string
}

interface CanjeGuardado {
  promotion_id: string
  max_redemptions: number | null
  max_per_customer: number | null
  redemption_mode: string
  uses: number
  scope: string
  kind: string
  value: string | null
  min_order: string | null
}

export interface PromoQuitada {
  orderId: string
  clientId: string
  merchantName: string | null
  /** Lo que ahora se cobra por la comida. */
  amount: number
}

/**
 * Quita las promos con cupo de un pedido sin pagar y recalcula lo que se cobra.
 * Idempotente: vuelve a comprobar todo dentro de la transacción, con el pedido
 * bloqueado, y no hace nada si ya se pagó, se canceló o ya se quitó.
 */
export async function quitarPromoVencida(orderId: string): Promise<PromoQuitada | null> {
  return withTransaction(async (client) => {
    const { rows: pedidos } = await client.query<{
      client_id: string
      merchant_name: string | null
      commission_rate: string
      mc_status: string | null
      mc_provider: string
      proof_uploaded_at: Date | null
      promo_pay_started_at: Date | null
    }>(
      `SELECT o.client_id, m.name AS merchant_name, m.commission_rate,
              mc.status AS mc_status, mc.provider AS mc_provider, mc.proof_uploaded_at, o.promo_pay_started_at
         FROM orders o
         JOIN merchants m ON m.id = o.merchant_id
         JOIN merchant_charges mc ON mc.order_id = o.id
        WHERE o.id = $1
          AND o.order_kind = 'MERCHANT'
          AND o.status <> 'CANCELLED'
          AND o.payment_status IS DISTINCT FROM 'paid'
          AND o.promo_pay_deadline IS NOT NULL
          AND o.promo_expired_at IS NULL
          AND now() > ${SQL_RESERVADA_HASTA}
        FOR UPDATE OF o`,
      [orderId],
    )
    const p = pedidos[0]
    // Ya pagado o con la captura del QR subida a tiempo: la promo se queda.
    if (!p || p.mc_status === 'PAID' || p.proof_uploaded_at) return null

    const { rows: canjes } = await client.query<CanjeGuardado>(
      `SELECT r.promotion_id, r.uses, pr.redemption_mode, pr.max_per_customer, pr.max_redemptions, pr.scope, pr.kind, pr.value, pr.min_order
         FROM promo_redemptions r
         JOIN menu_promotions pr ON pr.id = r.promotion_id
        WHERE r.order_id = $1 AND r.released_at IS NULL`,
      [orderId],
    )
    // Un inicio de pago MP aún sin resolución no se interpreta como impago.
    // Se mantiene el cupo de promociones nuevas; la conciliación seguirá resolviendo el cargo.
    if (p.mc_provider === 'MERCADOPAGO' && p.promo_pay_started_at && p.mc_status !== 'FAILED' && canjes.some(c=>c.redemption_mode==='APPLICATIONS')) return null
    const conCupo = new Set(canjes.filter((c) => c.max_redemptions != null || c.max_per_customer != null).map((c) => c.promotion_id))
    if (conCupo.size === 0) {
      await client.query(`UPDATE orders SET promo_expired_at = now() WHERE id = $1`, [orderId])
      return null
    }

    const { rows: lineas } = await client.query<LineaGuardada>(
      `SELECT id, unit_price_snapshot, quantity, options_snapshot, promo_snapshot, line_total
         FROM merchant_order_items WHERE order_id = $1`,
      [orderId],
    )
    const { rows: cargos } = await client.query<{
      items_subtotal: string
      discount_amount: string
      charged_amount: string
      gateway_fee: string
      commission: string
      paid_to_merchant: string
    }>(
      `SELECT items_subtotal, discount_amount, charged_amount, gateway_fee, commission, paid_to_merchant
         FROM merchant_charges WHERE order_id = $1`,
      [orderId],
    )
    const cargo = cargos[0]

    // Foto de antes: con ella `restaurarPromo` deja todo como estaba.
    const antes = {
      lineas: lineas.map((l) => ({
        id: l.id,
        unit_price_snapshot: Number(l.unit_price_snapshot),
        line_total: Number(l.line_total),
        promo_snapshot: l.promo_snapshot,
      })),
      cargo: {
        items_subtotal: Number(cargo.items_subtotal),
        discount_amount: Number(cargo.discount_amount),
        charged_amount: Number(cargo.charged_amount),
        gateway_fee: Number(cargo.gateway_fee),
        commission: Number(cargo.commission),
        paid_to_merchant: Number(cargo.paid_to_merchant),
      },
      promosQuitadas: [...conCupo],
      usosQuitados: Object.fromEntries(canjes.map(c=>[c.promotion_id,c.uses])),
    }

    // Líneas: las que tenían una promo con cupo vuelven al precio de carta.
    for (const l of lineas) {
      const promoId = l.promo_snapshot?.id
      if (!promoId || !conCupo.has(promoId)) continue
      const qty = Number(l.quantity)
      const delta = (l.options_snapshot ?? []).reduce((a, o) => a + Number(o.delta ?? 0), 0)
      // CANTIDAD ("lleva 3, paga 2") no tocó el unitario: cobraba menos unidades.
      const unitario =
        l.promo_snapshot?.limited
          ? Number(l.promo_snapshot.basePrice ?? l.unit_price_snapshot)
          : l.promo_snapshot?.kind === 'CANTIDAD'
          ? Number(l.unit_price_snapshot)
          : redondear(Number(l.unit_price_snapshot) + Number(l.promo_snapshot?.discount ?? 0) / qty)
      await client.query(
        `UPDATE merchant_order_items
            SET unit_price_snapshot = $2, line_total = $3, promo_snapshot = NULL
          WHERE id = $1`,
        [l.id, unitario, redondear((unitario + delta) * qty)],
      )
    }

    const { rows: suma } = await client.query<{ s: string }>(
      `SELECT COALESCE(sum(line_total), 0)::text AS s FROM merchant_order_items WHERE order_id = $1`,
      [orderId],
    )
    const subtotal = redondear(Number(suma[0].s))

    // Promo de pedido: si era con cupo se va; si no tenía tope se recalcula
    // sobre el subtotal nuevo (que solo pudo subir, así que su mínimo se sigue
    // cumpliendo).
    const dePedido = canjes.find((c) => c.scope === 'PEDIDO')
    let descuento = 0
    if (dePedido && !conCupo.has(dePedido.promotion_id) && dePedido.value != null) {
      const valor = Number(dePedido.value)
      if (dePedido.kind === 'PORCENTAJE') descuento = subtotal * (valor / 100)
      else if (dePedido.kind === 'MONTO') descuento = valor
      else if (dePedido.kind === 'PRECIO_FIJO') descuento = Math.max(0, subtotal - valor)
    }
    descuento = redondear(Math.min(descuento, Math.max(0, subtotal - MINIMO_COBRABLE)))
    const cobrado = redondear(subtotal - descuento)
    const comision = redondear(cobrado * Number(p.commission_rate))
    // Ciclo 92: lo que paga el cliente es la comida más la tarifa de servicio.
    const conPasarela = cargoConPasarela(cobrado, p.mc_provider !== 'QR_MANUAL')

    await client.query(
      `UPDATE merchant_charges
          SET items_subtotal = $2, discount_amount = $3, charged_amount = $4,
              gateway_fee = $7, commission = $5, paid_to_merchant = $6
        WHERE order_id = $1 AND status <> 'PAID'`,
      [orderId, subtotal, descuento, conPasarela.total, comision, redondear(cobrado - comision), conPasarela.fee],
    )
    await client.query(
      `DELETE FROM promo_redemptions r USING menu_promotions p
       WHERE r.promotion_id=p.id AND p.redemption_mode='LEGACY' AND r.order_id=$1 AND r.promotion_id=ANY($2)`,
      [orderId,[...conCupo]],
    )
    await client.query(
      `UPDATE promo_redemptions SET released_at=now(), release_reason='PLAZO_VENCIDO' WHERE order_id = $1 AND promotion_id = ANY($2)`,
      [orderId, [...conCupo]],
    )
    await client.query(
      `UPDATE orders SET promo_expired_at = now(), promo_before_expiry = $2 WHERE id = $1`,
      [orderId, JSON.stringify(antes)],
    )

    return { orderId, clientId: p.client_id, merchantName: p.merchant_name, amount: conPasarela.total }
  })
}

/** Avisa al cliente, esté donde esté. */
export async function avisarPromoVencida(q: PromoQuitada): Promise<void> {
  getIo().to(`user:${q.clientId}`).emit('order:promo-expired', { orderId: q.orderId, amount: q.amount })
  await notifyUser(
    q.clientId,
    'La promoción venció',
    `${q.merchantName ? `Tu pedido en ${q.merchantName}` : 'Tu pedido'} ahora cuesta S/ ${q.amount.toFixed(2)}. Págalo para que el local lo prepare.`,
    { type: 'promo_expired', orderId: q.orderId, orderKind: 'MERCHANT' },
  ).catch(() => {})
}

// ── Restaurar ──

/**
 * Llegó un pago aprobado por el monto CON promo de un pedido que ya la perdió
 * (empezó a pagar a tiempo y la respuesta llegó tarde). Se deja todo como
 * estaba antes de quitarla, canje incluido, aunque eso pase el cupo por uno: el
 * cliente pagó a tiempo y el pago no se puede ignorar.
 *
 * @returns `true` si restauró (el monto pagado cubre el de antes).
 */
export async function restaurarPromo(orderId: string, montoPagado: number): Promise<boolean> {
  return withTransaction(async (client: PoolClient) => {
    const { rows } = await client.query<{ antes: any }>(
      `SELECT promo_before_expiry AS antes FROM orders
        WHERE id = $1 AND promo_expired_at IS NOT NULL AND promo_before_expiry IS NOT NULL
        FOR UPDATE`,
      [orderId],
    )
    const antes = rows[0]?.antes
    if (!antes || !(montoPagado + 0.005 >= Number(antes.cargo.charged_amount))) return false

    for (const id of [...antes.promosQuitadas as string[]].sort()) {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[id])
    }
    for (const l of antes.lineas as Array<{ id: string; unit_price_snapshot: number; line_total: number; promo_snapshot: unknown }>) {
      await client.query(
        `UPDATE merchant_order_items SET unit_price_snapshot = $2, line_total = $3, promo_snapshot = $4 WHERE id = $1`,
        [l.id, l.unit_price_snapshot, l.line_total, JSON.stringify(l.promo_snapshot)],
      )
    }
    const c = antes.cargo
    await client.query(
      `UPDATE merchant_charges
          SET items_subtotal = $2, discount_amount = $3, charged_amount = $4,
              commission = $5, paid_to_merchant = $6, gateway_fee = $7
        WHERE order_id = $1 AND status <> 'PAID'`,
      // `gateway_fee` no existía en las fotos anteriores al ciclo 92: 0.
      [orderId, c.items_subtotal, c.discount_amount, c.charged_amount, c.commission, c.paid_to_merchant, c.gateway_fee ?? 0],
    )
    for (const promoId of antes.promosQuitadas as string[]) {
      await client.query(
        `INSERT INTO promo_redemptions (promotion_id, order_id, uses)
         VALUES ($1,$2,$3) ON CONFLICT (promotion_id,order_id)
         DO UPDATE SET released_at=NULL, release_reason=NULL`,
        [promoId, orderId, antes.usosQuitados?.[promoId] ?? 1],
      )
    }
    await client.query(`UPDATE orders SET promo_expired_at = NULL WHERE id = $1`, [orderId])
    console.warn(`[promo] Pedido ${orderId}: pago a tiempo llegó después del plazo; promo restaurada`)
    return true
  })
}

// ── Barrido ──

/**
 * Quita la promo a los pedidos que se pasaron del plazo sin pagar. Antes de
 * quitarla le pregunta a Mercado Pago una última vez (como el barrido de los 35
 * min): un pago aprobado que todavía no llegó por webhook no puede perderla.
 * Lo que tiene la captura del QR subida no se toca.
 */
export async function barrerPromosVencidas(): Promise<number> {
  const vencidos = await query<{ id: string; merchant_id: string; provider: string | null }>(
    `SELECT o.id, o.merchant_id, mc.provider
       FROM orders o
       JOIN merchant_charges mc ON mc.order_id = o.id
      WHERE o.order_kind = 'MERCHANT'
        AND o.promo_pay_deadline IS NOT NULL
        AND o.promo_expired_at IS NULL
        AND o.status <> 'CANCELLED'
        AND o.payment_status IS DISTINCT FROM 'paid'
        AND mc.status <> 'PAID'
        AND mc.proof_uploaded_at IS NULL
        AND now() > ${SQL_RESERVADA_HASTA}
      LIMIT 50`,
  )
  let quitadas = 0
  for (const v of vencidos) {
    try {
      if (v.provider !== 'QR_MANUAL') {
        const { conciliarPedido } = await import('./cobroComercio')
        if ((await conciliarPedido(v.id, v.merchant_id, { forzar: true })) === 'paid') continue
      }
      const quitada = await quitarPromoVencida(v.id)
      if (quitada) {
        quitadas++
        await avisarPromoVencida(quitada)
      }
    } catch (err) {
      console.error(`[promo] No se pudo vencer la promo del pedido ${v.id}:`, (err as Error).message)
    }
  }
  return quitadas
}
