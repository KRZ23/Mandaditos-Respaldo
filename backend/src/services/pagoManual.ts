// ============================================================
// Cobro con el QR de Yape del comercio (ciclo 81)
// ============================================================
// Para el comercio que no se afilia a Mercado Pago. El cliente paga al Yape
// del local, sube la captura —obligatoria, para auditoría— y el COMERCIO
// confirma en el panel que el dinero le llegó. Recién entonces el pedido va a
// cocina y a la flota, por la misma regla de siempre: solo se ve lo pagado.
//
// La verificación es del comercio y queda escrito en sus condiciones: tiene
// que mirar su app de Yape, no la captura, porque una captura se falsifica.

import { writeFile, mkdir, unlink } from 'fs/promises'
import { query, queryOne } from '../db'
import { getIo } from '../ws/io'
import { notifyAdmins, notifyUser, notifyUsers } from './notifications'
import { anunciarPedidoPagado } from './merchantOrders'
import { cancelarComercioSinPagar } from './cobroComercio'
import {
  UPLOADS_DIR,
  contenidoCoincideConTipo,
  generatePayproofFilename,
  resolvePayproofPath,
} from '../config/uploads'

/** Minutos que tiene el comercio para confirmar, desde que llega la captura. */
export const CONFIRMAR_PAGO_MINUTOS = 20

export class PagoManualRechazado extends Error {
  constructor(
    readonly codigo: string,
    message: string,
    readonly status = 409,
  ) {
    super(message)
  }
}

/** Quién del comercio se entera: de turno y dueños, como un pedido nuevo. */
async function avisarAlComercio(merchantId: string, titulo: string, cuerpo: string, orderId: string) {
  const filas = await query<{ user_id: string }>(
    `SELECT user_id FROM merchant_users WHERE merchant_id = $1 AND is_on_call = true
     UNION
     SELECT user_id FROM merchant_users WHERE merchant_id = $1 AND merchant_role = 'OWNER'`,
    [merchantId],
  )
  const ids = [...new Set(filas.map((f) => f.user_id))]
  if (ids.length) await notifyUsers(ids, titulo, cuerpo, { type: 'merchant_payment_pending', orderId })
}

/**
 * El cliente sube la captura de su pago. Pasa el pedido a
 * `awaiting_confirmation` y le da al comercio 20 minutos. Subir otra captura
 * mientras espera la reemplaza y reinicia el plazo (se equivocó de imagen).
 */
export async function guardarComprobante(p: {
  orderId: string
  clientId: string
  buffer: Buffer
  mimetype: string
}): Promise<{ deadline: string }> {
  const pedido = await queryOne<{
    client_id: string
    merchant_id: string
    status: string
    payment_status: string | null
    provider: string
    cobro: string
    proof_file_name: string | null
    charged_amount: string
  }>(
    `SELECT o.client_id, o.merchant_id, o.status, o.payment_status,
            mc.provider, mc.status AS cobro, mc.proof_file_name, mc.charged_amount
       FROM orders o JOIN merchant_charges mc ON mc.order_id = o.id
      WHERE o.id = $1 AND o.order_kind = 'MERCHANT'`,
    [p.orderId],
  )
  if (!pedido || pedido.client_id !== p.clientId) throw new PagoManualRechazado('no_encontrado', 'Pedido no encontrado.', 404)
  if (pedido.provider !== 'QR_MANUAL') throw new PagoManualRechazado('no_es_qr', 'Este pedido se paga con Mercado Pago.')
  if (pedido.payment_status === 'paid' || pedido.cobro === 'PAID') throw new PagoManualRechazado('ya_pagado', 'Este pedido ya está pagado.')
  if (!['PENDING_ASSIGNMENT', 'PREPARING'].includes(pedido.status)) {
    throw new PagoManualRechazado('cerrado', 'Este pedido ya no está esperando pago.')
  }

  // Se mira el contenido, no la etiqueta: un archivo cualquiera con
  // `image/png` no entra al disco.
  const nombre = generatePayproofFilename(p.mimetype)
  if (!nombre || !contenidoCoincideConTipo(p.buffer.subarray(0, 12), p.mimetype)) {
    throw new PagoManualRechazado('archivo_invalido', 'Sube la captura como imagen JPG, PNG o WebP.', 400)
  }
  const ruta = resolvePayproofPath(nombre)!
  await mkdir(UPLOADS_DIR, { recursive: true })
  await writeFile(ruta, p.buffer)

  const fila = await queryOne<{ deadline: Date }>(
    `UPDATE merchant_charges
        SET proof_file_name = $2, proof_uploaded_at = now(), status = 'PENDING',
            confirm_deadline_at = now() + make_interval(mins => $3), rejected_reason = NULL
      WHERE order_id = $1 AND status IN ('PENDING','FAILED')
      RETURNING confirm_deadline_at AS deadline`,
    [p.orderId, nombre, CONFIRMAR_PAGO_MINUTOS],
  )
  if (!fila) {
    await unlink(ruta).catch(() => {})
    throw new PagoManualRechazado('cerrado', 'Este pedido ya no está esperando pago.')
  }
  await query(
    `UPDATE orders SET payment_status = 'awaiting_confirmation'
      WHERE id = $1 AND payment_status IS DISTINCT FROM 'paid'`,
    [p.orderId],
  )
  // La captura anterior, si la hubo, ya no es la que cuenta.
  if (pedido.proof_file_name && pedido.proof_file_name !== nombre) {
    const vieja = resolvePayproofPath(pedido.proof_file_name)
    if (vieja) await unlink(vieja).catch(() => {})
  }

  getIo().to(`merchant:${pedido.merchant_id}`).emit('merchant:payment:pending', {
    orderId: p.orderId,
    merchantId: pedido.merchant_id,
    amount: Number(pedido.charged_amount),
    deadline: fila.deadline.toISOString(),
  })
  avisarAlComercio(
    pedido.merchant_id,
    'Pago por confirmar',
    `Un cliente dice que te pagó S/ ${Number(pedido.charged_amount).toFixed(2)} por Yape. Revísalo en tu app de Yape y confírmalo en el panel.`,
    p.orderId,
  ).catch(() => {})

  return { deadline: fila.deadline.toISOString() }
}

