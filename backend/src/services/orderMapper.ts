import type { DbOrder } from '../types/db'
import { blurCoordinate } from '../config/nearby'
import { ASSIGNED_STALE_MINUTES } from '../config/orderLifetime'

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
  driver_photo_file_name?: string | null
  /** `deliveries.assigned_at` ya convertido a timestamptz (la columna es sin zona). */
  delivery_assigned_at?: Date | string | null
  /** 2026-11-12: se le avisó que se le quitará por no avanzar, y cuándo. */
  delivery_stale_warned_at?: Date | string | null
  delivery_stale_release_at?: Date | string | null
  /** 2026-11-12: plazo de llegada según la distancia al recojo al asignarse. */
  delivery_arrive_by?: Date | string | null
  driver_id?: string
  driver_first_name?: string
  driver_last_name?: string
  client_first_name?: string
  client_last_name?: string
  delivery_code_hash?: string | null
  delivery_code_expires_at?: Date | string | null
  delivery_code_verified_at?: Date | string | null
  merchant_name?: string
  /** Plan 93: el comercio no tiene cocina (`merchants.immediate_dispatch`). */
  merchant_immediate_dispatch?: boolean | null
  /** Lista del cliente: logo del comercio y lo que pagó por la comida. */
  merchant_logo?: string | null
  food_amount?: string | number | null
  /** Tramo del comercio: PREPARING mientras embolsa. Solo en pedidos MERCHANT. */
  merchant_status?: string | null
  refund_status?: 'PENDING' | 'DONE' | 'FAILED' | null
  merchant_chat_unread?: number | null
}

/**
 * El plazo para llegar al recojo y, aparte, si de verdad está por perderlo.
 *
 * 2026-11-12: antes `releaseAt` era el plazo mismo, y la app pintaba "se acaba
 * el tiempo, cuenta como abandono" a quien iba en camino. Ahora:
 * - `arriveBy`: el plazo. Pasarlo solo es ir con demora.
 * - `releaseAt` / `releaseWarnAt`: solo cuando el barrido avisó que no avanza
 *   (o no hay GPS), con la hora en que se le quitará. `null` mientras avance.
 */
function plazoDeLlegada(row: OrderRow): { arriveBy: string | null; releaseAt: string | null; releaseWarnAt: string | null } {
  if (row.status !== 'ASSIGNED' || !row.delivery_assigned_at) return { arriveBy: null, releaseAt: null, releaseWarnAt: null }
  const asignado = new Date(row.delivery_assigned_at).getTime()
  const iso = (v: Date | string | null | undefined) => (v ? new Date(v).toISOString() : null)
  return {
    arriveBy: iso(row.delivery_arrive_by) ?? new Date(asignado + ASSIGNED_STALE_MINUTES * 60_000).toISOString(),
    releaseAt: row.delivery_stale_warned_at ? iso(row.delivery_stale_release_at) : null,
    releaseWarnAt: iso(row.delivery_stale_warned_at),
  }
}

