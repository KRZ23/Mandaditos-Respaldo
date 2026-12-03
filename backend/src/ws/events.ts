// ─── Socket.IO Event Types ───
// Shared between backend (socket.io) and mobile (socket.io-client)
// R4: editar los DOS archivos (backend/src/ws/events.ts y mobile/src/ws/types.ts)
// en el mismo commit o el contrato se desincroniza en silencio.

// ── Server → Client Events ──
export interface ServerToClientEvents {
  /** 2026-11-15: chat cliente ↔ local (plan 100). Al cliente por `user:<id>`; al local por `merchant:<id>`. */
  'merchant-chat:message': (data: MerchantChatMessageEvent) => void
  'driver:location': (data: DriverLocationEvent) => void
  'order:status': (data: OrderStatusEvent) => void
  'order:fee': (data: OrderFeeEvent) => void
  'order:deleted': (data: OrderDeletedEvent) => void
  'order:released': (data: OrderReleasedEvent) => void
  /** 2026-11-09: el repartidor no avanza y en `releaseAt` se le quita el mandado. Al cliente. */
  'order:stale-warning': (data: StaleWarningEvent) => void
  /** El mismo aviso, al repartidor por su room de usuario. */
  'delivery:stale-warning': (data: StaleWarningEvent) => void
  /** 2026-11-12: volvió a acercarse al recojo; el aviso anterior ya no corre. Room del pedido. */
  'order:stale-cleared': (data: { orderId: string }) => void
  /** 2026-11-12: el repartidor validó el código de entrega. El mandado ya está recibido. */
  'order:delivery-code-verified': (data: { orderId: string }) => void
  /** El mismo, al repartidor por su room de usuario. */
  'delivery:stale-cleared': (data: { orderId: string }) => void
  /**
   * Al repartidor: el barrido le quitó el mandado. No es `order:taken`, que
   * también le llega al que acaba de ganarlo y le borraría el suyo.
   */
  'delivery:released': (data: { orderId: string; reason: string }) => void
  /** Plan 92: la promo con cupo venció sin pagar; `amount` es lo que ahora cuesta la comida. */
  'order:promo-expired': (data: { orderId: string; amount: number }) => void
  'order:cancelled': (data: OrderCancelledEvent) => void
  'order:handoff-moved': (data: HandoffMovedEvent) => void
  'order:new': (data: AvailableOrderEvent) => void
  'order:taken': (data: OrderTakenEvent) => void
  'bid:new': (data: BidNewEvent) => void
  'bid:gone': (data: BidGoneEvent) => void
  'bid:accepted': (data: BidAcceptedEvent) => void
  /** Plan 93: le asignaron un mandado sin oferta (el admin, o aceptó una sugerencia). */
  'delivery:assigned': (data: DeliveryAssignedEvent) => void
  /** Plan 93: el sistema le ofrece un traspaso cercano, solo a él y por una ventana corta. */
  'order:suggested': (data: OrderSuggestedEvent) => void
  /** Plan 93: la sugerencia ya no vale (venció, la tomó otro o se canceló). */
  'order:suggestion-gone': (data: { orderId: string; reason: 'expired' | 'taken' }) => void
  'bid:rejected': (data: BidRejectedEvent) => void
  'driver:offline': (data: DriverOfflineEvent) => void
  'merchant:order:new': (data: MerchantOrderNewEvent) => void
  'merchant:order:state': (data: MerchantOrderStateEvent) => void
  'merchant:order:driver': (data: MerchantOrderDriverEvent) => void
  'merchant:menu:updated': (data: MerchantMenuUpdatedEvent) => void
  /** Ciclo 82: la integración con Comandas pausó el local (las comandas no salen) o levantó la pausa. */
  'merchant:comandas': (data: MerchantComandasEvent) => void
  /** Ciclo 81, QR manual: un cliente subió la captura de su pago. */
  'merchant:payment:pending': (data: MerchantPaymentPendingEvent) => void
  /** Ciclo 81, QR manual: el pago se confirmó, se rechazó o venció. */
  'merchant:payment:resolved': (data: MerchantPaymentResolvedEvent) => void
  'chat:message': (data: ChatMessage) => void
  'chat:receipt': (data: ChatReceiptEvent) => void
  'chat:error': (data: ChatErrorEvent) => void
  'error': (data: { message: string }) => void
}