export interface PagoPorConfirmar {
  orderId: string
  code: string
  amount: number
  clientName: string
  items: string | null
  proofUploadedAt: string
  deadline: string
}

/** Lo que el panel muestra en "Pagos por confirmar". */
export async function listarPorConfirmar(merchantId: string): Promise<PagoPorConfirmar[]> {
  const filas = await query<{
    order_id: string
    charged_amount: string
    first_name: string
    last_name: string
    item_description: string | null
    proof_uploaded_at: Date
    confirm_deadline_at: Date
  }>(
    `SELECT mc.order_id, mc.charged_amount, u.first_name, u.last_name, o.item_description,
            mc.proof_uploaded_at, mc.confirm_deadline_at
       FROM merchant_charges mc
       JOIN orders o ON o.id = mc.order_id
       JOIN users u ON u.id = o.client_id
      WHERE o.merchant_id = $1
        AND mc.provider = 'QR_MANUAL' AND mc.status = 'PENDING' AND mc.proof_file_name IS NOT NULL
        AND o.payment_status = 'awaiting_confirmation' AND o.status <> 'CANCELLED'
      ORDER BY mc.confirm_deadline_at`,
    [merchantId],
  )
  return filas.map((f) => ({
    orderId: f.order_id,
    code: codigoDePago(f.order_id),
    amount: Number(f.charged_amount),
    // Primer nombre e inicial: lo justo para reconocer el yapeo (ciclo 28).
    clientName: `${f.first_name} ${f.last_name.charAt(0)}.`.trim(),
    items: f.item_description,
    proofUploadedAt: f.proof_uploaded_at.toISOString(),
    deadline: f.confirm_deadline_at.toISOString(),
  }))
}

/**
 * Código corto del pedido para que el cliente lo ponga en el mensaje del
 * yapeo y el comercio lo encuentre en su historial.
 */
export function codigoDePago(orderId: string): string {
  return orderId.replace(/-/g, '').slice(0, 6).toUpperCase()
}

/** El comercio vio el dinero en su Yape: el pedido pasa a cocina. */
export async function confirmarPagoManual(orderId: string, merchantId: string, userId: string): Promise<void> {
  const fila = await queryOne<{ client_id: string }>(
    `UPDATE merchant_charges mc
        SET status = 'PAID', paid_at = now(), confirmed_by = $3, confirmed_at = now()
       FROM orders o
      WHERE mc.order_id = $1 AND o.id = mc.order_id AND o.merchant_id = $2
        AND mc.provider = 'QR_MANUAL' AND mc.status = 'PENDING' AND mc.proof_file_name IS NOT NULL
        AND o.status <> 'CANCELLED'
      RETURNING o.client_id`,
    [orderId, merchantId, userId],
  )
  if (!fila) throw new PagoManualRechazado('no_pendiente', 'Ese pago ya no está por confirmar.')

  await query(
    `UPDATE orders SET payment_status = 'paid' WHERE id = $1 AND payment_status IS DISTINCT FROM 'paid'`,
    [orderId],
  )
  // Mismo camino que un pago de Mercado Pago: aviso a cocina y al cliente; la
  // flota lo toma en la siguiente pasada del barrido.
  await anunciarPedidoPagado(orderId)
  getIo().to(`merchant:${merchantId}`).emit('merchant:payment:resolved', { orderId, merchantId, paid: true })
}

