import { query } from '../db'
import { BUSINESS_TIMEZONE } from '../config/merchants'
import { ORDER_PENDING_TTL_MINUTES } from '../config/orderLifetime'
import { SQL_COMERCIO_PEDIBLE } from './merchantAvailability'
import { enHorarioDePromos, horaLima, notifyMerchant, notifyUser, purgarRegistroPush } from './notifications'
import { purgarChatComercio } from './chatComercio'
import { courierHabilitado } from './ajustes'

// ============================================================
// Recordatorios y avisos programados (2026-11-15)
// ============================================================
// Cada función busca lo que merece un aviso y lo manda con una CLAVE: el
// registro (`notification_log`) impide repetirlo, así que correr el barrido cada
// minuto es seguro. Ver plan/99-notificaciones.md.
//
// `orders.created_at` y `deliveries.delivered_at` son `timestamp` SIN zona:
// toda comparación lleva `AT TIME ZONE 'UTC'` (ver AGENTS.md).

const n = (v: string | undefined, def: number) => (v && Number.isFinite(Number(v)) ? Number(v) : def)

/** Pedido listo esperando que el cliente confirme la dirección. */
const DESTINO_TRAS_MIN = n(process.env.REMINDER_DESTINATION_MINUTES, 7)
/** Pedido listo en el local sin que nadie lo recoja. */
const SIN_RECOGER_MIN = n(process.env.REMINDER_UNPICKED_MINUTES, 15)
/** Cocina pasada de su promesa. */
const DEMORA_MIN = n(process.env.REMINDER_KITCHEN_DELAY_MINUTES, 10)
/** Pedido de comida sin pagar (el barrido lo cancela a los 35). */
const PAGO_TRAS_MIN = n(process.env.REMINDER_PAYMENT_MINUTES, 20)
/** Calificar: desde 1 h y hasta 6 h después de la entrega. */
const CALIFICAR_DESDE_MIN = n(process.env.REMINDER_REVIEW_FROM_MINUTES, 60)
/** Ganancias del día: a partir de esta hora de Lima. */
const GANANCIAS_HORA = n(process.env.EARNINGS_SUMMARY_HOUR, 22)
/** Promo del día: a partir de esta hora de Lima. */
const PROMO_DIA_HORA = n(process.env.PROMO_TODAY_HOUR, 11)

const hoyLima = () => new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIMEZONE }).format(new Date())
const soles = (v: number) => `S/ ${Number(v).toFixed(2)}`

/** Comida lista y el cliente todavía no confirmó a dónde llevarla. */
export async function recordarDestinoCourier(): Promise<number> {
  const filas = await query<{ id: string; client_id: string; merchant: string }>(
    `SELECT o.id, o.client_id, m.name AS merchant
       FROM orders o
       JOIN merchant_orders mo ON mo.order_id = o.id
       JOIN merchants m ON m.id = o.merchant_id
      WHERE o.courier_delivery_pending AND mo.status = 'READY'
        AND o.payment_status = 'paid'
        AND mo.ready_at < now() - make_interval(mins => $1)`,
    [DESTINO_TRAS_MIN],
  )
  for (const f of filas) {
    await notifyUser(
      f.client_id,
      'Tu pedido te está esperando',
      `${f.merchant} ya lo tiene listo. Confirma la dirección de entrega para buscar repartidor.`,
      { type: 'courier_destination_reminder', orderId: f.id, orderKind: 'MERCHANT', deliveryPending: true },
      { clave: `courier_destination:${f.id}` },
    )
  }
  return filas.length
}

/** Al local: pedido listo hace rato y nadie lo recogió. */
export async function avisarListoSinRecoger(): Promise<number> {
  const filas = await query<{ id: string; merchant_id: string; pendiente: boolean }>(
    `SELECT o.id, o.merchant_id, o.courier_delivery_pending AS pendiente
       FROM orders o JOIN merchant_orders mo ON mo.order_id = o.id
      WHERE mo.status = 'READY' AND o.status NOT IN ('CANCELLED','COMPLETED_CONFIRMED')
        AND mo.ready_at < now() - make_interval(mins => $1)`,
    [SIN_RECOGER_MIN],
  )
  for (const f of filas) {
    await notifyMerchant(
      f.merchant_id,
      `Pedido #${f.id.slice(0, 4).toUpperCase()} sin recoger`,
      f.pendiente
        ? `Está listo hace más de ${SIN_RECOGER_MIN} min y el cliente aún no confirma la dirección. Ya le avisamos.`
        : `Está listo hace más de ${SIN_RECOGER_MIN} min y el repartidor no ha llegado.`,
      { type: 'merchant_ready_unpicked', orderId: f.id },
      { clave: `ready_unpicked:${f.id}` },
    )
  }
  return filas.length
}

