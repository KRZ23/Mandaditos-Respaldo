import { ApiService } from './api'

export interface Merchant {
  id: string
  name: string
  kind: string
  address: string
  latitude: number
  longitude: number
  logoFileName: string | null
  /** 2026-11-17: portada ancha que el dueño sube en el panel. Ausente en backends anteriores. */
  bannerFileName?: string | null
  prepMinutes: number
  /**
   * El pedido sale a la flota al confirmarse, sin esperar a que el comercio lo
   * marque listo. Verdadero en rubros sin preparación real (ciclo 63).
   */
  immediateDispatch?: boolean
  /** Ciclo 81: MERCADOPAGO (tarjeta o Yape automático) o QR_MANUAL (Yape al QR del local). */
  paymentMode?: 'MERCADOPAGO' | 'QR_MANUAL'
  /**
   * Ciclo 92: la comisión de la pasarela, que el checkout suma a la comida para
   * que al comercio le llegue su precio completo. `null` en QR manual.
   */
  serviceFee?: { rate: number; fixed: number } | null
  deliveryRadiusKm: number
  /** 2026-11-15: promedio de las calificaciones de clientes; `null` sin ninguna. */
  ratingAvg?: number | null
  ratingCount?: number
  menuVersion: number
  available: { abierto: boolean; motivo: string }
}

export interface PromotionLimits {
  redemptionMode?: 'LEGACY' | 'APPLICATIONS'
  maxPerOrder?: number | null
  maxPerCustomer?: number | null
  remainingCustomer?: number | null
  remainingTotal?: number | null
}
export interface ProductPromotion extends PromotionLimits {
  id: string
  name: string
  kind: 'PORCENTAJE' | 'MONTO' | 'PRECIO_FIJO' | 'CANTIDAD'
  value?: number | null
  scope?: 'ITEM' | 'CATEGORIA' | 'PEDIDO'
  startsAt?: string | null
  endsAt?: string | null
  weekdays?: number[] | null
  maxRedemptions?: number | null
  conditionsText: string
  buyQty?: number
  payQty?: number
}

export interface MenuItem {
  id: string
  categoryId: string | null
  name: string
  description: string
  photoUrl: string | null
  listPrice: number
  price: number
  promo: ProductPromotion | null
  requiresAgeCheck: boolean
  hasOptions: boolean
}

export interface MerchantMenu {
  merchantId: string
  menuVersion: number
  /** Plan 84: con `listId`, la carta pedida. Ausentes sin carta o con un backend anterior. */
  listId?: string
  listName?: string
  listLogoFileName?: string | null
  available: { abierto: boolean; motivo: string }
  /** 2026-11-15: para mostrar los precios con la comisión. `null` sin pasarela; ausente en un backend anterior. */
  serviceFee?: { rate: number; fixed: number } | null
  orderPromos: Array<{
    id: string
    name: string
    conditionsText: string
    minOrder: number
    endsAt: string | null
    bannerUrl: string | null
  }>
  /**
   * 2026-11-15: todas las promos vigentes (producto, categoría y pedido), para
   * el carrusel de la ficha. Un backend anterior no la manda.
   */
  promotions?: Array<PromotionLimits & {
    id: string
    name: string
    scope: 'ITEM' | 'CATEGORIA' | 'PEDIDO'
    targetId?: string | null
    conditionsText: string
    minOrder: number | null
    endsAt: string | null
    bannerUrl: string | null
  }>
  categories: Array<{
    id: string
    name: string
    items: MenuItem[]
  }>
  uncategorized: MenuItem[]
}

/** Plan 84: tarjeta de `GET /catalog`, una por carta. */
interface CatalogCard {
  listId: string
  name: string
  logoFileName: string | null
  kind: string
  merchantId: string
  merchantName: string
  address: string
  distanceKm: number
  prepMinutes: number
  outOfZone: boolean
  promoCount: number
  promoBannerUrl: string | null
}

