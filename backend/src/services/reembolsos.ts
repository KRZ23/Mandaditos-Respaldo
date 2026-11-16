// ============================================================
// Reembolsos de la comida de Courier (ciclo 81)
// ============================================================
// La tabla `refunds` existía desde el ciclo 44 y nada la escribía: cancelar un
// pedido pagado dejaba el dinero cobrado y al cliente esperando. Ahora el
// reembolso se ejecuta en Mercado Pago, con el token del comercio —es su cuenta
// la que cobró, y de ahí sale la devolución—, y queda una fila por cada uno.
//
// `fault` es quién falló; `borne_by`, quién absorbe el costo. En Split 1:1 el
// dinero siempre vuelve desde la cuenta del comercio, así que cuando la culpa no
// es suya, `borne_by = PLATFORM` registra que Mandaditos le debe esa suma.
//
// Ciclo 92 — Mercado Pago NO devuelve su comisión al reembolsar. El cliente
// pagó comida + tarifa de servicio (`gateway_fee`), que cubre esa comisión:
//   - culpa del CLIENTE: se le devuelve la comida pero no la tarifa, porque esa
//     plata ya se la quedó la pasarela. Lo absorbe él y el comercio no pierde.
//   - culpa del COMERCIO: se devuelve todo y la comisión perdida es suya.
//   - culpa del repartidor o de la plataforma: se devuelve todo y lo cubre
//     Mandaditos, como antes.

import { publicarComprobanteDevolucion } from './chatComercio'
import { writeFile, mkdir } from 'fs/promises'
import { query, queryOne } from '../db'
import { credencialesDeCobro } from './merchantPaymentAccounts'
import { crearReembolso } from './mercadoPago'
import { notifyAdmins, notifyUser, notifyUsers } from './notifications'
import {
  UPLOADS_DIR,
  contenidoCoincideConTipo,
  generateRefundproofFilename,
  resolveRefundproofPath,
} from '../config/uploads'

export type Culpa = 'MERCHANT' | 'DRIVER' | 'PLATFORM' | 'CLIENT'

export interface FilaReembolso {
  id: string
  order_id: string
  amount: string
  kind: 'TOTAL' | 'PARCIAL'
  reason: string
  notes: string
  fault: Culpa
  borne_by: 'MERCHANT' | 'PLATFORM' | 'CLIENT'
  method: string
  status: 'PENDING' | 'SENT' | 'DONE' | 'FAILED'
  provider_ref: string | null
  created_at: Date
}

export type ResultadoReembolso =
  | { ok: true; reembolso: FilaReembolso }
  | { ok: false; motivo: 'sin_cobro' | 'monto_invalido' | 'ya_reembolsado' }

/**
 * Registra y ejecuta un reembolso. Idempotente por diseño: un TOTAL por pedido y
 * un PARCIAL por motivo (índices únicos de `refunds`), y la clave de
 * idempotencia en Mercado Pago es el id de la fila.
 */
export async function reembolsarComida(p: {
  orderId: string
  kind: 'TOTAL' | 'PARCIAL'
  amount?: number
  reason: string
  notes: string
  fault: Culpa
  /** `null` cuando lo decide el sistema (pago tardío de un pedido ya cancelado). */
  requestedBy: string | null
}): Promise<ResultadoReembolso> {
  // Mercado Pago se devuelve por API; el QR manual lo devuelve el comercio por
  // Yape y sube el comprobante (`registrarComprobanteDevolucion`).
  const cobro = await queryOne<{
    charged_amount: string
    gateway_fee: string
    method: string
    reembolsado: string
    client_id: string
    provider: 'MERCADOPAGO' | 'QR_MANUAL'
  }>(
    `SELECT mc.charged_amount, mc.gateway_fee, mc.method, o.client_id, mc.provider,
            COALESCE((SELECT sum(r.amount) FROM refunds r
                       WHERE r.order_id = mc.order_id AND r.status <> 'FAILED'), 0) AS reembolsado
       FROM merchant_charges mc
       JOIN orders o ON o.id = mc.order_id
      WHERE mc.order_id = $1 AND mc.status = 'PAID'
        AND (mc.provider = 'QR_MANUAL' OR (mc.provider = 'MERCADOPAGO' AND mc.provider_ref IS NOT NULL))`,
    [p.orderId],
  )
  if (!cobro) return { ok: false, motivo: 'sin_cobro' }

  // La tarifa de servicio no se devuelve cuando la culpa es del cliente.
  const noDevolvible = p.fault === 'CLIENT' ? Number(cobro.gateway_fee) : 0
  const disponible =
    Math.round((Number(cobro.charged_amount) - noDevolvible - Number(cobro.reembolsado)) * 100) / 100
  const monto = p.kind === 'TOTAL' ? disponible : Number(p.amount)
  if (!(monto > 0) || monto > disponible + 0.005) {
    return { ok: false, motivo: disponible <= 0 ? 'ya_reembolsado' : 'monto_invalido' }
  }

  // `requested_by` es NOT NULL: lo que decide el sistema queda a nombre del
  // cliente, que es por quien se devuelve.
  const fila = await queryOne<FilaReembolso>(
    `INSERT INTO refunds (order_id, amount, kind, reason, notes, fault, borne_by, method, requested_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT DO NOTHING
     RETURNING *`,
    [
      p.orderId,
      Math.round(monto * 100) / 100,
      p.kind,
      p.reason.slice(0, 40),
      p.notes,
      p.fault,
      p.fault === 'MERCHANT' ? 'MERCHANT' : p.fault === 'CLIENT' ? 'CLIENT' : 'PLATFORM',
      cobro.method,
      p.requestedBy ?? cobro.client_id,
    ],
  )
  if (!fila) return { ok: false, motivo: 'ya_reembolsado' }

  if (cobro.provider === 'QR_MANUAL') {
    await pedirDevolucionManual(fila)
    return { ok: true, reembolso: fila }
  }
  return { ok: true, reembolso: await ejecutar(fila, p.requestedBy) }
}