/** Al cliente: la cocina pasó su promesa. */
export async function avisarDemoraCocina(): Promise<number> {
  const filas = await query<{ id: string; client_id: string; merchant: string }>(
    `SELECT o.id, o.client_id, m.name AS merchant
       FROM orders o
       JOIN merchant_orders mo ON mo.order_id = o.id
       JOIN merchants m ON m.id = o.merchant_id
      WHERE mo.status = 'PREPARING' AND o.payment_status = 'paid' AND o.status <> 'CANCELLED'
        AND mo.ready_eta_at < now() - make_interval(mins => $1)`,
    [DEMORA_MIN],
  )
  for (const f of filas) {
    await notifyUser(
      f.client_id,
      'Tu pedido está tardando un poco más',
      `${f.merchant} sigue preparándolo. Te avisamos apenas esté listo.`,
      { type: 'merchant_delay', orderId: f.id, orderKind: 'MERCHANT' },
      { clave: `kitchen_delay:${f.id}` },
    )
  }
  return filas.length
}

/** Mandado publicado sin una sola oferta a mitad de su vida: sugerir subir. */
export async function sugerirSubirTarifa(): Promise<number> {
  const mitad = Math.max(1, Math.round(ORDER_PENDING_TTL_MINUTES / 2))
  const filas = await query<{ id: string; client_id: string; fee: string }>(
    `SELECT o.id, o.client_id, o.delivery_fee::text AS fee
       FROM orders o
      WHERE o.status = 'PENDING_ASSIGNMENT' AND COALESCE(o.order_kind, 'ERRAND') <> 'MERCHANT'
        AND o.urgent_at IS NULL
        AND o.announced_at < now() - make_interval(mins => $1)
        AND NOT EXISTS (SELECT 1 FROM order_bids b WHERE b.order_id = o.id)`,
    [mitad],
  )
  for (const f of filas) {
    await notifyUser(
      f.client_id,
      'Aún nadie tomó tu mandado',
      `Ofreces ${soles(Number(f.fee))}. Subir un poco la tarifa ayuda a que un repartidor lo acepte antes.`,
      { type: 'fee_raise_reminder', orderId: f.id, orderKind: 'ERRAND' },
      { clave: `fee_raise:${f.id}` },
    )
  }
  return filas.length
}

/** Pedido de comida creado y sin pagar: avisar antes de que venza. */
export async function recordarPago(): Promise<number> {
  const filas = await query<{ id: string; client_id: string; promo: boolean }>(
    `SELECT o.id, o.client_id, (o.promo_pay_deadline IS NOT NULL AND o.promo_expired_at IS NULL) AS promo
       FROM orders o JOIN merchant_charges mc ON mc.order_id = o.id
      WHERE o.order_kind = 'MERCHANT' AND o.status <> 'CANCELLED'
        AND o.payment_status IS DISTINCT FROM 'paid' AND mc.status = 'PENDING'
        AND mc.proof_uploaded_at IS NULL
        AND (
          (o.promo_pay_deadline IS NOT NULL AND o.promo_expired_at IS NULL
             AND o.promo_pay_deadline BETWEEN now() AND now() + interval '3 minutes')
          OR (o.created_at AT TIME ZONE 'UTC') < now() - make_interval(mins => $1)
        )`,
    [PAGO_TRAS_MIN],
  )
  for (const f of filas) {
    await notifyUser(
      f.client_id,
      f.promo ? 'Tu promoción está por vencer' : 'Termina de pagar tu pedido',
      f.promo
        ? 'Paga en los próximos minutos para mantener el precio con promoción.'
        : 'El local empieza a prepararlo cuando se confirma el pago. Si no se paga, se cancela solo.',
      { type: 'payment_reminder', orderId: f.id, orderKind: 'MERCHANT' },
      { clave: `payment_reminder:${f.id}` },
    )
  }
  return filas.length
}