/** Item del catálogo público (liste de comercios cercanos). */
export interface MerchantListItem {
  id: string
  name: string
  kind: string
  logoFileName: string | null
  address: string
  distanceKm: number
  prepMinutes: number
  promoCount: number
  /** 2026-11-15: imagen de su promo vigente más reciente, si la tiene. */
  promoBannerUrl?: string | null
  /**
   * Plan 84: la tarjeta es una CARTA. `id` sigue siendo el local que la
   * atiende (lo eligió el servidor por cercanía); `name` y `logoFileName`, los
   * de la carta. Ausentes con un backend anterior.
   */
  listId?: string
  merchantName?: string
}

/** Un grupo de opciones de un producto ("Tamaño", "Extras"). */
export interface MenuOptionGroup {
  id: string
  name: string
  /** 0 = el grupo es opcional. */
  minSelect: number
  /** 1 = elegir una sola; más = varias. */
  maxSelect: number
  options: MenuOption[]
}

export interface MenuOption {
  id: string
  name: string
  priceDelta: number
}

/**
 * Los tres que acepta el checkout del backend (`checkoutSchema`).
 *
 * Sin efectivo a propósito: la comida se prepaga y un comercio no recibe
 * pedidos sin pagar, así que un pedido en efectivo nunca llegaría a la cocina.
 * El reparto sí se paga en la puerta, pero eso no se cobra por la app.
 */
/** Sin Plin: Mercado Pago no lo ofrece en Perú (ciclo 81). */
export type MerchantPaymentMethod = 'TARJETA' | 'YAPE'

export interface CheckoutLineInput {
  itemId: string
  quantity: number
  note?: string
  options?: { groupId: string; optionId: string }[]
}

export interface CheckoutInput {
  deliveryAddress?: string
  deliveryLat?: number
  deliveryLng?: number
  paymentMethod: MerchantPaymentMethod
  /** La versión de carta que vio el carrito. Si cambió: 409 `menu_changed`. */
  menuVersion: number
  expectedFoodTotal?: number
  /** Plan 84: la carta desde la que se pidió; el precio sale de ella. */
  menuListId?: string
  items: CheckoutLineInput[]
}

/**
 * Lo que devuelve el checkout. `order` viene tal cual de la tabla `orders`
 * (snake_case) y los importes los calcula el servidor: el carrito nunca manda
 * precios.
 */
export interface CheckoutPreview {
  promotionApplications?: Array<{name: string; uses: number; maxPerOrder: number | null; maxPerCustomer: number | null }>
  lineTotals: number[]
  comida: number
  descuento: number
  comision: number
  total: number
  serviceFee: { rate: number; fixed: number } | null
}

export interface CheckoutResult {
  order: {
    id: string
    status: string
    payment_status: string
    payment_method: string
    delivery_fee: string
  }
  paymentId?: string
  itemsTotal: number
  promoDiscount: number
  /** Tarifa del repartidor. ESTIMADA y NO se cobra en la app: se paga al recibir. */
  deliveryFee: number
  /** Lo único que se cobra ahora: la comida, ya con descuentos. */
  foodTotal: number
  /** Referencial: comida + tarifa estimada. */
  totalAmount: number
}

export interface DiscoveryProduct {
  id: string; merchantId: string; merchantName: string; kind: string
  logoFileName: string | null; distanceKm: number; prepMinutes: number
  name: string; description: string | null; photoUrl: string | null
  listPrice: number; price: number; requiresAgeCheck: boolean
  promo: ProductPromotion | null
  /** 2026-11-15: el local cobra con pasarela; el precio se muestra con la comisión. */
  feeApplies?: boolean
}
export interface CourierDiscovery {
  products: DiscoveryProduct[]
  orderPromos: { id: string; merchantId: string; merchantName: string; name: string; conditionsText: string; minOrder: number | null; bannerUrl: string | null }[]
  /** 2026-11-15: la fórmula de la comisión; cada producto dice si le aplica (`feeApplies`). */
  serviceFee?: { rate: number; fixed: number } | null
  /** 2026-11-15: todas las vigentes con su imagen. Un backend anterior no la manda. */
  promotions?: (PromotionLimits & { id: string; merchantId: string; merchantName: string; name: string; scope: 'ITEM' | 'CATEGORIA' | 'PEDIDO'; targetId?: string | null; conditionsText: string; minOrder: number | null; bannerUrl: string | null })[]
}

