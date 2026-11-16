import { query, queryOne } from '../db'
import { getIo } from '../ws/io'
import { notifyMerchant, notifyUser } from './notifications'

// ============================================================
// Chat cliente ↔ local (plan 100, 2026-11-15)
// ============================================================
// Para coordinar un pedido de comida con el local y, sobre todo, su
// reembolso. A diferencia del chat con el repartidor NO es de punta a punta:
// lo atiende todo el equipo del local desde el panel y queda como prueba si el
// cliente reclama. La política de privacidad lo dice.
//
// Ventana: abierto mientras el pedido sigue vivo. Cerrado el pedido, sigue
// abierto mientras haya un reembolso sin terminar, y 24 h más después del
// último reembolso terminado (o del cierre, si no hubo reembolso).

export const HORAS_TRAS_CIERRE = Number(process.env.MERCHANT_CHAT_HOURS_AFTER ?? 24)
const MAX_MENSAJES_POR_PEDIDO = 300
/**
 * Cuánto se guarda: dos años, el plazo del Libro de Reclamaciones, porque el
 * chat es la prueba de lo que se acordó. Lo cita la política de privacidad.
 */
export const DIAS_CHAT_COMERCIO = 730

export async function purgarChatComercio(): Promise<number> {
  const r = await query<{ id: string }>(
    `DELETE FROM merchant_chat_messages WHERE created_at < now() - make_interval(days => $1) RETURNING id`,
    [DIAS_CHAT_COMERCIO],
  )
  return r.length
}

export class ChatComercioError extends Error {
  constructor(public codigo: 'no_encontrado' | 'cerrado' | 'demasiados', mensaje: string) {
    super(mensaje)
  }
}

export interface EstadoReembolso {
  id: string
  amount: number
  kind: 'TOTAL' | 'PARCIAL'
  method: 'TARJETA' | 'YAPE' | 'PLIN'
  status: 'PENDING' | 'SENT' | 'DONE' | 'FAILED'
  createdAt: string
  completedAt: string | null
  hasProof: boolean
}

interface FilaPedido {
  id: string
  client_id: string
  merchant_id: string
  merchant_name: string
  client_name: string
  status: string
  closed_at: string | null
}

/** Los reembolsos de un pedido, como los ve su cliente. */
export async function reembolsosDelPedido(orderId: string): Promise<EstadoReembolso[]> {
  const filas = await query<{
    id: string; amount: string; kind: 'TOTAL' | 'PARCIAL'; method: 'TARJETA' | 'YAPE' | 'PLIN'
    status: EstadoReembolso['status']; created_at: string; completed_at: string | null; proof_file_name: string | null
  }>(
    `SELECT id, amount, kind, method, status, created_at, completed_at, proof_file_name
       FROM refunds WHERE order_id = $1 ORDER BY created_at`,
    [orderId],
  )
  return filas.map((r) => ({
    id: r.id,
    amount: Number(r.amount),
    kind: r.kind,
    method: r.method,
    status: r.status,
    createdAt: new Date(r.created_at).toISOString(),
    completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
    hasProof: !!r.proof_file_name,
  }))
}

/**
 * Hasta cuándo se puede escribir. `null` = abierto sin fecha (pedido vivo o
 * reembolso sin terminar). Pura, para probarla sin base.
 */
export function cierreDelChat(
  p: { status: string; closedAt: Date | null },
  reembolsos: Array<{ status: string; completedAt: Date | null }>,
  horas = HORAS_TRAS_CIERRE,
): Date | null {
  const cerrado = ['DELIVERED', 'COMPLETED_CONFIRMED', 'CANCELLED'].includes(p.status)
  if (!cerrado) return null
  if (reembolsos.some((r) => r.status !== 'DONE')) return null
  const desde = [p.closedAt, ...reembolsos.map((r) => r.completedAt)]
    .filter((d): d is Date => d instanceof Date)
    .reduce<Date | null>((max, d) => (!max || d > max ? d : max), null)
  // Sin fecha de cierre (no debería pasar): se cierra ya, no se deja abierto para siempre.
  if (!desde) return new Date(0)
  return new Date(desde.getTime() + horas * 3600_000)
}

async function pedido(orderId: string): Promise<FilaPedido | null> {
  return queryOne<FilaPedido>(
    `SELECT o.id, o.client_id, o.merchant_id, m.name AS merchant_name,
            u.first_name || ' ' || left(u.last_name, 1) || '.' AS client_name,
            o.status, o.closed_at
       FROM orders o
       JOIN merchants m ON m.id = o.merchant_id
       JOIN users u ON u.id = o.client_id
      WHERE o.id = $1 AND o.order_kind = 'MERCHANT'`,
    [orderId],
  )
}

async function ventana(p: FilaPedido) {
  const reembolsos = await reembolsosDelPedido(p.id)
  const cierre = cierreDelChat(
    { status: p.status, closedAt: p.closed_at ? new Date(p.closed_at) : null },
    reembolsos.map((r) => ({ status: r.status, completedAt: r.completedAt ? new Date(r.completedAt) : null })),
  )
  return { abierto: cierre === null || cierre.getTime() > Date.now(), cierre, reembolsos }
}

