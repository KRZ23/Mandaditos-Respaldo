import { query, withTransaction } from '../db'
import { getIo, DRIVERS_ROOM } from '../ws/io'
import { notifyUser, notifyUsers } from './notifications'

const ESTADOS_CANCELABLES = ['PREPARING', 'PENDING_ASSIGNMENT', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT']
export const AVISO_SIN_REEMBOLSO = 'El dinero que pagaste por la comida no será reembolsado. Tu pedido no será entregado. Esta cancelación no se puede deshacer.'
const VERSION_AVISO = 'courier-sin-reembolso-2026-11-12'

/** Cancelación voluntaria del dueño: conserva la venta y nunca solicita devolución. */
export async function cancelarCourierPagado(orderId: string, clientId: string, notas: string) {
  const resultado = await withTransaction(async (client) => {
    const { rows: [order] } = await client.query<{
      client_id: string; merchant_id: string; status: string; payment_status: string; codigo_validado: boolean
    }>(`SELECT client_id, merchant_id, status, payment_status,
               (delivery_code_verified_at IS NOT NULL) AS codigo_validado FROM orders
         WHERE id = $1 AND client_id = $2 AND order_kind = 'MERCHANT' FOR UPDATE`, [orderId, clientId])
    if (!order || order.payment_status !== 'paid' || !ESTADOS_CANCELABLES.includes(order.status)) return null
    // 2026-11-12: con el código de entrega validado ya lo recibió.
    if (order.codigo_validado) return null

    const conEncargo = ['PICKED_UP', 'IN_TRANSIT'].includes(order.status)
    const reason = conEncargo ? 'CLIENTE_DESISTIO_CON_ENCARGO' : 'CLIENTE_DESISTIO'
    await client.query(`UPDATE orders SET status = 'CANCELLED', cancel_reason_code = $2, cancel_notes = $3
                          WHERE id = $1`, [orderId, reason, notas])
    await client.query(`UPDATE merchant_orders SET status = 'CANCELLED', pickup_code_hash = NULL,
                          pickup_code_expires_at = NULL WHERE order_id = $1`, [orderId])
    const { rows: drivers } = await client.query<{ driver_id: string }>(
      `UPDATE deliveries SET released_at = COALESCE(released_at, now()), release_reason = $2,
              custody_state = 'NONE', handoff_code_hash = NULL, handoff_code_expires_at = NULL
        WHERE order_id = $1 AND (released_at IS NULL OR custody_state = 'PENDING_HANDOFF') RETURNING driver_id`,
      [orderId, reason],
    )
    await client.query(`UPDATE order_bids SET status = 'WITHDRAWN' WHERE order_id = $1 AND status = 'PENDING'`, [orderId])
    // El consentimiento pertenece a esta cancelación, no a los términos generales.
    await client.query(
      `INSERT INTO order_audit (order_id, client_id, driver_id, action, snapshot, cancelled_by, reason_code, reason_notes)
       SELECT id, client_id, $3, 'ORDER_CANCELLED',
              to_jsonb(o) || jsonb_build_object('no_refund_ack', true, 'cancel_confirm', 'CANCELAR',
                'no_refund_ack_at', now(), 'no_refund_notice_version', $4::text, 'no_refund_notice', $5::text),
              $2, $6, $7 FROM orders o WHERE id = $1`,
      [orderId, clientId, drivers[0]?.driver_id ?? null, VERSION_AVISO, AVISO_SIN_REEMBOLSO, reason, notas],
    )
    return { merchantId: order.merchant_id, drivers, reason, conEncargo }
  })
  if (!resultado) return false

  const { merchantId, drivers, reason, conEncargo } = resultado
  const io = getIo()
  io.to(`merchant:${merchantId}`).emit('merchant:order:state', {
    orderId, merchantId, status: 'CANCELLED', timestamp: new Date().toISOString(),
  })
  io.to(`order:${orderId}`).emit('order:cancelled', { orderId, reason })
  io.to(`order:${orderId}`).to(`user:${clientId}`).emit('order:status', {
    orderId, status: 'CANCELLED', timestamp: new Date().toISOString(),
  })
  for (const { driver_id } of drivers) {
    io.to(`user:${driver_id}`).emit('order:cancelled', { orderId, reason })
    io.to(`user:${driver_id}`).emit('order:deleted', { orderId })
    void notifyUser(driver_id, 'El cliente canceló el pedido', conEncargo
      ? 'No continúes con la entrega. Puedes quedarte con el pedido o desecharlo.'
      : 'El pedido que tenías asignado fue cancelado. Ya puedes recibir otro.',
    { type: 'order_cancelled', orderId, orderKind: 'MERCHANT' }).catch(() => {})
  }
  io.to(DRIVERS_ROOM).emit('order:deleted', { orderId })
  // El comercio recibe el dinero: debe saber que no tiene que seguir preparando.
  const responsables = await query<{ user_id: string }>(
    `SELECT user_id FROM merchant_users WHERE merchant_id = $1
     UNION SELECT gu.user_id FROM group_users gu JOIN merchants m ON m.group_id = gu.group_id WHERE m.id = $1`,
    [merchantId],
  ).catch(() => [] as { user_id: string }[])
  void notifyUsers(responsables.map(r => r.user_id), 'El cliente canceló el pedido',
    'No continúes con la preparación. El cliente confirmó la cancelación sin reembolso.',
    { type: 'order_cancelled', orderId, orderKind: 'MERCHANT' }).catch(() => {})
  return true
}
