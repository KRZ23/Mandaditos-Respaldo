import { query, queryOne } from '../db'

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

// Placeholder: will be implemented when gateway is connected
export async function registrarEventoWebhook(
  provider: string,
  eventId: string,
  payload: unknown,
): Promise<boolean> {
  // Returns true if new, false if already processed (idempotent)
  const existing = await queryOne<{ id: string }>(
    `SELECT id FROM payment_events WHERE provider = $1 AND event_id = $2`,
    [provider, eventId],
  )
  if (existing) return false

  await query(
    `INSERT INTO payment_events (provider, event_id, payload) VALUES ($1, $2, $3)`,
    [provider, eventId, JSON.stringify(payload)],
  )
  return true
}