// ── Client → Server Events ──
export interface ClientToServerEvents {
  'driver:gps': (data: DriverGpsPayload) => void
  'client:subscribe': (data: SubscribePayload, ack?: (res: { ok: boolean; error?: string }) => void) => void
  'driver:status': (data: DriverStatusPayload) => void
  'merchant:join': (data: MerchantJoinPayload, ack?: (res: { ok: boolean; error?: string }) => void) => void
  'chat:send': (data: ChatSendPayload, ack?: (res: ChatSendAck) => void) => void
  'chat:read': (data: { orderId: string }) => void
  'chat:presence': (data: { orderId: string | null }) => void
}

// ── Payloads ──
export interface DriverLocationEvent {
  driverId: string
  latitude: number
  longitude: number
  orderId: string | null
  timestamp: string
}

export interface OrderStatusEvent {
  courierReady?: boolean
  orderId: string
  status: string
  timestamp: string
}

export interface OrderFeeEvent {
  orderId: string
  deliveryFee: number
  timestamp: string
}

// ── Ciclo de vida interrumpido (ciclo 38) ──

/**
 * El mandado volvió a la bolsa: el repartidor que lo tenía se cayó de él.
 *
 * Va a la room del pedido, donde está el cliente. Su pantalla de seguimiento no
 * tiene ya nada que seguir y debe volver a la espera — el mandado sigue vivo,
 * solo que otra vez sin dueño.
 *
 * `isHandoff` cambia el mensaje por completo: sin encargo recogido es "seguimos
 * buscando"; con encargo recogido hay un paquete en la calle, en manos del
 * repartidor anterior, esperando a que otro lo recoja.
 */
/**
 * 2026-11-09. Aviso previo a quitarle el mandado al repartidor.
 * `sin_avanzar`: no llegó al recojo; `offline`: dejó de reportar posición.
 */
export interface StaleWarningEvent {
  orderId: string
  releaseAt: string
  reason: 'sin_avanzar' | 'offline'
}

export interface OrderReleasedEvent {
  orderId: string
  reason: string
  isHandoff: boolean
  releasedCount: number
}

/**
 * El mandado se acabó, con el motivo.
 *
 * Se emite ANTES de `order:deleted` a la room del pedido: primero se dice por
 * qué, después se saca de las pantallas. `order:deleted` sigue yendo también a
 * la room de repartidores, que no tiene por qué recibir el motivo.
 */
export interface OrderCancelledEvent {
  orderId: string
  reason: string
  /** 2026-12-01: el motivo que eligió el cliente, si se le puede contar al repartidor. */
  motivo?: string
}

/**
 * El repartidor que tiene el encargo corrigió dónde está.
 *
 * Solo a quien ya aceptó el relevo: una avería termina en un taller, no en la
 * esquina donde ocurrió, y quien va en camino necesita saberlo.
 */
export interface HandoffMovedEvent {
  orderId: string
  latitude: number
  longitude: number
  address: string | null
}

/** Orden cancelada y borrada de la BD — la UI debe sacarla del store. */
export interface OrderDeletedEvent {
  orderId: string
}

/**
 * Mandado nuevo esperando repartidor. Va a la room `drivers`.
 *
 * Lleva el pedido entero y no solo el id porque es exactamente lo que devuelve
 * `GET /orders/available` —de hecho lo produce el mismo `mapOrder`, sin
 * `viewer`, así que tampoco expone el nombre del cliente— y ahorra un fetch por
 * cada mandado que aparece.
 */