export interface MensajeChat {
  id: string
  senderSide: 'CLIENT' | 'MERCHANT'
  senderName: string
  body: string
  clientMsgId: string
  createdAt: string
  readByClientAt: string | null
  readByMerchantAt: string | null
  /** La captura de una devolución: la imagen se pide aparte, con sesión. */
  refundId: string | null
}

async function mensajes(orderId: string): Promise<MensajeChat[]> {
  const filas = await query<{
    id: string; sender_side: 'CLIENT' | 'MERCHANT'; sender_name: string; body: string; client_msg_id: string
    created_at: string; read_by_client_at: string | null; read_by_merchant_at: string | null; refund_id: string | null
  }>(
    `SELECT c.id, c.sender_side, c.body, c.client_msg_id, c.created_at, c.read_by_client_at, c.read_by_merchant_at, c.refund_id,
            CASE WHEN c.sender_side = 'MERCHANT' THEN m.name
                 ELSE u.first_name || ' ' || left(u.last_name, 1) || '.' END AS sender_name
       FROM merchant_chat_messages c
       JOIN merchants m ON m.id = c.merchant_id
       JOIN users u ON u.id = c.sender_id
      WHERE c.order_id = $1
      ORDER BY c.created_at, c.id`,
    [orderId],
  )
  return filas.map((f) => ({
    id: f.id,
    senderSide: f.sender_side,
    senderName: f.sender_name,
    body: f.body,
    clientMsgId: f.client_msg_id,
    createdAt: new Date(f.created_at).toISOString(),
    readByClientAt: f.read_by_client_at ? new Date(f.read_by_client_at).toISOString() : null,
    readByMerchantAt: f.read_by_merchant_at ? new Date(f.read_by_merchant_at).toISOString() : null,
    refundId: f.refund_id,
  }))
}

/**
 * La conversación de un pedido. `lado` dice quién pregunta; el dueño del
 * pedido o un miembro del local (eso lo comprueba la ruta). Devuelve null si
 * el pedido no es de ese cliente / local.
 */
export async function conversacion(orderId: string, quien: { lado: 'CLIENT'; userId: string } | { lado: 'MERCHANT'; merchantId: string }) {
  const p = await pedido(orderId)
  if (!p) return null
  if (quien.lado === 'CLIENT' ? p.client_id !== quien.userId : p.merchant_id !== quien.merchantId) return null
  const v = await ventana(p)
  return {
    orderId: p.id,
    merchantId: p.merchant_id,
    merchantName: p.merchant_name,
    clientName: p.client_name,
    orderStatus: p.status,
    open: v.abierto,
    closesAt: v.cierre ? v.cierre.toISOString() : null,
    refunds: v.reembolsos,
    messages: await mensajes(p.id),
  }
}

export async function enviar(
  orderId: string,
  quien: { lado: 'CLIENT'; userId: string } | { lado: 'MERCHANT'; merchantId: string; userId: string },
  body: string,
  clientMsgId: string,
  opciones: { refundId?: string; ignorarVentana?: boolean } = {},
): Promise<MensajeChat> {
  const p = await pedido(orderId)
  if (!p || (quien.lado === 'CLIENT' ? p.client_id !== quien.userId : p.merchant_id !== quien.merchantId)) {
    throw new ChatComercioError('no_encontrado', 'Pedido no encontrado')
  }
  if (!opciones.ignorarVentana && !(await ventana(p)).abierto) {
    throw new ChatComercioError('cerrado', 'Este chat ya se cerró. Si tienes un problema, usa el Libro de Reclamaciones.')
  }
  const total = await queryOne<{ n: number }>('SELECT count(*)::int AS n FROM merchant_chat_messages WHERE order_id = $1', [p.id])
  if ((total?.n ?? 0) >= MAX_MENSAJES_POR_PEDIDO) {
    throw new ChatComercioError('demasiados', 'Esta conversación llegó a su límite de mensajes.')
  }
  // Idempotente: reenviar el mismo clientMsgId devuelve el mensaje ya guardado.
  const fila = await queryOne<{ id: string; created_at: string; nuevo: boolean }>(
    `WITH ins AS (
       INSERT INTO merchant_chat_messages (order_id, merchant_id, sender_id, sender_side, body, client_msg_id,
                                           read_by_client_at, read_by_merchant_at, refund_id)
       VALUES ($1, $2, $3, $4::varchar, $5, $6,
               CASE WHEN $4::varchar = 'CLIENT' THEN now() END, CASE WHEN $4::varchar = 'MERCHANT' THEN now() END, $7)
       ON CONFLICT (sender_id, client_msg_id) DO NOTHING
       RETURNING id, created_at, true AS nuevo
     )
     SELECT * FROM ins
     UNION ALL
     SELECT id, created_at, false FROM merchant_chat_messages
      WHERE sender_id = $3 AND client_msg_id = $6 AND NOT EXISTS (SELECT 1 FROM ins)`,
    [p.id, p.merchant_id, quien.userId, quien.lado, body, clientMsgId, opciones.refundId ?? null],
  )
  const senderName = quien.lado === 'MERCHANT' ? p.merchant_name : p.client_name
  const msg: MensajeChat = {
    id: fila!.id,
    senderSide: quien.lado,
    senderName,
    body,
    clientMsgId,
    createdAt: new Date(fila!.created_at).toISOString(),
    readByClientAt: null,
    readByMerchantAt: null,
    refundId: opciones.refundId ?? null,
  }
  if (!fila!.nuevo) return msg

  const evento = { id: msg.id, orderId: p.id, merchantId: p.merchant_id, senderSide: msg.senderSide, senderName, body, clientMsgId, createdAt: msg.createdAt, refundId: msg.refundId }
  try {
    const io = getIo()
    io.to(`user:${p.client_id}`).emit('merchant-chat:message', evento)
    io.to(`merchant:${p.merchant_id}`).emit('merchant-chat:message', evento)
  } catch {
    // Sin socket (pruebas): queda el push.
  }
  const resumen = body.length > 120 ? `${body.slice(0, 117)}…` : body
  if (quien.lado === 'CLIENT') {
    notifyMerchant(p.merchant_id, `Mensaje de ${p.client_name}`, resumen, {
      type: 'merchant_chat_message', orderId: p.id, merchantId: p.merchant_id,
    }).catch(() => {})
  } else {
    notifyUser(p.client_id, p.merchant_name, resumen, {
      type: 'merchant_chat_message', orderId: p.id, merchantId: p.merchant_id,
    }).catch(() => {})
  }
  return msg
}

