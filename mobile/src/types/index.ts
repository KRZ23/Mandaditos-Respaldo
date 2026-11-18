export type UserRole = 'CLIENT' | 'DRIVER' | 'PLATFORM_ADMIN' | 'MERCHANT'

export interface UserBadge {
  code: string
  title: string
  description: string
}

export interface User {
  id: string
  email: string
  firstName: string
  lastName: string
  phone: string
  role: UserRole
  /** Ciclo 34: matrícula del vehículo. Solo repartidores; la edita el repartidor. */
  vehiclePlate?: string | null
  /**
   * Ciclo 39. `PENDING_REVIEW` entra a la app pero no puede ponerse en línea:
   * le falta un documento o se le venció alguno. `SUSPENDED` no llega hasta
   * acá — el login lo rechaza antes.
   */
  accountStatus?: 'ACTIVE' | 'PENDING_REVIEW' | 'SUSPENDED'
  /**
   * Ciclo 64: archivo de la foto de perfil. `null` o ausente = sin foto, y se
   * pintan las iniciales. El nombre cambia en cada subida, así que sirve de
   * clave de caché para la imagen.
   */
  photoFileName?: string | null
  /**
   * Ciclo 71-72: versión de los términos que aceptó. `null` en las cuentas que
   * crea el panel —repartidores y comercios— hasta que entran por primera vez.
   */
  termsVersion?: string | null
  /**
   * Ciclo 89: el admin lo habilitó como repartidor. `role` es el modo en que
   * usa la app ahora (CLIENT o DRIVER), y con esto puede cambiarlo.
   */
  isDriver?: boolean
  /** Ciclo 89: versión aceptada desde el modo repartidor, con la adenda. */
  driverTermsVersion?: string | null
  /**
   * Maneja algún comercio (`merchant_users` o `group_users`). Como `isDriver`:
   * dice qué puede ser, no en qué modo está. Con esto puede pasar a modo comercio.
   */
  isMerchant?: boolean
  /** Insignias activas otorgadas por administración. */
  badges?: UserBadge[]
  /**
   * 2026-11-14: nombre o celular que no pasan las reglas de hoy (cuentas
   * creadas antes de ellas). `CompuertaDatos` los pide antes de seguir.
   */
  datosPorCorregir?: DatoPorCorregir[]
}

export type DatoPorCorregir = 'firstName' | 'lastName' | 'phone'

export type OrderStatus =
  /** Ciclo 44: solo pedidos de comercio. La cocina lo está preparando y todavía
   *  no se publicó a la flota — eso ocurre al marcar LISTO. */
  | 'PREPARING'
  | 'PENDING_ASSIGNMENT'
  | 'ASSIGNED'
  | 'PICKED_UP'
  | 'IN_TRANSIT'
  | 'DELIVERED'
  | 'COMPLETED_CONFIRMED'
  | 'CANCELLED'