export interface AvailableOrderEvent {
  id: string
  clientId: string
  status: string
  // Opcionales porque las columnas son nullable (hay pedidos viejos sin
  // dirección). El cliente les pone un valor por defecto al mostrarlos.
  itemDescription?: string
  pickupAddress?: string
  pickupLat: number | null
  pickupLng: number | null
  deliveryAddress?: string
  deliveryLat: number | null
  deliveryLng: number | null
  deliveryFee: number
  createdAt: string | Date
  // ── Detalles de la solicitud (ciclo 23) ──
  // Sin teléfonos: quien recibe esto todavía no aceptó el mandado. Lo que sí
  // va es lo que le sirve para decidir si lo acepta.
  deliveryMode?: string
  itemCategory?: string | null
  driverNotes?: string | null
  /** SELF | OTHER. Sin el nombre de quien recibe: eso es PII de un tercero. */
  recipientType?: string
}

/** Alguien lo aceptó: sale de la lista de disponibles de los demás. */
export interface OrderTakenEvent {
  orderId: string
}

// ── Ofertas (ciclo 27) ──
//
// `bid:new` y `bid:gone` van a la room `order:${id}`, donde mientras el pedido
// no tiene dueño solo está el cliente. `bid:accepted` y `bid:rejected` van a
// `user:${driverId}`: el repartidor que ofertó no está en la room del pedido
// —`authorizeOrder` no lo deja entrar hasta que se lo asignan— y de hecho ese
// es justo el punto: se entera de que ganó, no de lo que ofertan los demás.

/**
 * Oferta tal como la ve el cliente. Sin teléfono ni apellido completo: quien
 * ofertó todavía no tiene nada que ver con este pedido.
 */
export interface BidPayload {
  id: string
  orderId: string
  driverId: string
  amount: number
  publishedFee: number
  createdAt: string
  expiresAt: string
  /** "Carlos L." */
  driverName: string
  completedErrands: number
  distanceKm: number | null
  etaMinutes: number | null
  /** 2026-11-09: archivo de la foto de perfil; `null` = iniciales. */
  driverPhotoFileName?: string | null
  /** Promedio de estrellas; `null` sin calificaciones. */
  driverRating?: number | null
  driverRatingCount?: number
}

export interface BidNewEvent {
  bid: BidPayload
}

/** Sale de la lista del cliente. El motivo cambia lo que se le dice al que ofertó. */
export interface BidGoneEvent {
  orderId: string
  bidId: string
  reason: 'withdrawn' | 'expired' | 'rejected'
}

/** Te eligieron. La app del repartidor navega a la entrega. */
/**
 * Plan 93: asignación que no salió de una oferta elegida por el cliente. La app
 * la trata igual que `bid:accepted`: adopta el pedido y abre la entrega.
 */
/**
 * Plan 93: traspaso ofrecido por el sistema. `order` va como en la bolsa (sin
 * datos personales); `expiresAt` es hasta cuándo puede aceptarlo.
 */
export interface OrderSuggestedEvent {
  order: AvailableOrderEvent
  suggestionId: string
  expiresAt: string
  distanceMeters: number | null
}

export interface DeliveryAssignedEvent {
  orderId: string
  deliveryId: string
  amount: number
  origin: 'ADMIN' | 'SUGGESTION'
}

export interface BidAcceptedEvent {
  orderId: string
  bidId: string
  amount: number
  deliveryId: string
  /** Pedido de comercio: dónde se recoge. Un nombre conocido ahorra mirar el mapa. */
  merchantName?: string | null
}

/** Eligieron a otro, o el mandado ya no está. */
export interface BidRejectedEvent {
  orderId: string
  bidId: string
  /** `client_rejected` (2026-11-09): el cliente la rechazó. */
  reason: 'other_driver' | 'expired' | 'busy' | 'client_rejected'
}