/** Marca como leído lo que escribió el otro lado. */
export async function marcarLeido(orderId: string, lado: 'CLIENT' | 'MERCHANT'): Promise<void> {
  if (lado === 'CLIENT') {
    await query(`UPDATE merchant_chat_messages SET read_by_client_at = now()
                  WHERE order_id = $1 AND sender_side = 'MERCHANT' AND read_by_client_at IS NULL`, [orderId])
  } else {
    await query(`UPDATE merchant_chat_messages SET read_by_merchant_at = now()
                  WHERE order_id = $1 AND sender_side = 'CLIENT' AND read_by_merchant_at IS NULL`, [orderId])
  }
}

/** La bandeja del local: una fila por pedido con conversación, lo sin leer primero. */
export async function bandejaDelLocal(merchantId: string) {
  const filas = await query<{
    order_id: string; client_name: string; order_status: string; last_body: string; last_side: 'CLIENT' | 'MERCHANT'
    last_at: string; unread: number; refund_pending: boolean
  }>(
    `SELECT o.id AS order_id,
            u.first_name || ' ' || left(u.last_name, 1) || '.' AS client_name,
            o.status AS order_status,
            ult.body AS last_body, ult.sender_side AS last_side, ult.created_at AS last_at,
            (SELECT count(*)::int FROM merchant_chat_messages x
              WHERE x.order_id = o.id AND x.sender_side = 'CLIENT' AND x.read_by_merchant_at IS NULL) AS unread,
            EXISTS (SELECT 1 FROM refunds r WHERE r.order_id = o.id AND r.status <> 'DONE') AS refund_pending
       FROM orders o
       JOIN users u ON u.id = o.client_id
       JOIN LATERAL (
         SELECT body, sender_side, created_at FROM merchant_chat_messages c
          WHERE c.order_id = o.id ORDER BY created_at DESC LIMIT 1
       ) ult ON true
      WHERE o.merchant_id = $1
      ORDER BY (SELECT count(*) FROM merchant_chat_messages x
                 WHERE x.order_id = o.id AND x.sender_side = 'CLIENT' AND x.read_by_merchant_at IS NULL) > 0 DESC,
               ult.created_at DESC
      LIMIT 100`,
    [merchantId],
  )
  return filas.map((f) => ({
    orderId: f.order_id,
    code: f.order_id.slice(-4).toUpperCase(),
    clientName: f.client_name,
    orderStatus: f.order_status,
    lastMessage: f.last_body,
    lastSide: f.last_side,
    lastAt: new Date(f.last_at).toISOString(),
    unread: f.unread,
    refundPending: f.refund_pending,
  }))
}

/**
 * El local subió la captura de una devolución por el panel: se publica en el
 * chat a nombre del local, sin que tenga que mandarla aparte. Va aunque la
 * ventana esté por cerrarse: es justo lo que el cliente espera ver.
 */
export async function publicarComprobanteDevolucion(refund: { id: string; order_id: string; amount: string | number; method: string }, userId: string, merchantId: string): Promise<void> {
  const medio = refund.method === 'PLIN' ? 'Plin' : refund.method === 'TARJETA' ? 'tu tarjeta' : 'Yape'
  await enviar(
    refund.order_id,
    { lado: 'MERCHANT', merchantId, userId },
    `Te devolvimos S/ ${Number(refund.amount).toFixed(2)} por ${medio}. Aquí está el comprobante.`,
    `devolucion-${refund.id}`,
    { refundId: refund.id, ignorarVentana: true },
  )
}