/** El pago no estaba en el Yape del comercio. Se cancela con el motivo. */
export async function rechazarPagoManual(
  orderId: string,
  merchantId: string,
  userId: string,
  motivo: string,
): Promise<void> {
  const delComercio = await queryOne<{ ok: boolean }>(
    `SELECT true AS ok FROM orders WHERE id = $1 AND merchant_id = $2`,
    [orderId, merchantId],
  )
  if (!delComercio) throw new PagoManualRechazado('no_encontrado', 'Pedido no encontrado.', 404)

  const cancelado = await cancelarComercioSinPagar(orderId, 'PAGO_NO_RECIBIDO', userId, { notas: motivo })
  if (!cancelado) throw new PagoManualRechazado('no_pendiente', 'Ese pago ya no está por confirmar.')

  getIo().to(`merchant:${merchantId}`).emit('merchant:payment:resolved', { orderId, merchantId, paid: false })
  // Un cliente con comprobante y un comercio que dice que no le llegó es un
  // posible conflicto: que alguien del equipo lo tenga a la vista.
  notifyAdmins(
    'Pago con QR rechazado',
    `Un comercio dijo no haber recibido el pago del pedido ${codigoDePago(orderId)}. Motivo: ${motivo.slice(0, 120)}`,
    { type: 'manual_payment_rejected', orderId },
  ).catch(() => {})
}

/**
 * Barrido: el comercio no confirmó en 20 minutos. Se cancela y se avisa a los
 * tres: el cliente (tiene su comprobante), el comercio y el equipo.
 */
export async function barrerPagosSinConfirmar(): Promise<number> {
  const vencidos = await query<{ order_id: string; merchant_id: string; client_id: string }>(
    `SELECT mc.order_id, o.merchant_id, o.client_id
       FROM merchant_charges mc JOIN orders o ON o.id = mc.order_id
      WHERE mc.provider = 'QR_MANUAL' AND mc.status = 'PENDING' AND mc.proof_file_name IS NOT NULL
        AND mc.confirm_deadline_at < now()
        AND o.payment_status = 'awaiting_confirmation'
        AND o.status IN ('PENDING_ASSIGNMENT', 'PREPARING')
      LIMIT 50`,
  )
  let n = 0
  for (const v of vencidos) {
    try {
      if (!(await cancelarComercioSinPagar(v.order_id, 'PAGO_SIN_CONFIRMAR', null))) continue
      n++
      getIo().to(`merchant:${v.merchant_id}`).emit('merchant:payment:resolved', {
        orderId: v.order_id,
        merchantId: v.merchant_id,
        paid: false,
      })
      avisarAlComercio(
        v.merchant_id,
        'Pago sin confirmar',
        `El pedido ${codigoDePago(v.order_id)} se canceló porque no confirmaste el pago a tiempo. Si el dinero te llegó, devuélveselo al cliente.`,
        v.order_id,
      ).catch(() => {})
      notifyAdmins(
        'Pago con QR sin confirmar',
        `El pedido ${codigoDePago(v.order_id)} se canceló: el comercio no confirmó el comprobante del cliente en ${CONFIRMAR_PAGO_MINUTOS} min.`,
        { type: 'manual_payment_expired', orderId: v.order_id },
      ).catch(() => {})
    } catch (err) {
      console.error(`[pagoManual] No se pudo cerrar ${v.order_id}:`, (err as Error).message)
    }
  }
  return n
}

/** ¿Puede esta persona ver la captura de este pedido? */
export async function puedeVerComprobante(
  orderId: string,
  userId: string,
  rol: string,
): Promise<string | null> {
  const fila = await queryOne<{ proof_file_name: string | null; client_id: string; merchant_id: string }>(
    `SELECT mc.proof_file_name, o.client_id, o.merchant_id
       FROM merchant_charges mc JOIN orders o ON o.id = mc.order_id WHERE o.id = $1`,
    [orderId],
  )
  if (!fila?.proof_file_name) return null
  if (rol === 'PLATFORM_ADMIN' || fila.client_id === userId) return fila.proof_file_name
  const miembro = await queryOne(
    `SELECT 1 FROM merchant_users WHERE merchant_id = $1 AND user_id = $2`,
    [fila.merchant_id, userId],
  )
  return miembro ? fila.proof_file_name : null
}
