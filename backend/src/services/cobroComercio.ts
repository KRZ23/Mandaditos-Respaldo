// ============================================================
// Cobro de la comida de Courier (ciclo 81)
// ============================================================
// Lo que le pasa a `merchant_charges` y a `orders.payment_status`: confirmar un
// pago de Mercado Pago, conciliarlo cuando el aviso no llegó, y cancelar el
// pedido que nunca se pagó. Lo usan el checkout, el webhook, el polling de la
// app, el barrido y la cancelación del cliente.

import { query, queryOne, withTransaction } from '../db'
import { getIo, DRIVERS_ROOM } from '../ws/io'
import { notifyUser } from './notifications'
import { anunciarPedidoPagado } from './merchantOrders'
import { auditar } from './orderRelease'
import { borrarPedidoSiNoTieneDinero } from './orderRemoval'
import { credencialesDeCobro } from './merchantPaymentAccounts'
import { buscarPagosDelPedido, type MpPayment } from './mercadoPago'
import { mpConfig, isMercadoPagoConfigured } from '../config/mercadopago'

export type MetodoDeCobro = 'YAPE' | 'TARJETA'

/**
 * Cuánto vive un pedido de comercio sin pagar antes de cancelarse solo. El link
 * de Checkout Pro vence a los `checkoutTtlMinutes`; cinco minutos más de margen
 * para que un pago hecho en el último segundo llegue antes que el barrido.
 */
export const SIN_PAGO_TTL_MINUTES = mpConfig.checkoutTtlMinutes + 5

// ── Escrituras del cobro ──

/**
 * Pasa el pedido a otro `payment_status`. Un pedido ya pagado no se toca: ni lo
 * pisa un `payment_failed` de un intento viejo que llega tarde, ni se vuelve a
 * pagar. Devuelve si ESTA llamada hizo el cambio.
 */
async function actualizarEstadoPedido(orderId: string, paymentStatus: string): Promise<boolean> {
  const filas = await query<{ id: string }>(
    `UPDATE orders SET payment_status = $1
      WHERE id = $2 AND payment_status IS DISTINCT FROM 'paid' AND status <> 'CANCELLED'
      RETURNING id`,
    [paymentStatus, orderId],
  )
  return filas.length > 0
}

/**
 * El cobro quedó confirmado. Llega por tres caminos —la respuesta del cobro, el
 * webhook y la conciliación— y en cualquier orden. Las escrituras filtran por
 * estado; el aviso a la cocina solo sale si esta llamada fue la que pasó el
 * pedido a `paid`. La flota lo ve en la siguiente pasada del barrido (15 s).
 */
async function confirmarCobroDeComida(orderId: string, paymentId: string, metodo: MetodoDeCobro) {
  const recienPagado = await actualizarEstadoPedido(orderId, 'paid')
  if (!recienPagado) {
    // Ya estaba pagado, o se canceló por falta de pago mientras el cliente
    // pagaba. Lo segundo es dinero cobrado por un pedido que ya no existe.
    const fila = await queryOne<{ status: string; payment_status: string | null }>(
      `SELECT status, payment_status FROM orders WHERE id = $1`,
      [orderId],
    )
    if (fila?.status === 'CANCELLED' && fila.payment_status !== 'paid') {
      await query(
        `UPDATE merchant_charges SET status = 'PAID', paid_at = now(), provider = 'MERCADOPAGO',
                provider_ref = $2, method = $3
          WHERE order_id = $1 AND status <> 'PAID'`,
        [orderId, paymentId, metodo],
      )
      await query(`UPDATE orders SET payment_status = 'paid' WHERE id = $1`, [orderId])
      // Se devuelve: el pedido se canceló y nadie lo va a cocinar.
      const { reembolsarComida } = await import('./reembolsos')
      await reembolsarComida({
        orderId,
        kind: 'TOTAL',
        reason: 'PAGO_TARDIO',
        notes: 'Pago confirmado después de que el pedido se canceló por falta de pago.',
        fault: 'PLATFORM',
        requestedBy: null,
      })
    }
    return
  }
  await query(
    `UPDATE merchant_charges
        SET status = 'PAID', paid_at = now(), provider = 'MERCADOPAGO',
            provider_ref = $2, method = $3
      WHERE order_id = $1 AND status <> 'PAID'`,
    [orderId, paymentId, metodo],
  )
  // Recién ahora el pedido llega a la cocina.
  await anunciarPedidoPagado(orderId)
}

