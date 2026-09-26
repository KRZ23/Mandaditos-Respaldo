import { queryOne } from '../db'

// Types
export interface MerchantCharge {
  order_id: string
  items_subtotal: number
  discount_amount: number
  charged_amount: number
  commission: number
  paid_to_merchant: number
  method: string
  provider: string
  provider_ref: string
  split_ref: string | null
  status: string
  paid_at: Date | null
}

// Placeholder: will be implemented when gateway is connected
export async function registrarCargo(data: {
  orderId: string
  itemsSubtotal: number
  discountAmount: number
  chargedAmount: number
  commission: number
  paidToMerchant: number
  method: string
  provider: string
  providerRef: string
}): Promise<MerchantCharge> {
  // TODO: implement when gateway is available
  throw new Error('Gateway not configured')
}

/**
 * Guarda el evento crudo de la pasarela y dice si es la primera vez que llega.
 *
 * `true` = evento nuevo, hay que procesarlo. `false` = repetido, ignorar.
 *
 * Una sola sentencia con `ON CONFLICT DO NOTHING ... RETURNING`, y no un SELECT
 * seguido de un INSERT: dos reintentos simultáneos de la pasarela pasarían los
 * dos por el SELECT antes de que ninguno insertara, y el evento se procesaría
 * por duplicado — justo lo que esta función existe para impedir. Con el
 * `RETURNING`, quien inserta recibe la fila y el otro no recibe nada.
 */
export async function registrarEventoWebhook(
  provider: string,
  eventId: string,
  payload: unknown,
): Promise<boolean> {
  const insertado = await queryOne<{ id: string }>(
    `INSERT INTO payment_events (provider, event_id, payload)
     VALUES ($1, $2, $3)
     ON CONFLICT (provider, event_id) DO NOTHING
     RETURNING id`,
    [provider, eventId, JSON.stringify(payload)],
  )
  return insertado !== null
}
