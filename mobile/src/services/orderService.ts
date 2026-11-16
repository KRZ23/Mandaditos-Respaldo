import { File as ExpoFile } from 'expo-file-system'
import { API_BASE_URL } from '../config/api'
import { ApiService } from './api'
import type {
  Order,
  OrderStatus,
  DeliveryStatus,
  Coordinates,
  OrderContact,
  PaymentMethod,
  Custody, OrderSuggestion } from '../types'

export interface CreateOrderInput {
  itemDescription: string
  pickupAddress: string
  pickupCoordinates?: Coordinates
  deliveryAddress: string
  deliveryCoordinates?: Coordinates
  deliveryFee: number
  /** Ciclo 73: km de la ruta que dibujó el mapa. El servidor los acota. */
  routeKm?: number
  paymentMethod: PaymentMethod
  // ── Detalles de la solicitud (ciclo 23) ──
  // Opcionales de punta a punta: el servidor pone el valor por defecto de la
  // modalidad y deja el resto en NULL.
  deliveryMode?: string
  itemCategory?: string
  senderPhone?: string
  recipientPhone?: string
  driverNotes?: string
  /** SELF | OTHER. Con OTHER, nombre y teléfono de quien recibe son obligatorios. */
  recipientType?: string
  recipientName?: string
}

export interface UpdateOrderStatusInput {
  status: OrderStatus
  /** Ciclo 77: aceptó el aviso de cancelación tardía (cláusula 5). */
  lateCancelAck?: true
  /** 2026-11-09: por qué cancela el cliente. */
  cancelMotivo?: CancelMotivo
  cancelNotas?: string
  soloSiBuscando?: true
  /** Courier pagado: aceptó la pérdida del dinero y escribió CANCELAR. */
  noRefundAck?: true
  cancelConfirm?: string
}

/** Mismos valores que `CANCEL_MOTIVOS_CLIENTE` del backend. */
export type CancelMotivo =
  | 'YA_NO_LO_NECESITO'
  | 'TARDA_MUCHO'
  | 'ERROR_EN_DATOS'
  | 'LO_RESOLVI_DE_OTRA_FORMA'
  | 'PROBLEMA_CON_REPARTIDOR'
  | 'OTRO'

/** Un mandado que entregó el repartidor (2026-11-09). */
export interface DriverHistoryItem {
  id: string
  orderKind: 'ERRAND' | 'MERCHANT'
  status: string
  description: string | null
  category: string | null
  pickupAddress: string | null
  deliveryAddress: string | null
  fee: number
  deliveredAt: string | null
  clientName: string | null
  merchantName: string | null
  rating: number | null
  comment: string | null
}

/** 2026-11-12: un mandado del historial del repartidor, con todo lo que pasó. */
export interface DriverHistoryDetail {
  id: string
  orderKind: 'ERRAND' | 'MERCHANT'
  status: string
  description: string | null
  category: string | null
  pickupAddress: string | null
  pickupLat: number | null
  pickupLng: number | null
  deliveryAddress: string | null
  deliveryLat: number | null
  deliveryLng: number | null
  fee: number
  routeKm: number | null
  routeMin: number | null
  deliveryMode: string | null
  paymentMethod: string | null
  assignedAt: string | null
  arrivedAt: string | null
  pickedUpAt: string | null
  deliveredAt: string | null
  client: { id: string; name: string; photoFileName: string | null }
  merchantName: string | null
  review: { rating: number; comment: string | null; createdAt: string | null } | null
}

export interface ContactoSos {
  servicio: string
  etiqueta: string
  icono: string
  telefono: string
  alcance: 'REGION' | 'NACIONAL'
}

export interface ContactosSos {
  region: { id: string; nombre: string } | null
  contactos: ContactoSos[]
}

export interface UpdateDeliveryStatusInput {
  deliveryStatus: DeliveryStatus
  receiptImageUrl?: string
  /** Ciclo 35: posición del repartidor al tocar el botón, para la geocerca. */
  latitude?: number
  longitude?: number
}

export interface DriverLocationInput {
  latitude: number
  longitude: number
  timestamp: string
}

export interface NearbyDrivers {
  /** Conteo real de repartidores dentro del radio. */
  count: number
  /** Posiciones difuminadas, solo para dibujar. Máx. 12. */
  points: { lat: number; lng: number }[]
  radiusKm: number
}

export type FeeSuggestionReason = 'no_drivers' | 'below_average' | 'waiting_too_long' | 'ok'

export interface FeeSuggestion {
  /** Tarifa recomendada, ya redondeada. `null` si no hay nada que sugerir. */
  suggested: number | null
  reason: FeeSuggestionReason
  /** Promedio aceptado en la zona; `null` con muestra insuficiente. */
  acceptedAverage: number | null
  sampleSize: number
  nearbyCount: number
}