export class MerchantService {
  private api: ApiService

  constructor(api: ApiService) {
    this.api = api
  }

  /** Comercios cercanos, de más a menos cercano. */
  async getMerchants(
    lat: number,
    lng: number,
    kind?: string,
    q?: string,
  ): Promise<MerchantListItem[]> {
    const params = new URLSearchParams({ lat: String(lat), lng: String(lng) })
    if (kind) params.set('kind', kind)
    if (q) params.set('q', q)
    // Plan 84: una tarjeta por carta. Un backend sin `/catalog` (404) sigue
    // con la lista por local de siempre.
    try {
      const res = await this.api.get<{ cards: CatalogCard[] }>(`/catalog?${params.toString()}`)
      return res.cards
        // Las que no llegan a la dirección todavía no se muestran: es lo que
        // hacía la lista por local.
        .filter((c) => !c.outOfZone)
        .map((c) => ({
          id: c.merchantId,
          name: c.name,
          kind: c.kind,
          logoFileName: c.logoFileName,
          address: c.address,
          distanceKm: c.distanceKm,
          prepMinutes: c.prepMinutes,
          promoCount: c.promoCount,
          promoBannerUrl: c.promoBannerUrl,
          listId: c.listId,
          merchantName: c.merchantName,
        }))
    } catch (err) {
      if ((err as { status?: number })?.status !== 404) throw err
    }
    const res = await this.api.get<{ merchants: MerchantListItem[] }>(
      `/merchants?${params.toString()}`,
    )
    return res.merchants
  }

  async getDiscovery(lat: number, lng: number): Promise<CourierDiscovery> {
    return this.api.get(`/courier/discovery?lat=${lat}&lng=${lng}`)
  }

  async getMerchant(id: string): Promise<Merchant> {
    return this.api.get(`/merchants/${id}`)
  }

  /** Plan 84: con `listId`, solo esa carta y sus precios. */
  async getMerchantMenu(id: string, listId?: string | null): Promise<MerchantMenu> {
    return this.api.get(`/merchants/${id}/menu${listId ? `?listId=${listId}` : ''}`)
  }

  /**
   * Tarifa de reparto estimada para este comercio.
   *
   * La calcula el servidor con el promedio de lo que la zona pagó en los
   * últimos 14 días, con piso `MIN_FEE`. En Courier la tarifa NO se negocia:
   * esta es la que se le cobra al cliente en la puerta.
   */
  async getFeeSuggestion(id: string): Promise<number> {
    const res = await this.api.get<{ suggestedFee: number }>(
      `/merchants/${id}/fee-suggestion`,
    )
    return Number(res.suggestedFee)
  }

  /**
   * Las opciones de un producto. Se piden al abrirlo, no con la carta entera:
   * la carta trae `hasOptions` y esto es el detalle.
   */
  /** Plan 84 (C5): con el local, lo agotado ahí no se ofrece. */
  async getMenuItemOptions(itemId: string, merchantId?: string): Promise<MenuOptionGroup[]> {
    const res = await this.api.get<{ groups: MenuOptionGroup[] }>(
      `/menu-items/${itemId}/options${merchantId ? `?merchantId=${merchantId}` : ''}`,
    )
    return res.groups
  }

  /**
   * Paga el carrito de un comercio y crea el pedido.
   *
   * Rechazos de negocio llegan como 409 con `code`: `no_disponible`,
   * `menu_changed`, `fuera_de_radio`, `opcion_invalida`… — quien llama los
   * distingue por el código, no por el texto.
   */
  async confirmDeliveryDestination(orderId: string, input: {deliveryAddress:string;deliveryLat:number;deliveryLng:number;deliveryFee:number}): Promise<{ok:boolean;deliveryFee?:number}> {
    return this.api.post(`/orders/${orderId}/courier-delivery`, input)
  }

  async checkoutPreview(merchantId: string, input: CheckoutInput): Promise<CheckoutPreview> {
    return this.api.post(`/merchants/${merchantId}/checkout-preview`, input)
  }

  async checkout(merchantId: string, input: CheckoutInput): Promise<CheckoutResult> {
    return this.api.post(`/merchants/${merchantId}/checkout`, input)
  }
}