/** Una hora después de la entrega, si no calificó al repartidor o al local. */
export async function recordarCalificar(): Promise<number> {
  const filas = await query<{ id: string; client_id: string; kind: string; merchant: string | null }>(
    `SELECT o.id, o.client_id, COALESCE(o.order_kind, 'ERRAND') AS kind, m.name AS merchant
       FROM orders o
       JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
       LEFT JOIN merchants m ON m.id = o.merchant_id
      WHERE o.status = 'COMPLETED_CONFIRMED'
        AND (d.delivered_at AT TIME ZONE 'UTC') BETWEEN now() - interval '6 hours'
                                                    AND now() - make_interval(mins => $1)
        AND (NOT EXISTS (SELECT 1 FROM driver_reviews r WHERE r.order_id = o.id)
             OR (o.order_kind = 'MERCHANT' AND NOT EXISTS (SELECT 1 FROM merchant_reviews r WHERE r.order_id = o.id)))`,
    [CALIFICAR_DESDE_MIN],
  )
  for (const f of filas) {
    await notifyUser(
      f.client_id,
      '¿Cómo te fue?',
      f.kind === 'MERCHANT' && f.merchant
        ? `Califica tu pedido de ${f.merchant} y al repartidor. Toma un segundo y ayuda a otros.`
        : 'Califica al repartidor de tu mandado. Toma un segundo y ayuda a otros.',
      { type: 'review_reminder', orderId: f.id, orderKind: f.kind },
      { clave: `review_reminder:${f.id}` },
    )
  }
  return filas.length
}

/** Una vez al día, de noche: lo que ganó cada repartidor que entregó hoy. */
export async function resumenGanancias(): Promise<number> {
  if (horaLima() < GANANCIAS_HORA) return 0
  const dia = hoyLima()
  const filas = await query<{ driver_id: string; entregas: number; total: string }>(
    `SELECT d.driver_id, count(*)::int AS entregas, sum(o.delivery_fee)::text AS total
       FROM deliveries d JOIN orders o ON o.id = d.order_id
      WHERE d.released_at IS NULL AND o.status = 'COMPLETED_CONFIRMED'
        AND ((d.delivered_at AT TIME ZONE 'UTC') AT TIME ZONE $1)::date = $2::date
      GROUP BY d.driver_id`,
    [BUSINESS_TIMEZONE, dia],
  )
  for (const f of filas) {
    await notifyUser(
      f.driver_id,
      'Tu día en Mandaditos',
      `Hoy hiciste ${f.entregas} entrega${f.entregas === 1 ? '' : 's'} por ${soles(Number(f.total))}. ¡Buen trabajo!`,
      { type: 'earnings_summary' },
      { clave: `earnings:${dia}` },
    )
  }
  return filas.length
}

/**
 * Promos que terminan en las próximas 3 h: al local, y a los clientes que ya la
 * usaron y todavía tienen usos, "te queda 1".
 */
export async function avisarPromosPorTerminar(): Promise<number> {
  const promos = await query<{ id: string; merchant_id: string; name: string; merchant: string; max_per_customer: number | null }>(
    `SELECT p.id, p.merchant_id, p.name, m.name AS merchant, p.max_per_customer
       FROM menu_promotions p JOIN merchants m ON m.id = p.merchant_id
      WHERE p.is_active AND p.ends_at BETWEEN now() AND now() + interval '3 hours'`,
  )
  // El aviso al comercio sigue; el de "te queda 1 uso" al cliente, solo con
  // Courier abierto (2026-11-30).
  const courierAbierto = promos.length > 0 && (await courierHabilitado())
  for (const p of promos) {
    await notifyMerchant(
      p.merchant_id,
      'Tu promoción termina hoy',
      `"${p.name}" deja de aplicarse en menos de 3 horas. Puedes extenderla desde el panel.`,
      { type: 'merchant_promo_ending', promoId: p.id },
      { clave: `promo_ending:${p.id}` },
    )
    if (!courierAbierto || !p.max_per_customer || p.max_per_customer < 2) continue
    const clientes = await query<{ client_id: string; usados: number }>(
      `SELECT client_id, sum(uses)::int AS usados FROM promo_usage
        WHERE promotion_id = $1 GROUP BY client_id HAVING sum(uses) < $2`,
      [p.id, p.max_per_customer],
    )
    for (const c of clientes) {
      const quedan = p.max_per_customer - c.usados
      await notifyUser(
        c.client_id,
        quedan === 1 ? 'Te queda 1 uso de tu promo' : `Te quedan ${quedan} usos de tu promo`,
        `"${p.name}" en ${p.merchant} termina hoy.`,
        { type: 'promo_last_use', merchantId: p.merchant_id, promotionId: p.id },
        { clave: `promo_last_use:${p.id}` },
      )
    }
  }
  return promos.length
}