/**
 * QR manual: el dinero está en el Yape del comercio y solo él puede devolverlo.
 * La fila queda PENDING hasta que suba el comprobante; se le avisa con el
 * número del cliente, y al cliente y al equipo también.
 */
async function pedirDevolucionManual(fila: FilaReembolso): Promise<void> {
  const datos = await queryOne<{ merchant_id: string; client_id: string; phone: string | null }>(
    `SELECT o.merchant_id, o.client_id, u.phone
       FROM orders o JOIN users u ON u.id = o.client_id WHERE o.id = $1`,
    [fila.order_id],
  )
  if (!datos) return
  const monto = `S/ ${Number(fila.amount).toFixed(2)}`
  const equipo = await query<{ user_id: string }>(
    `SELECT user_id FROM merchant_users WHERE merchant_id = $1 AND merchant_role = 'OWNER'`,
    [datos.merchant_id],
  )
  if (equipo.length) {
    notifyUsers(
      equipo.map((e) => e.user_id),
      'Tienes que devolver un pago',
      `Devuelve ${monto} por Yape${datos.phone ? ` al ${datos.phone}` : ''} y sube el comprobante en el panel.`,
      { type: 'merchant_refund_pending', orderId: fila.order_id, refundId: fila.id },
    ).catch(() => {})
  }
  notifyUser(
    datos.client_id,
    'Te van a devolver tu pago',
    `El local te devolverá ${monto} por Yape. Te avisamos cuando lo haga.`,
    { type: 'refund', orderId: fila.order_id },
  ).catch(() => {})
  notifyAdmins(
    'Devolución manual pendiente',
    `Un comercio con QR manual tiene que devolver ${monto} por Yape (pedido ${fila.order_id.slice(0, 8)}).`,
    { type: 'refund_manual', orderId: fila.order_id, refundId: fila.id },
  ).catch(() => {})
}

/** Devoluciones por Yape que el comercio todavía tiene que hacer. */
export async function devolucionesPendientesDelComercio(merchantId: string) {
  return query<FilaReembolso & { client_phone: string | null; client_name: string }>(
    `SELECT r.*, u.phone AS client_phone, u.first_name || ' ' || left(u.last_name, 1) || '.' AS client_name
       FROM refunds r
       JOIN orders o ON o.id = r.order_id
       JOIN merchant_charges mc ON mc.order_id = r.order_id
       JOIN users u ON u.id = o.client_id
      WHERE o.merchant_id = $1 AND mc.provider = 'QR_MANUAL' AND r.status = 'PENDING'
      ORDER BY r.created_at`,
    [merchantId],
  )
}

/**
 * El comercio (o un admin) sube el comprobante de la devolución por Yape. Es lo
 * que el CHECK del ciclo 44 exige para dar por hecho un reembolso manual.
 *
 * @param merchantId el comercio del panel, o `null` si lo sube un admin.
 */
export async function registrarComprobanteDevolucion(p: {
  refundId: string
  merchantId: string | null
  userId: string
  buffer: Buffer
  mimetype: string
}): Promise<FilaReembolso | null> {
  const nombre = generateRefundproofFilename(p.mimetype)
  if (!nombre || !contenidoCoincideConTipo(p.buffer.subarray(0, 12), p.mimetype)) {
    throw new Error('archivo_invalido')
  }
  const ruta = resolveRefundproofPath(nombre)!
  await mkdir(UPLOADS_DIR, { recursive: true })
  await writeFile(ruta, p.buffer)

  const fila = await queryOne<FilaReembolso & { client_id: string }>(
    `UPDATE refunds r
        SET proof_file_name = $2, status = 'DONE', executed_by = $3
       FROM orders o, merchant_charges mc
      WHERE r.id = $1 AND o.id = r.order_id AND mc.order_id = r.order_id
        AND mc.provider = 'QR_MANUAL' AND r.status = 'PENDING'
        AND ($4::uuid IS NULL OR o.merchant_id = $4)
      RETURNING r.*, o.client_id`,
    [p.refundId, nombre, p.userId, p.merchantId],
  )
  if (!fila) return null
  if (fila.kind === 'TOTAL') {
    await query(`UPDATE merchant_charges SET status = 'REFUNDED' WHERE order_id = $1`, [fila.order_id])
  }
  notifyUser(
    fila.client_id,
    'Te devolvieron tu dinero',
    `El local te devolvió S/ ${Number(fila.amount).toFixed(2)} por Yape.`,
    { type: 'refund', orderId: fila.order_id },
  ).catch(() => {})
  // Plan 100: si lo subió el local, la captura va sola al chat con el cliente.
  if (p.merchantId) {
    publicarComprobanteDevolucion(fila, p.userId, p.merchantId).catch((err) =>
      console.error('[reembolsos] no se pudo publicar el comprobante en el chat:', err),
    )
  }
  return fila
}