export interface CompletedDelivery {
  id: string
  description: string
  date: string
  earnings: number
  orderKind?: 'ERRAND' | 'MERCHANT'
  merchantName?: string | null
}

class OrderService {
  private api: ApiService

  constructor(api: ApiService) {
    this.api = api
  }

  async create(data: CreateOrderInput): Promise<Order> {
    return this.api.post<Order>('/orders', {
      itemDescription: data.itemDescription,
      pickupAddress: data.pickupAddress,
      pickupLat: data.pickupCoordinates?.latitude,
      pickupLng: data.pickupCoordinates?.longitude,
      deliveryAddress: data.deliveryAddress,
      deliveryLat: data.deliveryCoordinates?.latitude,
      deliveryLng: data.deliveryCoordinates?.longitude,
      deliveryFee: data.deliveryFee,
      routeKm: data.routeKm,
      paymentMethod: data.paymentMethod,
      deliveryMode: data.deliveryMode,
      itemCategory: data.itemCategory,
      senderPhone: data.senderPhone,
      recipientPhone: data.recipientPhone,
      driverNotes: data.driverNotes,
      recipientType: data.recipientType,
      recipientName: data.recipientName,
    })
  }

  async list(): Promise<Order[]> {
    return this.api.get<Order[]>('/orders')
  }

  async getById(orderId: string): Promise<Order> {
    return this.api.get<Order>(`/orders/${orderId}`)
  }

  /**
   * Repartidores cerca del punto de recojo, para pintarlos mientras se espera.
   * Los puntos vienen anónimos y difuminados desde el servidor: no hay id ni
   * nombre, y la coordenada no es la real.
   */
  // 404 silencioso en los dos: se sondean cada 15 s mientras el mandado espera,
  // y cancelarlo lo borra del servidor. Una consulta que sale justo antes de la
  // cancelación vuelve 404, que acá significa "ya no hay nada que consultar",
  // no un fallo.
  async getNearbyDrivers(orderId: string): Promise<NearbyDrivers> {
    return this.api.get<NearbyDrivers>(`/orders/${orderId}/nearby-drivers`, {
      silentStatuses: [404],
    })
  }

  /** Recomendación de tarifa basada en repartidores cerca y precios de la zona. */
  async getFeeSuggestion(orderId: string): Promise<FeeSuggestion> {
    return this.api.get<FeeSuggestion>(`/orders/${orderId}/fee-suggestion`, {
      silentStatuses: [404],
    })
  }

  async updateStatus(orderId: string, data: UpdateOrderStatusInput): Promise<Order> {
    return this.api.put<Order>(`/orders/${orderId}/status`, data)
  }

  async updateDeliveryFee(orderId: string, deliveryFee: number): Promise<Order> {
    return this.api.put<Order>(`/orders/${orderId}/fee`, { deliveryFee })
  }

  async updateDeliveryStatus(orderId: string, data: UpdateDeliveryStatusInput): Promise<Order> {
    return this.api.put<Order>(`/orders/${orderId}/delivery-status`, {
      status: data.deliveryStatus,
      latitude: data.latitude,
      longitude: data.longitude,
    })
  }

  async getAvailable(): Promise<Order[]> {
    return this.api.get<Order[]>('/orders/available')
  }

  // `accept` se retiró en el ciclo 27: aceptar es ofertar (`bidService.place`) y
  // quien asigna es el cliente. La ruta ya no existe en el servidor.

  async getDriverEarnings(): Promise<CompletedDelivery[]> {
    return this.api.get<CompletedDelivery[]>('/orders/driver/earnings')
  }

  /** 2026-11-09: lo que entregó el repartidor, de 30 en 30 (`before` = el último que ya tiene). */
  async getDriverHistory(before?: string): Promise<DriverHistoryItem[]> {
    const q = before ? `?before=${encodeURIComponent(before)}` : ''
    return this.api.get<DriverHistoryItem[]>(`/orders/driver/history${q}`)
  }

  /** 2026-11-12: el detalle de uno de su historial. */
  async getDriverHistoryDetail(orderId: string): Promise<DriverHistoryDetail> {
    return this.api.get<DriverHistoryDetail>(`/orders/driver/history/${orderId}`)
  }

  /** 2026-11-09: números de emergencia de la región donde está la persona. */
  async getContactosSos(coords?: { latitude: number; longitude: number } | null): Promise<ContactosSos> {
    const q = coords ? `?lat=${coords.latitude}&lng=${coords.longitude}` : ''
    return this.api.get<ContactosSos>(`/sos/contactos${q}`)
  }