export function mapOrder(row: OrderRow, viewer?: { userId: string; role: string }) {
  const isAssignedDriver = viewer?.role === 'DRIVER' && viewer.userId === row.driver_id
  // Los teléfonos los ve el repartidor asignado y el cliente que los escribió.
  // Nadie más: sin `viewer` esto alimenta `GET /orders/available` y el
  // `order:new` de la room `drivers`, o sea a repartidores que todavía no
  // aceptaron nada.
  const canSeeContacts = isAssignedDriver || viewer?.userId === row.client_id

  // ── Relevo (ciclo 38) ──
  //
  // Cuando el repartidor soltó el mandado con el encargo ya recogido, el punto
  // de recojo real deja de ser el origen: el paquete está donde él se quedó.
  //
  // La coordenada exacta es la posición de una persona parada en la calle, así
  // que antes de aceptar se manda DIFUMINADA con el mismo desplazamiento de
  // ~275 m que protege a los repartidores durante la espera (ciclo 20). Alcanza
  // para decidir si compensa el viaje; no señala a nadie. Al aceptar, la real.
  const esRelevo = row.handoff_from_driver_id != null
  const handoffLat = row.handoff_lat != null ? Number(row.handoff_lat) : null
  const handoffLng = row.handoff_lng != null ? Number(row.handoff_lng) : null
  const puedeVerElPunto = canSeeContacts
  const handoffPoint: { lat: number; lng: number } | null =
    esRelevo && handoffLat != null && handoffLng != null
      ? puedeVerElPunto
        ? { lat: handoffLat, lng: handoffLng }
        : blurCoordinate(handoffLat, handoffLng, row.handoff_from_driver_id!, row.id)
      : null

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
    cancelReasonCode: row.cancel_reason_code ?? null,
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
    // que lo generó, y solo en la respuesta de `delivery-code`. Ciclo 81: se
    // exige hasta verificarse, aunque venza. Obligatorio en toda entrega.
    deliveryCodeRequired: row.delivery_code_verified_at == null,
    // 2026-11-09: el repartidor dijo "llegué" en la puerta de la entrega. Con
    // esto la app del cliente le deja generar el código.
    driverAtDropoff: row.delivery_status === 'ARRIVED_TO_DROPOFF',
    // 2026-11-09: la cara del repartidor asignado, para el seguimiento del cliente.
    driverPhotoFileName: row.driver_id ? (row.driver_photo_file_name ?? null) : null,
    // 2026-11-09: hasta cuándo tiene el repartidor para llegar al recojo antes
    // de que el barrido se lo quite, y desde cuándo se avisa. Solo mientras no
    // llegó: después ya no corre ningún reloj.
    ...plazoDeLlegada(row),
    // ── Relevo (ciclo 38) ──
    // `isHandoff` es lo que dispara la leyenda en la lista: este mandado no
    // empieza en la dirección de recojo, el encargo ya está en la calle.
    isHandoff: esRelevo,
    handoffLat: handoffPoint?.lat ?? null,
    handoffLng: handoffPoint?.lng ?? null,
    /** Difuminado o exacto, para poder decirlo en la interfaz sin adivinar. */
    handoffIsApproximate: esRelevo ? !puedeVerElPunto : false,
    // La dirección escrita solo para quien lo aceptó: es la puerta concreta
    // donde está una persona, y eso no va en una lista pública.
    handoffAddress: esRelevo && puedeVerElPunto ? row.handoff_address ?? null : undefined,
    /** Veces que este mandado cambió de manos. La app avisa si son varias. */
    releasedCount: row.released_count ?? 0,
    // Plan 93: traspaso que espera repartidor con urgencia. La lista lo pone
    // primero y con la etiqueta URGENTE.
    urgent: !!row.urgent_at,
    urgentSince: row.urgent_at ? new Date(row.urgent_at).toISOString() : null,
    // ── Courier (ciclo 44) ──
    // El comercio no es PII: es un negocio con dirección pública. El repartidor
    // que decide si acepta un pedido de catálogo necesita saber a qué local va.
    orderKind: row.order_kind ?? 'ERRAND',
    merchantId: row.merchant_id ?? null,
    merchantName: row.merchant_name ?? null,
    // Plan 93: pedido rápido. La app no muestra "preparando" para un comercio sin cocina.
    quickOrder: row.merchant_immediate_dispatch ?? false,
    ...(row.merchant_logo !== undefined ? { merchantLogo: row.merchant_logo } : {}),
    ...(row.food_amount != null ? { foodAmount: Number(row.food_amount) } : {}),
    merchantStatus: row.merchant_status ?? null,
    // Plan 100: solo en GET /orders (el cliente dueño).
    refundStatus: row.refund_status ?? null,
    merchantChatUnread: row.merchant_chat_unread ?? 0,
    courierDeliveryPending: row.courier_delivery_pending ?? false,
  }
}