/**
 * Manda el reembolso a Mercado Pago. Un fallo deja la fila en FAILED y avisa al
 * equipo: es dinero de un cliente y alguien tiene que mirarlo
 * (`POST /admin/refunds/:id/retry`).
 */
async function ejecutar(fila: FilaReembolso, ejecutadoPor: string | null): Promise<FilaReembolso> {
  const datos = await queryOne<{ merchant_id: string; provider_ref: string; charged_amount: string; client_id: string }>(
    `SELECT o.merchant_id, mc.provider_ref, mc.charged_amount, o.client_id
       FROM merchant_charges mc JOIN orders o ON o.id = mc.order_id
      WHERE mc.order_id = $1`,
    [fila.order_id],
  )
  try {
    if (!datos?.merchant_id || !datos.provider_ref) throw new Error('El pedido no tiene un pago al que devolver')
    const cred = await credencialesDeCobro(datos.merchant_id)
    if (!cred) throw new Error('El comercio no tiene su cuenta de Mercado Pago conectada')

    // Un TOTAL va sin monto: devuelve lo que quede del pago aunque antes se haya
    // hecho un parcial. Un PARCIAL lleva su monto exacto, y también un TOTAL por
    // culpa del cliente: su tarifa de servicio se queda y sin monto Mercado Pago
    // la devolvería junto con lo demás.
    const r = await crearReembolso(
      cred.accessToken,
      datos.provider_ref,
      `refund-${fila.id}`,
      fila.kind === 'TOTAL' && fila.fault !== 'CLIENT' ? undefined : Number(fila.amount),
    )
    const estado = r.status === 'approved' ? 'DONE' : 'SENT'
    const actualizada = await queryOne<FilaReembolso>(
      `UPDATE refunds SET status = $2, provider_ref = $3, executed_by = $4
        WHERE id = $1 RETURNING *`,
      [fila.id, estado, String(r.id), ejecutadoPor],
    )
    if (fila.kind === 'TOTAL') {
      await query(`UPDATE merchant_charges SET status = 'REFUNDED' WHERE order_id = $1`, [fila.order_id])
    }
    notifyUser(
      datos.client_id,
      'Te devolvimos tu dinero',
      `Mercado Pago está devolviendo S/ ${Number(fila.amount).toFixed(2)} al medio con que pagaste. Puede tardar unos días en verse.`,
      { type: 'refund', orderId: fila.order_id },
    ).catch(() => {})
    return actualizada ?? fila
  } catch (err) {
    const mensaje = String((err as Error).message).slice(0, 300)
    console.error(`[reembolsos] ${fila.id} (pedido ${fila.order_id}) falló:`, mensaje)
    const fallida = await queryOne<FilaReembolso>(
      `UPDATE refunds SET status = 'FAILED', notes = notes || E'\\n[fallo] ' || $2 WHERE id = $1 RETURNING *`,
      [fila.id, mensaje],
    )
    notifyAdmins(
      'Reembolso fallido',
      `No se pudo devolver S/ ${Number(fila.amount).toFixed(2)} del pedido ${fila.order_id.slice(0, 8)}. Revísalo en el panel.`,
      { type: 'refund_failed', orderId: fila.order_id, refundId: fila.id },
    ).catch(() => {})
    return fallida ?? fila
  }
}

/** Reintento manual de uno FAILED. */
export async function reintentarReembolso(
  refundId: string,
  adminId: string,
): Promise<FilaReembolso | null> {
  const fila = await queryOne<FilaReembolso>(
    `UPDATE refunds SET status = 'PENDING' WHERE id = $1 AND status = 'FAILED' RETURNING *`,
    [refundId],
  )
  if (!fila) return null
  return ejecutar(fila, adminId)
}

export async function listarReembolsos(estado?: string): Promise<FilaReembolso[]> {
  return query<FilaReembolso>(
    `SELECT r.*, m.name AS merchant_name
       FROM refunds r
       JOIN orders o ON o.id = r.order_id
       LEFT JOIN merchants m ON m.id = o.merchant_id
      WHERE ($1::text IS NULL OR r.status = $1)
      ORDER BY r.created_at DESC
      LIMIT 200`,
    [estado ?? null],
  )
}