  /** Deja constancia de que se llamó a emergencias desde un mandado y avisa al equipo. */
  async reportarSos(orderId: string, servicio: string, coords?: { latitude: number; longitude: number } | null) {
    return this.api.post(`/orders/${orderId}/sos`, {
      servicio,
      lat: coords?.latitude,
      lng: coords?.longitude,
    })
  }

  /** Contacto de la contraparte — el servidor decide a quién se lo muestra. */
  async getContact(orderId: string): Promise<OrderContact> {
    return this.api.get<OrderContact>(`/orders/${orderId}/contact`)
  }

  /** Fase 8: pedido activo del repartidor (R1 — sobrevive al reinicio). */
  async getDriverActive(): Promise<Order | null> {
    return this.api.get<Order | null>('/orders/driver/active')
  }

  /** Plan 93: la sugerencia de traspaso viva para este repartidor, si tiene. */
  async getMySuggestion(): Promise<OrderSuggestion | null> {
    return this.api.get<OrderSuggestion | null>('/orders/suggestion/mine')
  }

  /** Plan 93: aceptar la sugerencia asigna el mandado directo, a la tarifa publicada. */
  async acceptSuggestion(orderId: string): Promise<{ ok: true; orderId: string; deliveryId: string; deliveryFee: number }> {
    return this.api.post(`/orders/${orderId}/suggestion/accept`, {})
  }

  /** Plan 93: decir que no. Se le ofrece al siguiente más cercano en el acto. */
  async declineSuggestion(orderId: string): Promise<{ ok: true }> {
    return this.api.post(`/orders/${orderId}/suggestion/decline`, {})
  }

  /** Ciclo 34: calificar al repartidor de un pedido confirmado. Una sola vez. */
  /** 2026-11-15: qué falta calificar en este pedido (repartidor y local). */
  async reviewsStatus(orderId: string): Promise<{ driverReviewed: boolean; merchantReviewed: boolean | null; merchantName: string | null }> {
    return this.api.get(`/orders/${orderId}/reviews-status`)
  }

  /** 2026-11-15: calificar al local de un pedido de comercio. */
  async submitMerchantReview(orderId: string, data: { rating: number; comment?: string }): Promise<void> {
    return this.api.post<void>(`/orders/${orderId}/merchant-review`, data)
  }

  async submitReview(orderId: string, data: { rating: number; comment?: string }): Promise<void> {
    return this.api.post<void>(`/orders/${orderId}/review`, data)
  }

  /** Ciclo 35: el cliente genera el código de confirmación. Se devuelve UNA vez. */
  async generateDeliveryCode(orderId: string): Promise<{ code: string; expiresAt: string }> {
    return this.api.post<{ code: string; expiresAt: string }>(`/orders/${orderId}/delivery-code`, {})
  }

  /**
   * Courier: el repartidor asignado pide su código de recojo para mostrárselo
   * al local, que lo ingresa en su panel y le entrega la comida.
   */
  async generatePickupCode(orderId: string): Promise<{ code: string; expiresAt: string }> {
    return this.api.post<{ code: string; expiresAt: string }>(`/orders/${orderId}/pickup-code`, {})
  }

  /** Ciclo 35: el repartidor presenta el código para poder marcar DELIVERED. */
  async verifyDeliveryCode(orderId: string, code: string): Promise<void> {
    return this.api.post<void>(`/orders/${orderId}/delivery-code/verify`, { code })
  }

  // ── Percance y relevo (ciclo 38) ──

  /**
   * El repartidor suelta un mandado que no puede terminar.
   *
   * Antes de recoger, el mandado vuelve a la bolsa y ahí acaba. Después de
   * recoger devuelve `isHandoff: true`: el encargo sigue en su moto y queda en
   * custodia hasta que otro repartidor vaya a buscarlo.
   */
  async releaseOrder(
    orderId: string,
    data: { reason: string; notes: string; handoffAddress?: string },
  ): Promise<{ success: boolean; isHandoff?: boolean; cancelled?: boolean }> {
    return this.api.post(`/orders/${orderId}/release`, data)
  }

  // ── Documentos del repartidor (ciclo 39) ──

  /** Qué tengo subido, en qué estado, y qué me falta. */
  async myDocuments(): Promise<{
    accountStatus: 'ACTIVE' | 'PENDING_REVIEW' | 'SUSPENDED'
    documents: {
      id: string
      kind: string
      status: 'PENDING' | 'APPROVED' | 'REJECTED'
      expires_at: string | null
      reject_reason: string | null
      vencido: boolean
    }[]
    missing: string[]
  }> {
    return this.api.get('/documents/mine')
  }