/**
 * Anota lo que Mercado Pago descontó DE VERDAD (ciclo 92). `gateway_fee` es lo
 * que se estimó y se le cobró al cliente; esto es lo real, para comprobar que
 * cubre y recalibrarla si la tarifa de la cuenta cambia. Nunca tumba el cobro.
 */
async function guardarComisionReal(orderId: string, pago: MpPayment): Promise<void> {
  const fee = (pago.fee_details ?? [])
    .filter((f) => f.fee_payer === 'collector')
    .reduce((a, f) => a + Number(f.amount), 0)
  const neto = pago.transaction_details?.net_received_amount
  if (!(fee > 0) && neto == null) return
  await query(
    `UPDATE merchant_charges
        SET mp_fee = COALESCE($2, mp_fee), mp_net_received = COALESCE($3, mp_net_received)
      WHERE order_id = $1`,
    [orderId, fee > 0 ? Math.round(fee * 100) / 100 : null, neto ?? null],
  ).catch((err) => console.error('[cobro] no se pudo anotar la comisión real:', err))
}

/** El intento se cayó. La fila queda para reintentar con otro medio. */
async function marcarComidaFallida(orderId: string) {
  await query(
    `UPDATE merchant_charges SET status = 'FAILED'
      WHERE order_id = $1 AND status = 'PENDING'`,
    [orderId],
  )
  await actualizarEstadoPedido(orderId, 'payment_failed')
}

function metodoDelPago(p: MpPayment): MetodoDeCobro {
  return p.payment_method_id === 'yape' ? 'YAPE' : 'TARJETA'
}

/**
 * Aplica lo que dice Mercado Pago sobre un pago. Recibe siempre el pago LEÍDO de
 * la API con el token del comercio —nunca el cuerpo de un webhook— y comprueba
 * que sea de este pedido, de esta cuenta y por el importe correcto antes de dar
 * la comida por pagada.
 */
export async function aplicarPago(
  orderId: string,
  pago: MpPayment,
  mpUserId: string,
): Promise<'paid' | 'failed' | 'pending' | 'ignored'> {
  if (pago.external_reference !== orderId) return 'ignored'
  if (pago.collector_id != null && String(pago.collector_id) !== mpUserId) {
    console.error(`[cobro] Pago ${pago.id} cobrado por otra cuenta (${pago.collector_id}), pedido ${orderId}`)
    return 'ignored'
  }

  if (pago.status === 'approved') {
    const fila = await queryOne<{ charged_amount: string }>(
      `SELECT charged_amount FROM merchant_charges WHERE order_id = $1`,
      [orderId],
    )
    const esperado = Number(fila?.charged_amount ?? NaN)
    if (!(pago.transaction_amount + 0.005 >= esperado)) {
      // Plan 92: puede ser un pago que empezó a tiempo con el precio CON promo y
      // llegó después de que el barrido la quitara. Ese pago no se ignora: se
      // restaura la promo tal cual estaba y se da por pagado.
      const { restaurarPromo } = await import('./promoPlazo')
      if (!(await restaurarPromo(orderId, pago.transaction_amount))) {
        console.error(`[cobro] Pago ${pago.id} por S/ ${pago.transaction_amount}, se esperaba S/ ${esperado} (pedido ${orderId})`)
        return 'ignored'
      }
    }
    await confirmarCobroDeComida(orderId, String(pago.id), metodoDelPago(pago))
    await guardarComisionReal(orderId, pago)
    return 'paid'
  }

  if (pago.status === 'rejected' || pago.status === 'cancelled') {
    await marcarComidaFallida(orderId)
    return 'failed'
  }

  if (pago.status === 'refunded' || pago.status === 'charged_back') {
    // El dinero volvió al cliente desde la cuenta del comercio: por un
    // reembolso nuestro (ya registrado en `refunds`) o por un contracargo, que
    // retira los fondos de la cuenta que cobró.
    await query(
      `UPDATE merchant_charges SET status = 'REFUNDED'
        WHERE order_id = $1 AND provider_ref = $2`,
      [orderId, String(pago.id)],
    )
    console.warn(`[cobro] Pago ${pago.id} ${pago.status} (pedido ${orderId})`)
    return 'ignored'
  }

  return 'pending'
}

