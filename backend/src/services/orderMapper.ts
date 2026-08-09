import type { DbOrder } from '../types/db'

// ============================================================
// MANDADITOS SAC - Cómo se ve un mandado desde afuera
// ============================================================
// Vivía dentro de `routes/orders.ts`. Salió acá en el ciclo 38, cuando el
// barrido pasó a emitir `order:new` —hasta entonces el único que publicaba
// mandados era la propia ruta de creación— y necesitó la misma función. Un
// servicio importando de `routes/` habría sido al revés de como deben ir las
// dependencias.
//
// Es el único sitio donde se decide qué campos salen del servidor, y por eso
// es también donde vive la regla de PII.

export type OrderRow = DbOrder & {
  delivery_status?: string
  driver_id?: string
  driver_first_name?: string
  driver_last_name?: string
  client_first_name?: string
  client_last_name?: string
  delivery_code_hash?: string | null
  delivery_code_expires_at?: Date | string | null
  delivery_code_verified_at?: Date | string | null
}

export function mapOrder(row: OrderRow, viewer?: { userId: string; role: string }) {
  const isAssignedDriver = viewer?.role === 'DRIVER' && viewer.userId === row.driver_id
  // Los teléfonos los ve el repartidor asignado y el cliente que los escribió.
  // Nadie más: sin `viewer` esto alimenta `GET /orders/available` y el
  // `order:new` de la room `drivers`, o sea a repartidores que todavía no
  // aceptaron nada.
  const canSeeContacts = isAssignedDriver || viewer?.userId === row.client_id
  return {
    id: row.id,
    clientId: row.client_id,
    status: row.status,
    itemDescription: row.item_description,
    pickupAddress: row.pickup_address,
    pickupLat: row.pickup_lat != null ? Number(row.pickup_lat) : null,
    pickupLng: row.pickup_lng != null ? Number(row.pickup_lng) : null,
    deliveryAddress: row.delivery_address,
    deliveryLat: row.delivery_lat != null ? Number(row.delivery_lat) : null,
    deliveryLng: row.delivery_lng != null ? Number(row.delivery_lng) : null,
    // Ciclo 19: ambas quedan NULL en pedidos nuevos. `Number(null)` da 0, no
    // `undefined` — sin el guard el cliente vería "Presupuesto S/ 0.00".
    estimatedBudget: row.estimated_budget != null ? Number(row.estimated_budget) : null,
    actualProductCost: row.actual_product_cost != null ? Number(row.actual_product_cost) : null,
    deliveryFee: Number(row.delivery_fee),
    paymentStatus: row.payment_status,
    paymentMethod: row.payment_method,
    // Ciclo 28: la ruta autenticada, no el nombre del archivo — y solo para
    // quien puede verla. Antes salía el valor crudo de la columna para
    // cualquiera que viera el pedido, incluido un repartidor que solo lo tenía
    // en su lista de disponibles.
    receiptImageUrl:
      canSeeContacts && row.receipt_image_url ? `/orders/${row.id}/receipt` : null,
    createdAt: row.created_at,
    driverId: row.driver_id,
    driverName: row.driver_first_name ? `${row.driver_first_name} ${row.driver_last_name}` : undefined,
    // PII: solo el repartidor asignado ve el nombre del cliente.
    clientName:
      isAssignedDriver && row.client_first_name
        ? `${row.client_first_name} ${row.client_last_name}`
        : undefined,
    // ── Detalles de la solicitud (ciclo 23) ──
    // Modalidad, categoría y nota van también en la lista de disponibles: son
    // justo lo que el repartidor necesita para decidir si acepta el mandado.
    deliveryMode: row.delivery_mode,
    itemCategory: row.item_category ?? null,
    driverNotes: row.driver_notes ?? null,
    // Saber que el encargo es para un tercero también ayuda a decidir: no es lo
    // mismo entregárselo a quien lo pidió que a alguien que quizá no espera nada.
    recipientType: row.recipient_type,
    // El nombre y los teléfonos, en cambio, no ayudan a decidir nada, y son de
    // alguien que ni siquiera usa la app.
    recipientName: canSeeContacts ? row.recipient_name ?? null : undefined,
    senderPhone: canSeeContacts ? row.sender_phone ?? null : undefined,
    recipientPhone: canSeeContacts ? row.recipient_phone ?? null : undefined,
    // Ciclo 35: el repartidor tiene que pedir el código al cliente antes de
    // entregar. Es un booleano, nunca el código — ese solo lo ve el cliente
    // que lo generó, y solo en la respuesta de `delivery-code`.
    deliveryCodeRequired:
      row.delivery_code_hash != null &&
      row.delivery_code_expires_at != null &&
      row.delivery_code_verified_at == null &&
      new Date(row.delivery_code_expires_at).getTime() > Date.now(),
  }
}