/**
 * Promo del día: una vez al día, a quien ya pidió en un local que hoy tiene una
 * promoción vigente y está recibiendo pedidos. El tope diario lo pone
 * `notifications.ts` (categoría promociones).
 */
export async function promoDelDia(): Promise<number> {
  if (!enHorarioDePromos() || horaLima() < PROMO_DIA_HORA) return 0
  // Con Courier apagado no hay comida que ofrecer.
  if (!(await courierHabilitado())) return 0
  const dia = hoyLima()
  const filas = await query<{
    client_id: string
    merchant_id: string
    merchant: string
    promo_id: string
    promo: string
    condiciones: string
  }>(
    `WITH clientes AS (
       SELECT DISTINCT ON (o.client_id, o.merchant_id) o.client_id, o.merchant_id
         FROM orders o
        WHERE o.order_kind = 'MERCHANT' AND o.status = 'COMPLETED_CONFIRMED'
          AND (o.created_at AT TIME ZONE 'UTC') > now() - interval '90 days'
     ), vigentes AS (
       SELECT DISTINCT ON (p.merchant_id) p.merchant_id, p.id, p.name, p.conditions_text, m.name AS merchant
         FROM menu_promotions p JOIN merchants m ON m.id = p.merchant_id
        WHERE p.is_active
          AND (p.starts_at IS NULL OR p.starts_at <= now())
          AND (p.ends_at IS NULL OR p.ends_at > now())
          AND (p.weekdays IS NULL OR EXTRACT(DOW FROM now() AT TIME ZONE $1)::smallint = ANY(p.weekdays))
          AND ${SQL_COMERCIO_PEDIBLE}
        ORDER BY p.merchant_id, p.banner_url IS NULL, p.created_at DESC
     )
     SELECT DISTINCT ON (c.client_id) c.client_id, v.merchant_id, v.merchant, v.id AS promo_id,
            v.name AS promo, v.conditions_text AS condiciones
       FROM clientes c JOIN vigentes v ON v.merchant_id = c.merchant_id
      ORDER BY c.client_id, random()`,
    [BUSINESS_TIMEZONE],
  )
  for (const f of filas) {
    await notifyUser(
      f.client_id,
      `Hoy en ${f.merchant}: ${f.promo}`,
      f.condiciones,
      { type: 'promo_today', merchantId: f.merchant_id, promotionId: f.promo_id },
      { clave: `promo_today:${dia}` },
    )
  }
  return filas.length
}

const PASOS: Array<[string, () => Promise<unknown>]> = [
  ['destino', recordarDestinoCourier],
  ['sin recoger', avisarListoSinRecoger],
  ['demora', avisarDemoraCocina],
  ['tarifa', sugerirSubirTarifa],
  ['pago', recordarPago],
  ['calificar', recordarCalificar],
  ['ganancias', resumenGanancias],
  ['promos por terminar', avisarPromosPorTerminar],
  ['promo del día', promoDelDia],
]

let corriendo = false
export async function barrerRecordatorios(): Promise<void> {
  if (corriendo) return
  corriendo = true
  try {
    for (const [nombre, paso] of PASOS) {
      await paso().catch((err) => console.error(`[Recordatorios] ${nombre}:`, (err as Error).message))
    }
  } finally {
    corriendo = false
  }
}

export function startRecordatoriosSweep(): NodeJS.Timeout {
  const timer = setInterval(() => void barrerRecordatorios(), 60_000)
  timer.unref()
  const purga = setInterval(() => {
    void purgarRegistroPush().catch(() => {})
    void purgarChatComercio().catch(() => {})
  }, 24 * 3600_000)
  purga.unref()
  return timer
}
