import { queryOne, withTransaction } from '../db'
import { getIo } from '../ws/io'
import { notifyMerchant, notifyUser } from './notifications'

// ============================================================
// Cerrar una entrega (2026-11-12)
// ============================================================
// Antes eran dos pasos: el repartidor deslizaba "Terminar mandado" (DELIVERED)
// y después el cliente tocaba "Confirmar" (COMPLETED_CONFIRMED). Pero el código
// de entrega ya es la confirmación del cliente: lo dicta en persona, con el
// encargo delante. El segundo botón no agregaba nada, y si el cliente no lo
// tocaba el mandado quedaba DELIVERED para siempre y el repartidor, ocupado.
//
// Ahora, con el código validado, cerrar la entrega la da por recibida de una
// vez. La cierra el repartidor al deslizar, o el barrido si no desliza en
// `DELIVERY_AUTO_CLOSE_MINUTES`.

export type OrigenCierre = 'DRIVER' | 'AUTO'

export interface CierreEntrega {
  orderId: string
  clientId: string
  driverId: string
  orderKind: string
  recipientType: string | null
  recipientName: string | null
}

/**
 * Da la entrega por hecha y recibida. Exige el código validado y la entrega
 * viva de ese repartidor (si se pasa). Devuelve `null` si el pedido ya no
 * estaba para cerrarse: otro proceso lo cerró, se canceló o se soltó.
 */
export async function completarEntrega(
  orderId: string,
  origen: OrigenCierre,
  driverId?: string,
): Promise<CierreEntrega | null> {
  const cierre = await withTransaction(async (client) => {
    const { rows } = await client.query<{
      client_id: string
      driver_id: string
      order_kind: string | null
      recipient_type: string | null
      recipient_name: string | null
    }>(
      `UPDATE orders o
          SET status = 'COMPLETED_CONFIRMED',
              delivery_code_hash = NULL, delivery_code_expires_at = NULL
         FROM deliveries d
        WHERE o.id = $1 AND d.order_id = o.id AND d.released_at IS NULL
          AND o.status = 'IN_TRANSIT'
          AND o.delivery_code_verified_at IS NOT NULL
          AND ($2::uuid IS NULL OR d.driver_id = $2)
        RETURNING o.client_id, d.driver_id, o.order_kind, o.recipient_type, o.recipient_name`,
      [orderId, driverId ?? null],
    )
    const fila = rows[0]
    if (!fila) return null

    await client.query(
      `UPDATE deliveries SET status = 'DELIVERED', delivered_at = now()
        WHERE order_id = $1 AND driver_id = $2 AND released_at IS NULL`,
      [orderId, fila.driver_id],
    )
    // Un mandado se cobra en mano: esto no captura nada, lo da por cobrado
    // (lo mismo que hacía la confirmación del cliente).
    await client.query(
      `UPDATE payments SET status = 'PAID', captured_at = now() WHERE order_id = $1`,
      [orderId],
    )
    const snap = await client.query('SELECT * FROM orders WHERE id = $1', [orderId])
    await client.query(
      `INSERT INTO order_audit (order_id, client_id, driver_id, action, snapshot)
       VALUES ($1, $2, $3, 'ORDER_COMPLETED', $4::jsonb)`,
      [orderId, fila.client_id, fila.driver_id, snap.rows[0]],
    )

    return {
      orderId,
      clientId: fila.client_id,
      driverId: fila.driver_id,
      orderKind: fila.order_kind ?? 'ERRAND',
      recipientType: fila.recipient_type,
      recipientName: fila.recipient_name,
    }
  })
  if (cierre) avisarCierre(cierre, origen)
  return cierre
}

function avisarCierre(c: CierreEntrega, origen: OrigenCierre): void {
  const timestamp = new Date().toISOString()
  const evento = { orderId: c.orderId, status: 'COMPLETED_CONFIRMED', timestamp }
  getIo().to(`order:${c.orderId}`).emit('order:status', evento)
  // El repartidor, por su room: con el cierre automático puede no estar
  // mirando la entrega, y tiene que saber que ya está libre.
  getIo().to(`user:${c.driverId}`).emit('order:status', evento)

  const esComida = c.orderKind === 'MERCHANT'
  const cosa = esComida ? 'tu pedido' : 'tu encargo'
  notifyUser(
    c.clientId,
    esComida ? 'Pedido entregado' : 'Mandado entregado',
    c.recipientType === 'OTHER' && c.recipientName
      ? `Tu encargo fue entregado a ${c.recipientName}. ¡Gracias por usar Mandaditos!`
      : `Entregamos ${cosa}. ¡Gracias por usar Mandaditos!`,
    { type: 'status_change', orderId: c.orderId, orderKind: c.orderKind },
  ).catch(() => {})

  // 2026-11-15: el local se entera de que su pedido llegó (cierra el ciclo).
  if (esComida) {
    queryOne<{ merchant_id: string }>('SELECT merchant_id FROM orders WHERE id = $1', [c.orderId])
      .then((o) =>
        o?.merchant_id
          ? notifyMerchant(
              o.merchant_id,
              `Pedido #${c.orderId.slice(0, 4).toUpperCase()} entregado`,
              'El cliente ya lo recibió.',
              { type: 'merchant_order_delivered', orderId: c.orderId },
            )
          : undefined,
      )
      .catch(() => {})
  }

  if (origen === 'AUTO') {
    notifyUser(
      c.driverId,
      'Cerramos tu entrega',
      'El cliente ya había validado el código, así que la dimos por terminada. Ya puedes tomar otro mandado.',
      { type: 'delivery_closed', orderId: c.orderId },
    ).catch(() => {})
  }
}

/** Para el barrido: entregas con el código validado hace rato y sin cerrar. */
export async function entregasPorCerrar(minutos: number): Promise<string[]> {
  const filas = await queryOne<{ ids: string[] | null }>(
    `SELECT array_agg(id) AS ids FROM orders
      WHERE status = 'IN_TRANSIT'
        AND delivery_code_verified_at IS NOT NULL
        AND delivery_code_verified_at < now() - ($1 || ' minutes')::interval`,
    [String(minutos)],
  )
  return filas?.ids ?? []
}