/**
 * El servidor dio de baja la disponibilidad del repartidor.
 *
 * `shift_ended` (2026-12-01): el barrido de presencia, al terminar su turno.
 * `stale`: el barrido de documentos, cuando se le venció un papel. La app tiene
 * que reflejarlo en el interruptor: si no, sigue mostrando "En línea" mientras
 * el servidor ya no lo cuenta para nada.
 */
export interface DriverOfflineEvent {
  reason: 'stale' | 'shift_ended'
  timestamp: string
}

// ── CouRIER (ciclo 44) ──
//
// Contrato MÍNIMO: la web del panel todavía no se conecta (fase 3), pero el
// backend emite desde ya — así el día que la web haga el join, los eventos ya
// están trazados y la fase 3 solo agrega el cliente.

/**
 * Pedido nuevo entró a la cocina de un comercio. Va a quien escuche el room
 * del comercio (o de sus miembros): lleva lo mínimo para refrescar el tablero.
 */
export interface MerchantPaymentPendingEvent {
  orderId: string
  merchantId: string
  amount: number
  /** Hasta cuándo puede confirmarlo el comercio (ISO). */
  deadline: string
}

export interface MerchantPaymentResolvedEvent {
  orderId: string
  merchantId: string
  paid: boolean
}

export interface MerchantOrderNewEvent {
  orderId: string
  merchantId: string
  createdAt: string
}

/**
 * El estado de cocina de un pedido cambió.
 *
 * `status` es el fino de `merchant_orders`: PREPARING | READY | PICKED_UP |
 * FAILED | CANCELLED — no el de `orders`, que es el que ve el repartidor.
 */
export interface MerchantOrderStateEvent {
  orderId: string
  merchantId: string
  status: string
  timestamp: string
}

/**
 * Un repartidor aceptó un pedido de comercio. Va al room del comercio para que
 * el tablero de cocina sepa quién va a recoger.
 */
export interface MerchantOrderDriverEvent {
  orderId: string
  merchantId: string
  driverName: string
  driverPlate: string | null
  etaMinutes: number | null
}

/**
 * La carta de un comercio cambió. El panel web se refresca cuando recibe esto.
 */
export interface MerchantComandasEvent {
  merchantId: string
  paused: boolean
}

export interface MerchantMenuUpdatedEvent {
  merchantId: string
  menuVersion: number
  timestamp: string
}

export interface DriverGpsPayload {
  latitude: number
  longitude: number
  orderId?: string
}

export interface SubscribePayload {
  orderId: string
}

export interface DriverStatusPayload {
  orderId: string
  status: string
}

export interface MerchantJoinPayload {
  merchantId: string
}

export interface ChatMessage {
  id: string
  orderId: string
  senderId: string
  recipientId: string
  ciphertext: string
  nonce: string
  senderPublicKey: string
  clientMsgId: string
  createdAt: string
  readAt: string | null
}

export interface ChatSendPayload {
  orderId: string
  clientMsgId: string
  ciphertext: string
  nonce: string
  senderPublicKey: string
}

export type ChatSendAck =
  | { ok: true; message: ChatMessage }
  | { ok: false; code: 'NOT_PARTICIPANT' | 'ORDER_CLOSED' | 'NO_PUBLIC_KEY' | 'INVALID' | 'RATE_LIMITED' | 'BLOCKED'; message: string }

export interface ChatReceiptEvent {
  orderId: string
  readerId: string
  readAt: string
  messageIds: string[]
}

export interface ChatErrorEvent {
  orderId?: string
  clientMsgId?: string
  code: string
  message: string
}

/** Plan 100: un mensaje del chat con el local. No es E2EE: el texto viaja tal cual. */
export interface MerchantChatMessageEvent {
  id: string
  orderId: string
  merchantId: string
  senderSide: 'CLIENT' | 'MERCHANT'
  senderName: string
  body: string
  clientMsgId: string
  createdAt: string
  /** La captura de una devolución (se baja con sesión). */
  refundId?: string | null
}