  /**
   * Sube un documento.
   *
   * Va por `fetch` a pelo y no por `ApiService` porque `FormData` necesita que
   * el navegador ponga el `Content-Type` con su boundary — el mismo motivo por
   * el que `uploadReceipt` lo hace así desde el ciclo 19.
   *
   * Usa `File` de `expo-file-system` (no el patrón `{ uri, name, type }`) porque
   * desde SDK 54 el `fetch` de Expo rechaza objetos planos con
   * "Unsupported FormDataPart". Mismo fix que `attachmentService.subirFotoCifrada`.
   */
  async uploadDocument(
    kind: string,
    fileUri: string,
    token: string,
    expiresAt?: string,
  ): Promise<{ id: string }> {
    const formData = new FormData()
    // `ExpoFile` desde la URI: el fetch de Expo lo acepta como parte de FormData.
    const archivo = new ExpoFile(fileUri)
    formData.append('file', archivo as unknown as Blob)
    formData.append('kind', kind)
    if (expiresAt) formData.append('expiresAt', expiresAt)

    const response = await fetch(`${API_BASE_URL}/documents`, {
      method: 'POST',
      headers: {
        // Ciclo 80: el token que trae la pantalla puede haber vencido (dura 15 min).
        Authorization: `Bearer ${(await this.api.getValidToken()) ?? token}`,
      },
      body: formData,
    })

    if (!response.ok) {
      const err = await response.json().catch(() => ({ error: 'No se pudo subir' }))
      throw new Error(err.error || 'No se pudo subir')
    }
    return response.json()
  }

  /** El encargo que este repartidor sigue teniendo, si soltó un mandado con él. */
  async getCustody(): Promise<{ custody: Custody | null }> {
    return this.api.get('/orders/custody')
  }

  /** Corrige dónde está el encargo, si quien lo tiene se movió. */
  async updateHandoffPoint(
    orderId: string,
    data: { latitude: number; longitude: number; address?: string },
  ): Promise<void> {
    return this.api.put<void>(`/orders/${orderId}/handoff-point`, data)
  }

  /** Genera el código que hay que dictarle al repartidor que viene a relevar. */
  async generateHandoffCode(orderId: string): Promise<{ code: string; expiresInMinutes: number }> {
    return this.api.post(`/orders/${orderId}/handoff-code`, {})
  }

  /** El repartidor nuevo ingresa el código y se queda con el encargo. */
  async verifyHandoffCode(orderId: string, code: string): Promise<void> {
    return this.api.post<void>(`/orders/${orderId}/handoff-verify`, { code })
  }

  async updateDriverLocation(orderId: string, data: DriverLocationInput): Promise<void> {
    return this.api.post<void>(`/orders/${orderId}/driver-location`, data)
  }

  /**
   * Cómo cargar la foto de un encargo (ciclo 28).
   *
   * Ya no hay URL pública: `/uploads` se retiró porque servía las fotos a
   * cualquiera que tuviera el enlace. La ruta de abajo exige sesión y comprueba
   * que quien pide sea el cliente dueño o el repartidor asignado, así que hay
   * que pasarle la cabecera a mano:
   *
   * ```tsx
   * <Image source={{ uri: `${API_BASE_URL}${order.receiptImageUrl}`,
   *                  headers: { Authorization: `Bearer ${token}` } }} />
   * ```
   *
   * `order.receiptImageUrl` ya viene como `/orders/:id/receipt` desde el
   * servidor; no hay que construirla.
   */
  receiptUrl(orderId: string): string {
    return `${API_BASE_URL}/orders/${orderId}/receipt`
  }

  /**
   * @deprecated Ciclo 19 — no hay compra que rendir. La app ya no lo llama.
   * La foto vuelve como prueba de recojo dentro del chat (D3). El fix de
   * `/uploads` ya está hecho (ciclo 28), así que eso dejó de bloquearla.
   *
   * Usa `File` de `expo-file-system` — mismo fix que `uploadDocument`.
   */
  async uploadReceipt(orderId: string, imageUri: string, token?: string): Promise<{ receiptUrl: string }> {
    const formData = new FormData()
    const archivo = new ExpoFile(imageUri)
    formData.append('receipt', archivo as unknown as Blob)

    const response = await fetch(`${API_BASE_URL}/orders/${orderId}/receipt`, {
      method: 'POST',
      headers: {
        // Ciclo 80: el token que trae la pantalla puede haber vencido (dura 15 min).
        Authorization: `Bearer ${(await this.api.getValidToken()) ?? token}`,
      },
      body: formData,
    })

    if (!response.ok) {
      const err = await response.json().catch(() => ({ error: 'No se pudo subir la foto' }))
      throw new Error(err.error || 'No se pudo subir la foto')
    }

    return response.json()
  }
}

export { OrderService }