// ── Conciliación ──

const ultimaConciliacion = new Map<string, number>()
const CONCILIAR_CADA_MS = 5_000

/**
 * Pregunta a Mercado Pago por los pagos del pedido y aplica el aprobado, si lo
 * hay. En sandbox no llegan webhooks y en producción uno puede perderse.
 *
 * El polling de la app la llama cada pocos segundos; `forzar` salta el límite de
 * una consulta cada 5 s por pedido, para el barrido, que pregunta una sola vez
 * antes de cancelar.
 */
export async function conciliarPedido(
  orderId: string,
  merchantId: string,
  { forzar = false }: { forzar?: boolean } = {},
): Promise<'paid' | 'pending'> {
  if (!isMercadoPagoConfigured()) return 'pending'
  const ahora = Date.now()
  if (!forzar && ahora - (ultimaConciliacion.get(orderId) ?? 0) < CONCILIAR_CADA_MS) return 'pending'
  ultimaConciliacion.set(orderId, ahora)
  if (ultimaConciliacion.size > 5_000) ultimaConciliacion.clear()

  const cred = await credencialesDeCobro(merchantId)
  if (!cred) return 'pending'
  const pagos = await buscarPagosDelPedido(cred.accessToken, orderId)
  // Uno aprobado gana sobre cualquier rechazo anterior del mismo pedido.
  const aprobado = pagos.find((p) => p.status === 'approved')
  if (aprobado && (await aplicarPago(orderId, aprobado, cred.mpUserId)) === 'paid') return 'paid'
  return 'pending'
}

// ── Cancelar lo que nunca se pagó ──

/**
 * `SIN_PAGO` y `CLIENTE_DESISTIO`: nadie dice haber pagado.
 * `PAGO_NO_RECIBIDO` y `PAGO_SIN_CONFIRMAR` (QR manual): el cliente subió su
 * comprobante y el comercio dijo que no le llegó, o no contestó en 20 minutos.
 */
export type MotivoSinPago = 'SIN_PAGO' | 'CLIENTE_DESISTIO' | 'PAGO_NO_RECIBIDO' | 'PAGO_SIN_CONFIRMAR'

const CON_COMPROBANTE: MotivoSinPago[] = ['PAGO_NO_RECIBIDO', 'PAGO_SIN_CONFIRMAR']

const AVISO_AL_CLIENTE: Record<MotivoSinPago, { titulo: string; cuerpo: string } | null> = {
  SIN_PAGO: {
    titulo: 'Tu pedido se canceló',
    cuerpo: 'No recibimos el pago a tiempo y el local no llegó a prepararlo. No se te cobró nada.',
  },
  CLIENTE_DESISTIO: null,
  PAGO_NO_RECIBIDO: {
    titulo: 'El local no encontró tu pago',
    cuerpo: 'Revisó su Yape y tu pago no estaba, así que canceló el pedido. Si sí pagaste, escríbenos con tu comprobante.',
  },
  PAGO_SIN_CONFIRMAR: {
    titulo: 'El local no confirmó tu pago',
    cuerpo: 'Pasaron 20 minutos sin que el local confirmara tu pago y el pedido se canceló. Si ya pagaste, escríbenos: tenemos tu comprobante.',
  },
}

/**
 * Cancela un pedido de comercio que no se pagó. Lo usan el barrido (motivo
 * `SIN_PAGO`) y el cliente que decide no pagarlo (`CLIENTE_DESISTIO`).
 *
 * Solo toca pedidos sin pagar. Los pagados tienen su cancelación aparte: la
 * voluntaria del cliente no devuelve dinero. La cocina no lo vio nunca —el tablero filtra por pagado— y la
 * flota tampoco, así que no hay a quién más avisar que al cliente.
 *
 * Los cupos de promoción se liberan solos: se cuentan sobre pedidos no
 * cancelados.
 *
 * @returns `false` si el pedido ya no estaba para cancelar (pagado, cancelado o
 *          inexistente).
 */