export interface Order {
  id: string
  clientId: string
  status: OrderStatus
  itemDescription: string
  pickupAddress: string
  pickupLat?: number | null
  pickupLng?: number | null
  deliveryAddress: string
  deliveryLat?: number | null
  deliveryLng?: number | null
  /** @deprecated Ciclo 19 — modelo "compra por mí". `null` en pedidos nuevos. */
  estimatedBudget?: number | null
  /** @deprecated Ciclo 19 — modelo "compra por mí". `null` en pedidos nuevos. */
  actualProductCost?: number | null
  /** Ciclo 19: precio TOTAL del mandado, lo único que paga el cliente. */
  deliveryFee: number
  receiptImageUrl?: string | null
  createdAt: string
  driverId?: string
  driverName?: string
  /** Solo presente para el repartidor asignado (PII protegida en el servidor). */
  clientName?: string
  paymentStatus?: PaymentStatus
  /** Cómo pagará el cliente: YAPE | PLIN | TARJETA | EFECTIVO (cobro externo). */
  paymentMethod?: PaymentMethod
  // ── Detalles de la solicitud (ciclo 23) ──
  /** AL_INMUEBLE | A_LA_PUERTA. Ausente en pedidos servidos por una API vieja. */
  deliveryMode?: string
  /** Qué lleva. `null` en los pedidos anteriores al ciclo 23. */
  itemCategory?: string | null
  driverNotes?: string | null
  /** Solo para el repartidor asignado y el cliente dueño (PII). */
  senderPhone?: string | null
  /** Quien recibe, que puede no ser el cliente. PII de un tercero. */
  recipientPhone?: string | null
  // ── Para quién es el mandado (ciclo 26) ──
  /** SELF | OTHER. Viaja también en la lista de disponibles. */
  recipientType?: string
  /** Por quién preguntar al entregar. Solo para el asignado y el dueño (PII). */
  recipientName?: string | null
  /** Código de entrega sin validar: obligatorio en toda entrega (ciclo 81), el repartidor lo pide en persona. */
  deliveryCodeRequired?: boolean
  /** 2026-11-09: el repartidor ya dijo "llegué" en la entrega; el cliente puede generar el código. */
  driverAtDropoff?: boolean
  /** 2026-11-09: foto del repartidor asignado; `null` = iniciales. */
  driverPhotoFileName?: string | null
  /** 2026-11-12: plazo estimado para llegar al recojo. Pasarlo solo es ir con demora. Solo en `ASSIGNED`. */
  arriveBy?: string | null
  /**
   * Cuándo se le quita el mandado al repartidor, SOLO si el servidor avisó que
   * no avanza hacia el recojo (o no hay GPS). `null` mientras avance.
   */
  releaseAt?: string | null
  /** Cuándo se dio ese aviso. */
  releaseWarnAt?: string | null
  /** Courier: lo que se pidió. Precios solo para el cliente dueño. */
  merchantItems?: Array<{
    name: string
    quantity: number
    note?: string | null
    options?: Array<{ grupo?: string; opcion?: string }> | null
    unitPrice?: number
    lineTotal?: number
  }>
  /** Courier: el local ya ingresó el código de recojo y entregó la comida. */
  pickupCodeVerified?: boolean
  /** Courier: nota del cliente para el comercio. */
  merchantNote?: string | null
  /** Courier: lo cobrado por la comida (solo el dueño). */
  foodAmount?: number
  foodPaymentMethod?: string | null
  foodPaymentProvider?: string | null
  /** Distingue el desistimiento sin reembolso de un incidente del comercio. */
  cancelReasonCode?: string | null
  /**
   * Plan 100: el reembolso de la comida tal como lo ve el cliente (el peor
   * estado manda). `null` sin reembolso. `FAILED` se reintenta: para el
   * cliente sigue en proceso.
   */
  refundStatus?: 'PENDING' | 'DONE' | 'FAILED' | null
  // ── Relevo (ciclo 38) ──
  /**
   * El encargo YA fue recogido y está en manos del repartidor anterior.
   *
   * Cambia el mandado por completo para quien lo tome: no va a la dirección de
   * recojo —ahí ya no hay nada— sino al punto de traspaso.
   */
  isHandoff?: boolean
  /** Dónde está el encargo. Difuminado hasta que se acepta el mandado. */
  handoffLat?: number | null
  handoffLng?: number | null
  /** Si el punto de arriba es aproximado (~275 m) o la posición real. */
  handoffIsApproximate?: boolean
  /** La dirección escrita. Solo llega a quien ya aceptó el relevo. */
  handoffAddress?: string | null
  /** Veces que este mandado se le cayó a un repartidor. */
  releasedCount?: number
  // ── Courier (ciclo 44) ──
  /** ERRAND | MERCHANT. Define el tipo de pedido. */
  orderKind?: string
  /** ID del comercio (solo MERCHANT). */
  merchantId?: string | null
  /** Nombre del comercio (solo MERCHANT). */
  merchantName?: string | null
  /** Logo del comercio, en la lista de pedidos del cliente (2026-11-12). */
  merchantLogo?: string | null
  /**
   * Tramo del comercio: `PREPARING` mientras embolsa, `READY` cuando se puede
   * recoger. Con despacho inmediato (ciclo 63) el pedido sale a la flota antes
   * de estar listo, así que el repartidor necesita distinguirlo.
   */
  merchantStatus?: string | null
  /** Plan 93: comercio sin cocina; su pedido queda listo solo al pagarse. */
  quickOrder?: boolean
  /** Plan 93: traspaso que espera repartidor con urgencia. */
  urgent?: boolean
  urgentSince?: string | null
  courierDeliveryPending?: boolean
}

/**
 * Un encargo que sigue en la moto de un repartidor que ya soltó el mandado
 * (ciclo 38).
 *
 * No es un `Order`: el mandado ya no le pertenece —otro puede tomarlo— pero el
 * paquete no se ha movido de su poder, y eso es lo único que describe esto.
 */
export interface Custody {
  orderId: string
  itemDescription: string | null
  handoffLat: number | null
  handoffLng: number | null
  handoffAddress: string | null
  releasedAt: string
  /** Ya hay quien venga a recogerlo: toca generar el código. */
  hasRelief: boolean
  reliefName: string | null
}

/** Respuesta de GET /orders/:id/contact — solo la contraparte, nunca ambos. */
export interface OrderContact {
  counterpartRole: 'CLIENT' | 'DRIVER'
  counterpartId: string
  name: string
  phone: string
  canCall: boolean
  /** 2026-11-09: foto de perfil de la contraparte; `null` = iniciales. */
  photoFileName?: string | null
  /** Ciclo 79: hay un bloqueo entre los dos, en cualquier sentido. */
  blocked?: boolean
  /** Ciclo 79: el bloqueo lo puse yo (y lo puedo deshacer). */
  blockedByMe?: boolean
}

export type DeliveryStatus =
  | 'ASSIGNED'
  | 'ARRIVED_TO_PICKUP'
  | 'IN_TRANSIT'
  /** 2026-11-09: en la puerta de la entrega. El pedido sigue `IN_TRANSIT`. */
  | 'ARRIVED_TO_DROPOFF'
  | 'DELIVERED'

/** `payment_failed`: el último intento de cobro se rechazó (ciclo 81). */
export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'payment_failed' | 'awaiting_confirmation'

/** Método elegido por el cliente al crear el mandado. El cobro es externo (repartidor + receptor). */
export type PaymentMethod = 'YAPE' | 'PLIN' | 'TARJETA' | 'EFECTIVO'

export interface Coordinates {
  latitude: number
  longitude: number
}

/**
 * Plan 93: un traspaso que el sistema le ofrece a este repartidor por estar
 * cerca. Solo él lo ve mientras dura la ventana; aceptarlo lo asigna directo.
 */
export interface OrderSuggestion {
  order: Order
  suggestionId: string
  expiresAt: string
  /** Hasta el punto de recojo (o de traspaso, si el encargo quedó en la calle). */
  distanceMeters: number | null
}