export async function cancelarComercioSinPagar(
  orderId: string,
  motivo: MotivoSinPago,
  cancelledBy: string | null,
  { avisar = true, notas = null }: { avisar?: boolean; notas?: string | null } = {},
): Promise<boolean> {
  // Un pedido con comprobante en revisión no lo cancela el cliente ni el barrido
  // de `SIN_PAGO`: el cliente dice haber pagado y eso lo resuelve el comercio.
  const enRevision = CON_COMPROBANTE.includes(motivo)
  const fila = await withTransaction(async (client) => {
    const { rows } = await client.query<{ client_id: string }>(
      `UPDATE orders SET status = 'CANCELLED', cancel_reason_code = $2, cancel_notes = $4
        WHERE id = $1
          AND order_kind = 'MERCHANT'
          AND status IN ('PENDING_ASSIGNMENT', 'PREPARING')
          AND CASE WHEN $3
                   THEN payment_status = 'awaiting_confirmation'
                   ELSE payment_status IS DISTINCT FROM 'paid'
                    AND payment_status IS DISTINCT FROM 'awaiting_confirmation'
              END
        RETURNING client_id`,
      [orderId, motivo, enRevision, notas],
    )
    if (rows.length === 0) return null

    await client.query(
      `UPDATE merchant_orders SET status = 'CANCELLED' WHERE order_id = $1 AND status IN ('PREPARING','READY')`,
      [orderId],
    )
    await client.query(
      `UPDATE merchant_charges SET status = 'FAILED', rejected_reason = COALESCE($2, rejected_reason)
        WHERE order_id = $1 AND status = 'PENDING'`,
      [orderId, notas],
    )
    await auditar(client, {
      orderId,
      clientId: rows[0].client_id,
      driverId: null,
      action: motivo === 'SIN_PAGO' ? 'ORDER_EXPIRED' : 'ORDER_CANCELLED',
      reasonCode: motivo,
      reasonNotes: null,
      cancelledBy,
    })
    return rows[0]
  })
  if (!fila) return false

  getIo().to(`order:${orderId}`).emit('order:cancelled', { orderId, reason: motivo })
  getIo().to(`order:${orderId}`).emit('order:deleted', { orderId })
  getIo().to(DRIVERS_ROOM).emit('order:deleted', { orderId })
  // Queda la fila de `merchant_charges` (FAILED), así que el pedido se conserva
  // como CANCELLED: es el rastro de un intento de cobro.
  await borrarPedidoSiNoTieneDinero(orderId)

  const aviso = AVISO_AL_CLIENTE[motivo]
  if (aviso && avisar) {
    notifyUser(fila.client_id, aviso.titulo, aviso.cuerpo, { type: 'merchant_order_unpaid', orderId }).catch(
      () => {},
    )
  }
  return true
}

/**
 * Barrido: cancela los pedidos de comercio que siguen sin pagar pasado
 * `SIN_PAGO_TTL_MINUTES`. Antes de cancelar le pregunta una vez a Mercado Pago:
 * un pago aprobado cuyo aviso se perdió no debe terminar en una cancelación.
 *
 * Usa `published_at` (timestamptz) y no `created_at`, que es `timestamp` sin
 * zona y obligaría a pensar en la del servidor.
 */
export async function barrerComerciosSinPagar(): Promise<number> {
  // `reciente`: el primer barrido tras desplegar encuentra pedidos sin pagar de
  // hace semanas. Se cancelan igual, pero sin una push que al cliente ya no le
  // dice nada.
  const vencidos = await query<{ id: string; merchant_id: string; reciente: boolean }>(
    `SELECT id, merchant_id, published_at > now() - interval '1 day' AS reciente FROM orders
      WHERE order_kind = 'MERCHANT'
        AND payment_status IS DISTINCT FROM 'paid'
        -- Con comprobante subido el reloj es otro: 20 min para que el comercio
        -- confirme (barrerPagosSinConfirmar).
        AND payment_status IS DISTINCT FROM 'awaiting_confirmation'
        AND status IN ('PENDING_ASSIGNMENT', 'PREPARING')
        AND published_at < now() - make_interval(mins => $1)
      LIMIT 50`,
    [SIN_PAGO_TTL_MINUTES],
  )
  let cancelados = 0
  for (const v of vencidos) {
    try {
      if ((await conciliarPedido(v.id, v.merchant_id, { forzar: true })) === 'paid') continue
      if (await cancelarComercioSinPagar(v.id, 'SIN_PAGO', null, { avisar: v.reciente })) cancelados++
    } catch (err) {
      console.error(`[cobro] No se pudo cerrar el pedido sin pagar ${v.id}:`, (err as Error).message)
    }
  }
  return cancelados
}
