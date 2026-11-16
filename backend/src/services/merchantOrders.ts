import { query, queryOne, withTransaction } from '../db'
import { PROMO_PAY_MINUTES } from '../config/orderLifetime'
import { getIo, DRIVERS_ROOM } from '../ws/io'
import { notifyUser, notifyUsers } from './notifications'
import { comprobarDisponibilidad } from './merchantAvailability'
import { aplicarPromo, promosVigentes, vendibleAhora, type PromoVigente, type PrecioAplicado } from './menuPricing'
import { generateDeliveryCode, hashDeliveryCode, DELIVERY_CODE_TTL_MINUTES } from '../config/deliveryCode'
import { MIN_FEE, DEFAULT_FEE, roundFee, priceOrder, bandaDeTarifa } from '../config/pricing'
import { cargoConPasarela, configTarifa } from '../config/gatewayFee'
import { recorrido } from '../routes/pricing'
import { BUSINESS_TIMEZONE, QUICK_ORDER_AUTO_READY, QUICK_ORDER_REQUIRE_DRIVER } from '../config/merchants'
import { hayRepartidorLibre } from './candidatos'
import { limitarPromocion, saldoPromocion } from './promoLimits'
import { randomUUID } from 'crypto'
import type { PoolClient } from 'pg'
import type { DbOrder } from '../types/db'
import { borrarPedidoSiNoTieneDinero } from './orderRemoval'
import { reembolsarComida } from './reembolsos'
import { cartaDelLocal, cartaDelPedido, cartaPublicadaDelLocal } from './catalogo'

// ============================================================
// MANDADITOS SAC - El tramo del comercio: checkout y cocina (ciclo 44)
// ============================================================
// El pedido MERCHANT nace PREPARING y en cocina. Aceptar no existe —
// si el comercio se afilió es para atender, y un pedido pagado no se rechaza.
// El local puede reportar un incidente auditado. El cliente también puede
// desistir sin reembolso con la confirmación de `cancelarCourierPagado`.
//
// El servidor calcula SIEMPRE los precios. El móvil manda `{itemId, cantidad,
// opciones[]}` y nunca importes; un carrito que manda precios es un carrito
// que un cliente modificado cobra a S/0.10.

export const redondear = (n: number) => Math.round(n * 100) / 100

/**
 * Lo mínimo que puede quedar por cobrar tras aplicar promociones. Un cargo de
 * S/0 lo rechaza la pasarela, así que ninguna promoción puede llevarse el
 * pedido entero.
 */
export const MINIMO_COBRABLE = 0.1

/** Error de negocio del checkout: la ruta lo traduce a un 409 con código. */
export class CheckoutRechazado extends Error {
  constructor(
    public codigo: string,
    message: string,
    public detalle?: Record<string, unknown>,
  ) {
    super(message)
  }
}

export interface LineaCheckoutInput {
  itemId: string
  quantity: number
  note?: string
  options?: { groupId: string; optionId: string }[]
}

export interface CheckoutInput {
  merchantId: string
  deliveryAddress?: string
  deliveryLat?: number
  deliveryLng?: number
  paymentMethod: string
  /** La versión que vio el carrito. Si el menú cambió, 409 con el diff. */
  menuVersion: number
  /** Plan 84: la carta desde la que pidió. */
  menuListId?: string
  items: LineaCheckoutInput[]
  expectedFoodTotal?: number
}

export interface CheckoutResult {
  order: DbOrder
  paymentId?: string
  itemsTotal: number
  promoDiscount: number
  /**
   * La tarifa del repartidor. ESTIMADA y NO se cobra en la app: se paga en la
   * puerta, y la oferta que el cliente acepte al marcar LISTO puede cambiarla.
   */
  deliveryFee: number
  /** Lo único que se cobra ahora: la comida, ya con descuentos. */
  foodTotal: number
  /** Referencial, para pintar "acabarás pagando": comida + tarifa estimada. */
  totalAmount: number
}

export interface CheckoutPreview {
  comida: number
  descuento: number
  comision: number
  total: number
  serviceFee: { rate: number; fixed: number } | null
  lineTotals: number[]
  promotionApplications: Array<{ name: string; uses: number; maxPerOrder: number | null; maxPerCustomer: number | null }>
}

interface FilaItem {
  id: string
  category_id: string | null
  name: string
  price: string
  is_available: boolean
  stock: number | null
  prep_minutes_override: number | null
  requires_age_check: boolean
  sale_starts_at: string | null
  sale_ends_at: string | null
}

interface FilaGrupo {
  id: string
  item_id: string
  name: string
  min_select: number
  max_select: number
}

interface FilaOpcion {
  id: string
  group_id: string
  name: string
  price_delta: string
  is_available: boolean
}

/**
 * Promociones vigentes leídas DENTRO de la transacción.
 *
 * Igual que `promosVigentes` del servicio de precios, pero sobre `client`: el
 * cupo se vuelve a comprobar aquí, en el momento del cobro, y no vale lo que
 * decía la lista que el cliente miró hace diez minutos.
 */

/**
 * Quema un cupo de promoción bajo su advisory lock.
 *
 * Sin el lock, dos checkouts simultáneos cuentan el cupo a la vez y se llevan
 * el mismo último. Mismo patrón que `acceptBid` por repartidor (ciclo 27).
 */
async function bloquearYCanjearPromo(
  client: PoolClient,
  promo: PromoVigente,
  orderId: string,
  uses = 1,
): Promise<void> {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [promo.id])
  const { rows } = await client.query<{ n: string }>(
    `SELECT count(*)::text AS n
       FROM promo_redemptions r
       JOIN orders o ON o.id = r.order_id
      WHERE r.promotion_id = $1 AND o.status <> 'CANCELLED'`,
    [promo.id],
  )
  if (
    promo.redemptionMode !== 'APPLICATIONS' && promo.maxRedemptions !== null &&
    Number(rows[0]?.n ?? 0) >= promo.maxRedemptions
  ) {
    throw new CheckoutRechazado('promo_agotada', `La promoción "${promo.name}" ya no tiene cupo.`, {
      promoId: promo.id,
    })
  }
  await client.query(
    `INSERT INTO promo_redemptions (promotion_id, order_id, uses) VALUES ($1, $2, $3)`,
    [promo.id, orderId, uses],
  )
}

/**
 * Resumen del carrito para `orders.item_description`: lo que lee el repartidor
 * en la bolsa sin abrir el detalle, y la notificación de "nuevo pedido".
 */
function resumenCarrito(lineas: { name: string; quantity: number }[]): string {
  return lineas.map((l) => `${l.quantity}x ${l.name}`).join(', ').slice(0, 300)
}

/**
 * Tarifa de delivery estimada para un pedido de comercio.
 *
 * Ciclo 70: con la dirección de entrega ya elegida se usa la misma banda por
 * distancia y hora que los mandados — el promedio de la zona era un sustituto
 * de la distancia, y ahora la distancia se conoce.
 *
 * Sin entrega —el catálogo pregunta antes de que el cliente elija dónde— se
 * mantiene el promedio de lo aceptado cerca del comercio, con piso `MIN_FEE` y
 * respaldo `DEFAULT_FEE`. Es lo único que se puede decir sin saber adónde va.
 */
export async function estimarFeeDelivery(
  merchant: { lat: number; lng: number; delivery_radius_km: number },
  entrega?: { lat: number; lng: number },
): Promise<number> {
  if (entrega) {
    const { km } = recorrido({ lat: merchant.lat, lng: merchant.lng }, entrega)
    return bandaDeTarifa(km).sugerido
  }

  const rows = await query<{ promedio: string }>(
    `SELECT coalesce(avg(b.amount), NULL)::text AS promedio
       FROM order_bids b
       JOIN orders o ON o.id = b.order_id
      WHERE b.status = 'ACCEPTED'
        AND o.status IN ('ASSIGNED','PICKED_UP','IN_TRANSIT','DELIVERED','COMPLETED_CONFIRMED')
        AND o.created_at > now() - interval '14 days'
        AND o.pickup_lat IS NOT NULL AND o.pickup_lng IS NOT NULL
        AND 6371 * acos(LEAST(1, GREATEST(-1,
              cos(radians($1)) * cos(radians(o.pickup_lat)) * cos(radians(o.pickup_lng) - radians($2))
              + sin(radians($1)) * sin(radians(o.pickup_lat))
            ))) <= $3`,
    [merchant.lat, merchant.lng, merchant.delivery_radius_km],
  )
  const promedio = Number(rows[0]?.promedio)
  if (!Number.isFinite(promedio) || promedio <= 0) return DEFAULT_FEE
  return Math.max(MIN_FEE, roundFee(promedio))
}

/**
 * El checkout del pedido de comercio.
 *
 * Todo en una transacción, por el mismo motivo que `acceptBid`: leer, decidir
 * con un error distinto por cada motivo, y escribir en cinco tablas sin que
 * otro pedido se cuele en medio. Las comprobaciones que ya corrieron en el
 * catálogo corren OTRA VEZ acá — la disponibilidad y el corte pudieron cambiar
 * entre que el cliente miró la lista y apretó pagar.
 */
export async function checkoutMerchant(input: CheckoutInput, clientId: string): Promise<CheckoutResult> {
  const resultado = (await procesarCheckout(input, clientId, false)) as CheckoutResult
  // 2026-11-15: si este pedido llenó el cupo de una promo, el local se entera.
  void import('./promoAvisos')
    .then((m) => m.avisarPromosAgotadas(resultado.order.id))
    .catch((e) => console.error('[Promos] aviso de cupo agotado:', e))
  return resultado
}

export async function previewCheckout(input: CheckoutInput, clientId: string): Promise<CheckoutPreview> {
  return procesarCheckout(input, clientId, true) as Promise<CheckoutPreview>
}

async function procesarCheckout(input: CheckoutInput, clientId: string, preview: boolean): Promise<CheckoutResult | CheckoutPreview> {
  // Disponibilidad con el POR QUÉ, fuera de la transacción: es la misma
  // consulta que el catálogo, y la transacción re-lee el estado del comercio
  // como guarda final.
  const disponibilidad = await comprobarDisponibilidad(input.merchantId)
  if (!disponibilidad.abierto) {
    throw new CheckoutRechazado('no_disponible', 'El comercio ya no acepta pedidos.', {
      motivo: disponibilidad.motivo,
      corteHoy: disponibilidad.corteHoy,
    })
  }

  return withTransaction(async (client) => {
    const comercio = await client.query<{
      id: string
      name: string
      status: string
      is_open: boolean
      paused_until: Date | null
      default_prep_minutes: number
      delivery_radius_km: string
      menu_version: number
      lat: string
      lng: string
      address: string
      commission_rate: string
      immediate_dispatch: boolean
      payment_mode: string
    }>(
      `SELECT id, name, status, is_open, paused_until, default_prep_minutes,
              delivery_radius_km, menu_version, lat, lng, address, commission_rate,
              immediate_dispatch, payment_mode
         FROM merchants WHERE id = $1`,
      [input.merchantId],
    )
    const m = comercio.rows[0]
    if (!m || m.status !== 'ACTIVE' || !m.is_open || (m.paused_until && m.paused_until > new Date())) {
      throw new CheckoutRechazado('no_disponible', 'El comercio ya no acepta pedidos.', {
        motivo: 'cerrado',
      })
    }

    // 2026-11-12: pedido rápido (licorería, farmacia…). Se paga antes de
    // elegir repartidor, así que sin ninguno activo y libre el cliente pagaría
    // algo que nadie va a llevar —sobre todo de madrugada— y terminaría en
    // reembolso. Se corta antes de cobrar. Los restaurantes no: cocinan
    // mientras tanto y para cuando está listo suele haber alguien.
    if (m.immediate_dispatch && QUICK_ORDER_REQUIRE_DRIVER && !(await hayRepartidorLibre(clientId))) {
      throw new CheckoutRechazado(
        'sin_repartidores',
        'Ahora no hay repartidores disponibles. Intenta en unos minutos: no se te cobró nada.',
      )
    }

    // Ciclo 81: el comercio que cobra con su propio QR de Yape no acepta
    // tarjeta. La app ya no la ofrece; esto cierra a una app vieja.
    if (m.payment_mode === 'QR_MANUAL' && input.paymentMethod !== 'YAPE') {
      throw new CheckoutRechazado(
        'metodo_no_disponible',
        'Este local solo recibe pagos por Yape o Plin a su QR.',
      )
    }

    // La versión del menú: si cambió, lo que el carrito mostró puede no ser lo
    // que se cobra. Se responde con el estado ACTUAL de sus líneas para que la
    // app refresque de una.
    if (m.menu_version !== input.menuVersion) {
      const ids = [...new Set(input.items.map((i) => i.itemId))]
      const itemsActuales = await cartaDelLocal(m.id, { itemIds: ids, client })
      throw new CheckoutRechazado(
        'menu_changed',
        'La carta cambió mientras elegías. Revisa tu carrito.',
        { items: itemsActuales.map((i) => ({ itemId: i.item_id, price: Number(i.price), isAvailable: i.is_available })) },
      )
    }

    // Plan 84: la carta tiene que ser de este local y estar publicada.
    if (input.menuListId && !(await cartaPublicadaDelLocal(m.id, input.menuListId, client))) {
      throw new CheckoutRechazado('carta_no_disponible', 'Este local ya no ofrece esa carta. Vuelve a abrirla.')
    }

    const pendingDestination = input.deliveryAddress === undefined && input.deliveryLat === undefined && input.deliveryLng === undefined
    if (!pendingDestination && (input.deliveryAddress === undefined || input.deliveryLat === undefined || input.deliveryLng === undefined)) {
      throw new CheckoutRechazado('destino_incompleto', 'Confirma todos los datos de entrega.')
    }
    let fee = MIN_FEE
    let tramo: { km: number | null; min: number | null } = { km: null, min: null }
    // Compatibilidad con pedidos de versiones anteriores, que ya elegían destino.
    if (!pendingDestination) {
      const radioKm = Number(m.delivery_radius_km)
      const entrega = { lat: input.deliveryLat!, lng: input.deliveryLng! }
      tramo = recorrido({ lat: Number(m.lat), lng: Number(m.lng) }, entrega)
      const dist = 6371 * Math.acos(Math.min(1, Math.max(-1,
        Math.cos(entrega.lat*Math.PI/180)*Math.cos(Number(m.lat)*Math.PI/180)*Math.cos((Number(m.lng)-entrega.lng)*Math.PI/180)
        +Math.sin(entrega.lat*Math.PI/180)*Math.sin(Number(m.lat)*Math.PI/180))))
      if (dist > radioKm) {
        throw new CheckoutRechazado('fuera_de_radio', 'La dirección de entrega está fuera del radio de este comercio.', {
          distanceKm: redondear(dist),
          maxKm: radioKm,
        })
      }
      fee = await estimarFeeDelivery({ lat: Number(m.lat), lng: Number(m.lng), delivery_radius_km: radioKm }, entrega)
    }

    const agora = await client.query<{ hora: string }>(
      `SELECT to_char(now() AT TIME ZONE $1, 'HH24:MI:SS') AS hora`,
      [BUSINESS_TIMEZONE],
    )
    const horaLocal = agora.rows[0]?.hora ?? '00:00:00'
    const ids = [...new Set(input.items.map((i) => i.itemId))]
    // Ciclo 83: lo que vende el local y a cuánto sale de la misma función que
    // la carta pública. Lo oculto en este local no se vende aunque llegue el id.
    // Plan 84: con carta, el precio es el de ESA carta (su price_override) y
    // solo vale lo que ella lleva o lo exclusivo del local. Lo demás no llega a
    // `porId` y la línea se rechaza con `linea_no_vendible`.
    let filasCarta = await cartaDelLocal(m.id, { itemIds: ids, client })
    if (input.menuListId) {
      const deLaCarta = await cartaDelLocal(m.id, { itemIds: ids, client, listId: input.menuListId })
      const enCarta = new Set(deLaCarta.map((i) => i.item_id))
      filasCarta = [
        ...deLaCarta,
        ...filasCarta.filter((i) => !enCarta.has(i.item_id) && i.list_id === null && i.owner_merchant_id === m.id),
      ]
    }
    const items: FilaItem[] = filasCarta.map((i) => ({
      id: i.item_id,
      category_id: i.category_id,
      name: i.name,
      price: i.price,
      is_available: i.is_available,
      stock: i.stock,
      prep_minutes_override: i.prep_minutes_override,
      requires_age_check: i.requires_age_check,
      sale_starts_at: i.sale_starts_at,
      sale_ends_at: i.sale_ends_at,
    }))
    const porId = new Map(items.map((i) => [i.id, i]))
    // Bloquea en orden estable ANTES de leer los saldos. La vista previa no reserva.
    if (!preview) {
      const ids = await client.query<{id:string}>('SELECT id FROM menu_promotions WHERE merchant_id=$1 ORDER BY id', [m.id])
      for (const p of ids.rows) await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[p.id])
    }
    const promos = await promosVigentes(m.id, clientId, client)
    const usos = new Map<string, number>()

    // Grupos y opciones de TODAS las líneas, en dos consultas: validar opción
    // por opción con una consulta cada una sería un N+1 en el momento más
    // caliente del servidor.
    const { rows: grupos } = await client.query<FilaGrupo>(
      `SELECT id, item_id, name, min_select, max_select FROM menu_option_groups
        WHERE item_id = ANY($1)`,
      [ids],
    )
    const { rows: opciones } = await client.query<FilaOpcion>(
      // Agotado y recargo pueden ser del local (ciclo 83).
      `SELECT o.id, o.group_id, o.name,
              COALESCE(lo.price_delta, o.price_delta) AS price_delta,
              o.is_available AND NOT COALESCE(lo.sold_out, false) AS is_available
         FROM menu_options o
         LEFT JOIN menu_option_local_overrides lo ON lo.option_id = o.id AND lo.merchant_id = $2
        WHERE o.group_id = ANY($1)`,
      [grupos.map((g) => g.id), m.id],
    )
    const opcionesPorGrupo = new Map<string, FilaOpcion[]>()
    for (const o of opciones) {
      const arr = opcionesPorGrupo.get(o.group_id) ?? []
      arr.push(o)
      opcionesPorGrupo.set(o.group_id, arr)
    }
    const grupoPorId = new Map(grupos.map((g) => [g.id, g]))
    const precioDeltaPorOpcion = new Map(opciones.map((o) => [o.id, Number(o.price_delta)]))

    // ── El carrito línea por línea ──
    interface LineaCalculada {
      itemId: string
      basePrice: number
      name: string
      quantity: number
      unitPrice: number
      deltaOptions: number
      lineTotal: number
      requiresAgeCheck: boolean
      prepOverride: number | null
      promo: PrecioAplicado['promo']
      appliedPromos: Set<string>
      note: string | null
      optionsSnapshot: Array<{ grupo: string; opcion: string; delta: number }>
      promoSnapshot: unknown
    }
    const lineas: LineaCalculada[] = []
    let prepTotal = m.default_prep_minutes

    for (const lineaInput of input.items) {
      const item = porId.get(lineaInput.itemId)
      if (!item) {
        throw new CheckoutRechazado('linea_no_vendible', 'Hay un producto que ya no está en la carta.', {
          itemId: lineaInput.itemId,
        })
      }
      if (!vendibleAhora(item.is_available, item.stock, item.sale_starts_at, item.sale_ends_at, horaLocal)) {
        throw new CheckoutRechazado('linea_no_vendible', `"${item.name}" ya no está disponible.`, {
          itemId: item.id,
        })
      }
      if (lineaInput.quantity < 1 || lineaInput.quantity > 99) {
        throw new CheckoutRechazado('linea_no_vendible', `Cantidad inválida para "${item.name}".`, {
          itemId: item.id,
        })
      }

      // Opciones: el grupo manda su mínimo y máximo, y cada opción elegida
      // tiene que existir, pertenecer al grupo y estar disponible.
      const opcionesElegidas = lineaInput.options ?? []
      const porGrupo = new Map<string, number>()
      for (const opt of opcionesElegidas) {
        const grupo = grupoPorId.get(opt.groupId)
        if (!grupo || grupo.item_id !== item.id) {
          throw new CheckoutRechazado('opcion_invalida', 'Hay una opción que no pertenece al producto.', {
            itemId: item.id,
            groupId: opt.groupId,
          })
        }
        const disponible = opcionesPorGrupo.get(opt.groupId) ?? []
        if (!disponible.some((o) => o.id === opt.optionId && o.is_available)) {
          throw new CheckoutRechazado('opcion_invalida', 'Hay una opción que ya no está disponible.', {
            itemId: item.id,
            groupId: opt.groupId,
          })
        }
        porGrupo.set(opt.groupId, (porGrupo.get(opt.groupId) ?? 0) + 1)
      }
      for (const g of grupos.filter((g) => g.item_id === item.id)) {
        const contadas = porGrupo.get(g.id) ?? 0
        if (contadas < g.min_select || contadas > g.max_select) {
          throw new CheckoutRechazado(
            'opcion_invalida',
            `"${item.name}": elegí entre ${g.min_select} y ${g.max_select} de "${g.name}".`,
            { itemId: item.id, groupId: g.id },
          )
        }
      }

      const precio = aplicarPromo(Number(item.price), item.category_id, item.id, promos)
      const deltaOptions = opcionesElegidas.reduce(
        (acum, o) => acum + (precioDeltaPorOpcion.get(o.optionId) ?? 0),
        0,
      )

      // CANTIDAD ("lleva 3, paga 2") no toca el unitario: ajusta las unidades
      // que se cobran según cuántas se lleven.
      let unidadesPagadas = lineaInput.quantity
      if (precio.promo?.kind === 'CANTIDAD' && precio.promo.buyQty && precio.promo.payQty) {
        const { buyQty, payQty } = precio.promo
        unidadesPagadas = lineaInput.quantity - Math.floor(lineaInput.quantity / buyQty) * (buyQty - payQty)
      }
      const lineTotal = redondear((precio.unitPrice + deltaOptions) * unidadesPagadas)

      lineas.push({
        itemId: item.id,
        basePrice: Number(item.price),
        name: item.name,
        quantity: lineaInput.quantity,
        unitPrice: precio.unitPrice,
        deltaOptions,
        lineTotal,
        requiresAgeCheck: item.requires_age_check,
        prepOverride: item.prep_minutes_override,
        promo: precio.promo,
        appliedPromos: precio.promo ? new Set([precio.promo.id]) : new Set(),
        note: lineaInput.note?.trim() || null,
        optionsSnapshot: opcionesElegidas.map((o) => {
          const grupo = grupoPorId.get(o.groupId)!
          const opt = opcionesPorGrupo.get(o.groupId)!.find((x) => x.id === o.optionId)!
          return { grupo: grupo.name, opcion: opt.name, delta: Number(opt.price_delta) }
        }),
        promoSnapshot: precio.promo
          ? { id: precio.promo.id, name: precio.promo.name, kind: precio.promo.kind, discount: redondear((Number(item.price) - precio.unitPrice) * lineaInput.quantity) }
          : null,
      })

      if (item.prep_minutes_override && item.prep_minutes_override > prepTotal) {
        prepTotal = item.prep_minutes_override
      }
    }

    for (const promo of promos.filter(p=>p.scope!=='PEDIDO')) {
      const afectadas=lineas.filter(l=>l.promo?.id===promo.id)
      if (!afectadas.length) continue
      if (promo.redemptionMode !== 'APPLICATIONS') {
        // También las antiguas dejan de gastar cupos sin descuento efectivo.
        if (afectadas.some(l=>l.lineTotal < redondear((l.basePrice+l.deltaOptions)*l.quantity))) usos.set(promo.id,1)
        else for (const l of afectadas) l.appliedPromos.clear()
        continue
      }
      const result=limitarPromocion(afectadas.map(l=>({itemId:l.itemId,quantity:l.quantity,base:l.basePrice,discounted:l.unitPrice,options:l.deltaOptions})),promo)
      if (result.uses) usos.set(promo.id,result.uses)
      afectadas.forEach((l,i)=>{
        l.unitPrice=l.basePrice
        l.lineTotal=result.totals[i]
        const discount=redondear((l.basePrice+l.deltaOptions)*l.quantity-l.lineTotal)
        l.promoSnapshot=discount>0 ? {id:promo.id,name:promo.name,kind:promo.kind,discount,basePrice:l.basePrice,limited:true} : null
        if (discount<=0) l.appliedPromos.clear()
      })
    }

    // Promociones de PEDIDO: cuelgan del total del carrito, no de un producto.
    // Se aplica la que más le conviene al cliente y que cumpla el mínimo.
    const subtotal = redondear(lineas.reduce((a, l) => a + l.lineTotal, 0))
    const pedidoPromos = promos
      .filter((p) => (p.redemptionMode !== 'APPLICATIONS' || saldoPromocion(p)>0) && p.scope === 'PEDIDO' && (p.minOrder === null || subtotal >= p.minOrder))
      .filter((p): p is PromoVigente => p.kind !== 'CANTIDAD')
    let descuentoPedido = 0
    let promoPedido: PromoVigente | null = null
    for (const p of pedidoPromos) {
      let candidato = 0
      if (p.kind === 'PORCENTAJE' && p.value !== null) candidato = subtotal * (p.value / 100)
      else if (p.kind === 'MONTO' && p.value !== null) candidato = p.value
      else if (p.kind === 'PRECIO_FIJO' && p.value !== null) candidato = Math.max(0, subtotal - p.value)
      if (candidato > descuentoPedido) {
        descuentoPedido = candidato
        promoPedido = p
      }
    }
    // El tope se le pone al DESCUENTO, no al resultado. Antes se recortaba el
    // total a S/0.10 y el descuento se guardaba entero, así que una promoción
    // mayor que el carrito dejaba `merchant_charges` sin cuadrar:
    // `items_subtotal − discount_amount ≠ charged_amount`, y esa tabla es la
    // fuente de verdad de lo cobrado y es inmutable por diseño.
    const descuentoAplicado = redondear(
      Math.min(descuentoPedido, Math.max(0, subtotal - MINIMO_COBRABLE)),
    )
    const totalProducto = redondear(subtotal - descuentoAplicado)
    if (promoPedido && descuentoAplicado>0) usos.set(promoPedido.id,1)
    else promoPedido=null

    const cargo = cargoConPasarela(totalProducto, m.payment_mode !== 'QR_MANUAL')
    const cfg = configTarifa(m.payment_mode)
    const mostrado = (n: number) => cfg ? redondear(n / (1 - cfg.rate)) : n
    const lineTotals = lineas.map(linea => redondear(
      redondear(mostrado(linea.unitPrice) + linea.optionsSnapshot.reduce((a, o) => a + mostrado(o.delta), 0)) * linea.quantity,
    ))
    const comida = redondear(lineTotals.reduce((sum, total) => sum + total, 0))
    // Incluye promociones por cantidad y pedido; el resto es redondeo.
    const diferenciaBase = redondear(lineas.reduce((sum, l) => sum + (l.unitPrice + l.deltaOptions) * l.quantity, 0) - totalProducto)
    const descuento = diferenciaBase > 0 ? Math.min(comida, mostrado(diferenciaBase)) : 0
    const resumen: CheckoutPreview = { comida, descuento, comision: redondear(cargo.total - comida + descuento), total: cargo.total, serviceFee: cfg, lineTotals,
      promotionApplications: promos.filter(p=>p.redemptionMode==='APPLICATIONS' && usos.has(p.id)).map(p=>({name:p.name,uses:usos.get(p.id)!,maxPerOrder:p.maxPerOrder??null,maxPerCustomer:p.maxPerCustomer??null})),
    }
    if (preview) return resumen
    if (input.expectedFoodTotal !== undefined && redondear(input.expectedFoodTotal) !== cargo.total) {
      throw new CheckoutRechazado('total_changed', 'El total cambió. Revisa el resumen antes de pagar.', { preview: resumen })
    }

    const orderId = randomUUID()

    // `payment_status` nace en 'pending', no en 'paid': el cobro ocurre DESPUÉS,
    // en `POST /payments/checkout` (Mercado Pago), que es quien lo pasa a
    // 'paid'. Nacer pagado hacía que ese checkout respondiera 409 "La orden ya
    // fue pagada" y ningún pedido de comercio llegara nunca a cobrarse.
    // El efectivo también nace 'pending': se cobra en mano al entregar.
    // Ciclo 63 — pedido rápido. Un comercio sin cocina no tiene nada que
    // preparar: el producto se baja de la estantería. Hacer esperar la
    // preparación antes de siquiera buscar repartidor le suma al cliente dos
    // tramos en serie donde alcanza con uno, así que el pedido nace publicado
    // y el comercio embolsa mientras la flota ya lo está mirando.
    //
    // `merchant_orders` nace en PREPARING igual en los dos casos: el comercio
    // confirma que tiene el producto y lo embolsa; lo que cambia es cuándo.
    const estadoInicial = !pendingDestination && m.immediate_dispatch ? 'PENDING_ASSIGNMENT' : 'PREPARING'

    await client.query(
      `INSERT INTO orders (id, client_id, order_kind, merchant_id, status,
         item_description, pickup_address, pickup_lat, pickup_lng,
         delivery_address, delivery_lat, delivery_lng,
         delivery_fee, payment_method, payment_status, route_km, route_min, published_at, menu_list_id, courier_delivery_pending)
       VALUES ($1,$2,'MERCHANT',$3,$13,$4,$5,$6,$7,$8,$9,$10,$11,$12,'pending',$14,$15, now(), $16, $17)`,
      [
        orderId,
        clientId,
        m.id,
        resumenCarrito(lineas),
        m.address,
        Number(m.lat),
        Number(m.lng),
        input.deliveryAddress ?? null,
        input.deliveryLat ?? null,
        input.deliveryLng ?? null,
        fee,
        input.paymentMethod,
        estadoInicial,
        tramo.km,
        tramo.min,
        input.menuListId ?? (await cartaDelPedido(client, m.id, ids)),
        pendingDestination,
      ],
    )

    await client.query(
      `INSERT INTO merchant_orders (order_id, merchant_id, status, prep_minutes, ready_eta_at)
       VALUES ($1,$2,'PREPARING',$3::smallint, now() + make_interval(mins => $4))`,
      [orderId, m.id, prepTotal, prepTotal],
    )

    for (const l of lineas) {
      await client.query(
        `INSERT INTO merchant_order_items
           (order_id, menu_item_id, name_snapshot, unit_price_snapshot, quantity,
            options_snapshot, promo_snapshot, line_total, requires_age_check, note)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          orderId,
          l.itemId,
          l.name,
          l.unitPrice,
          l.quantity,
          JSON.stringify(l.optionsSnapshot),
          JSON.stringify(l.promoSnapshot),
          l.lineTotal,
          l.requiresAgeCheck,
          l.note,
        ],
      )
    }

    // Los cupos se queman al final, cuando ya se sabe qué promos van: si algo
    // falló antes, la transacción entera se va con el ROLLBACK.
    const usadas = new Set<string>()
    for (const l of lineas) {
      for (const promoId of l.appliedPromos) {
        if (usadas.has(promoId)) continue
        usadas.add(promoId)
        const promo = promos.find((p) => p.id === promoId)!
        await bloquearYCanjearPromo(client, promo, orderId, usos.get(promo.id) ?? 1)
      }
    }
    if (promoPedido) {
      await bloquearYCanjearPromo(client, promoPedido, orderId)
    }

    // Plan 92: con una promo de cupo limitado, el cupo se reserva solo
    // `PROMO_PAY_MINUTES`. Si no se paga a tiempo, `barrerPromosVencidas` la
    // quita y el cupo vuelve. Las promos sin tope no se reservan: no le quitan
    // nada a nadie.
    const conCupo =
      [...usadas].some((id) => promos.find((p) => p.id === id)?.maxRedemptions != null || promos.find((p) => p.id === id)?.maxPerCustomer != null) ||
      (promoPedido?.maxRedemptions != null || promoPedido?.maxPerCustomer != null)
    if (conCupo) {
      await client.query(
        `UPDATE orders SET promo_pay_deadline = now() + make_interval(mins => $2) WHERE id = $1`,
        [orderId, PROMO_PAY_MINUTES],
      )
    }

    // `payments` es la TARIFA DE REPARTO, igual que en un mandado: se cobra en
    // la puerta y por eso acá solo se registra. La comida no entra en esta fila.
    const tarifa = priceOrder(fee)
    const payment = await client.query<{ id: string }>(
      `INSERT INTO payments (order_id, total_amount, platform_commission, driver_earnings)
       VALUES ($1,$2,$3,$4) RETURNING id`,
      [orderId, tarifa.totalAmount, tarifa.platformCommission, tarifa.driverEarnings],
    )

    // Y `merchant_charges` es la COMIDA: lo que sí se cobra en la app, con el
    // split que lleva el dinero directo a la cuenta del comercio. Nace sin
    // `provider_ref` porque todavía no existe ningún pago; lo rellena la
    // confirmación del pago de Mercado Pago (respuesta, webhook o conciliación).
    const comisionComida = redondear(totalProducto * Number(m.commission_rate))
    // Ciclo 92: Mercado Pago descuenta su comisión de la cuenta del comercio, así
    // que al cliente se le cobra la comida MÁS esa comisión y al comercio le llega
    // su precio completo. El QR manual no pasa por pasarela: no lleva tarifa.
    // `charged_amount` es lo que paga el cliente (todo lo que lo lee —el cobro, el
    // reembolso, la conciliación— sigue funcionando) y la cuenta cuadra con
    // items_subtotal − discount_amount + gateway_fee = charged_amount.
    await client.query(
      `INSERT INTO merchant_charges
         (order_id, items_subtotal, discount_amount, gateway_fee, charged_amount,
          commission, paid_to_merchant, method, provider, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'PENDING')`,
      [
        orderId,
        subtotal,
        descuentoAplicado,
        cargo.fee,
        cargo.total,
        comisionComida,
        redondear(totalProducto - comisionComida),
        input.paymentMethod,
        // Ciclo 81: QR_MANUAL lo confirma el comercio; MERCADOPAGO, la pasarela.
        m.payment_mode === 'QR_MANUAL' ? 'QR_MANUAL' : 'MERCADOPAGO',
      ],
    )

    const { rows: ordenFinal } = await client.query<DbOrder>(
      `SELECT * FROM orders WHERE id = $1`,
      [orderId],
    )

    // Acá NO se avisa a nadie. La cocina se entera cuando el pago está
    // confirmado, y de eso se encarga `anunciarPedidoPagado` desde el webhook.
    //
    // Regla de negocio: un comercio no recibe pedidos sin pagar. Avisar al
    // crearlos llenaba el tablero de pedidos fantasma —comida que se empieza a
    // preparar y que una tarjeta rechazada deja sin pagar— y era el problema
    // que el ciclo 45 dejó abierto.

    return {
      order: ordenFinal[0],
      paymentId: payment.rows[0]?.id,
      itemsTotal: subtotal,
      promoDiscount: descuentoAplicado,
      deliveryFee: fee,
      /** Lo que se cobra ahora: la comida más la tarifa de servicio (ciclo 92). */
      foodTotal: cargo.total,
      /** La parte de `foodTotal` que cubre la comisión de la pasarela. */
      serviceFee: cargo.fee,
      totalAmount: redondear(cargo.total + fee),
    }
  })
}

/**
 * El pago se confirmó: recién ahora el pedido existe para la cocina.
 *
 * Lo llama el cobro de Mercado Pago al pasar el pedido a `paid`. Es idempotente
 * hacia afuera —el webhook descarta los eventos repetidos antes de llegar acá—
 * y ninguno de sus fallos puede tumbar la confirmación del pago, por eso todo
 * va con `catch`.
 */
export async function anunciarPedidoPagado(orderId: string): Promise<void> {
  const fila = await queryOne<{
    merchant_id: string
    merchant_name: string
    client_id: string
    lineas: string | null
    sin_cocina: boolean
    espera_destino: boolean
  }>(
    `SELECT o.merchant_id, m.name AS merchant_name, o.client_id,
            m.immediate_dispatch AS sin_cocina, o.courier_delivery_pending AS espera_destino,
            (SELECT string_agg(i.quantity || 'x ' || i.name_snapshot, ', ' ORDER BY i.name_snapshot)
               FROM merchant_order_items i WHERE i.order_id = o.id) AS lineas
       FROM orders o
       JOIN merchants m ON m.id = o.merchant_id
      WHERE o.id = $1 AND o.order_kind = 'MERCHANT'`,
    [orderId],
  )
  if (!fila) return

  // Plan 93 — pedido rápido. Un comercio sin cocina no prepara nada: el producto
  // se baja del estante. Sin esto, el cliente de una farmacia esperaba a que
  // alguien tocara "Listo" en el panel para recién poder poner su dirección: la
  // espera en serie que el ciclo 63 quiso quitar y que el checkout sin destino
  // (2026-11-11) devolvió. Solo aplica al pedido que todavía espera destino; el
  // de antes, con destino, ya salía a la flota al crearse.
  const rapido = QUICK_ORDER_AUTO_READY && fila.sin_cocina && fila.espera_destino
  const listoAhora = rapido
    ? await query<{ order_id: string }>(
        `UPDATE merchant_orders
            SET status = 'READY', ready_at = now(), ready_auto = true
          WHERE order_id = $1 AND status = 'PREPARING'
          RETURNING order_id`,
        [orderId],
      )
    : []

  // Ciclo 82: si el local está emparejado con una sede de Comandas, la comanda
  // sale sola por sus impresoras. Va a una cola y no se espera: si Comandas
  // está caído, este aviso (que corre dentro del cobro) no puede fallar. Import
  // diferido para no cargar la integración en cada arranque de este módulo.
  import('./comandas')
    .then((c) => c.encolarComanda(orderId))
    .catch((err) => console.error('[Comandas] encolar:', err))

  getIo().to(`merchant:${fila.merchant_id}`).emit('merchant:order:new', {
    orderId,
    merchantId: fila.merchant_id,
    createdAt: new Date().toISOString(),
  })

  if (listoAhora.length > 0) {
    // Mismo aviso que cuando el local marca LISTO: el cliente pasa directo a
    // confirmar la dirección y elegir repartidor.
    avisarPedidoListo(fila.merchant_id, orderId, {
      clienteId: fila.client_id,
      orderStatus: 'PREPARING',
      deliveryPending: true,
      rapido: true,
    })
  } else {
    notifyUser(
      fila.client_id,
      'Pedido en preparación',
      `${fila.merchant_name} recibió tu pedido. Te avisamos cuando esté listo.`,
      { type: 'merchant_order_created', orderId },
    ).catch(() => {})
  }

  avisarAlComercio(
    fila.merchant_id,
    fila.merchant_name,
    orderId,
    fila.lineas ?? 'tu pedido',
    listoAhora.length > 0,
  ).catch(() => {})
}

/** Avisa a los miembros del comercio según la cascada on_call → OWNER → admin. */
async function avisarAlComercio(
  merchantId: string,
  merchantName: string,
  orderId: string,
  resumen: string,
  /** Plan 93: ya está LISTO solo; el local solo tiene que embolsarlo. */
  rapido = false,
): Promise<void> {
  const rows = await query<{ user_id: string }>(
    `SELECT user_id FROM merchant_users WHERE merchant_id = $1 AND is_on_call = true
     UNION
     SELECT user_id FROM merchant_users WHERE merchant_id = $1 AND merchant_role = 'OWNER'`,
    [merchantId],
  )
  const destinatarios = [...new Set(rows.map((r) => r.user_id))]
  if (destinatarios.length > 0) {
    await notifyUsers(
      destinatarios,
      rapido ? 'Pedido pagado: embólsalo' : 'Nuevo pedido',
      rapido ? `${resumen}. El repartidor pasará a recogerlo.` : `${merchantName} · ${resumen}`,
      { type: 'merchant_new_order', orderId },
    )
  }
}

// ============================================================
// EL TABLERO DE LA COCINA
// ============================================================

export interface FilaTablero {
  order_id: string
  status: string
  prep_minutes: number
  ready_eta_at: Date
  ready_at: Date | null
  picked_up_at: Date | null
  merchant_note: string | null
  pickup_code_hash: string | null
  pickup_code_expires_at: Date | null
  pickup_code_verified_at: Date | null
  created_at: Date
  lineas: string
  requiere_edad: boolean
  order_status: string
  repartidor_nombre: string | null
  repartidor_placa: string | null
  /** Plan 93: pedido rápido, quedó LISTO solo al pagarse (no hubo cocina). */
  ready_auto: boolean
}

/**
 * El tablero del panel. Los vivos (PREPARING y READY) siempre; los cerrados,
 * los últimos diez, para que la pantalla no se llene de historia.
 *
 * Sin PII del cliente: la cocina no necesita saber quién pidió ni dónde vive.
 * Solo las líneas, el tiempo prometido y quién viene a recoger, que se
 * identifica con el código de su app.
 */
export async function tableroMerchant(merchantId: string): Promise<FilaTablero[]> {
  return query<FilaTablero>(
    `SELECT mo.order_id, mo.status, mo.prep_minutes, mo.ready_eta_at, mo.ready_at, mo.ready_auto,
            mo.picked_up_at, mo.merchant_note, mo.pickup_code_hash,
            mo.pickup_code_expires_at, mo.pickup_code_verified_at, mo.created_at,
            (SELECT string_agg(i.quantity || 'x ' || i.name_snapshot, ', ' ORDER BY i.name_snapshot)
               FROM merchant_order_items i WHERE i.order_id = mo.order_id) AS lineas,
            EXISTS (
              SELECT 1 FROM merchant_order_items i
               WHERE i.order_id = mo.order_id AND i.requires_age_check = true
            ) AS requiere_edad,
            o.status AS order_status,
            -- A quién entregarle la comida: nombre de pila y placa, lo que el
            -- local necesita para reconocerlo en la puerta. Nada más.
            u.first_name AS repartidor_nombre, u.vehicle_plate AS repartidor_placa
       FROM merchant_orders mo
       JOIN orders o ON o.id = mo.order_id
       LEFT JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
       LEFT JOIN users u ON u.id = d.driver_id
      WHERE mo.merchant_id = $1
        -- Un pedido sin pagar no está en el tablero. Es la misma regla que el
        -- aviso: la cocina no ve nada que no esté cobrado.
        AND o.payment_status = 'paid'
        AND (mo.status IN ('PREPARING','READY')
             OR mo.created_at > now() - interval '24 hours')
      ORDER BY mo.created_at DESC
      LIMIT 100`,
    [merchantId],
  )
}

/**
 * El código de recojo: 6 dígitos, solo su hash en la base, devuelto una vez.
 */
export async function guardarCodigoRecojo(
  client: PoolClient,
  orderId: string,
  pickupCode: string,
): Promise<void> {
  await client.query(
    `UPDATE merchant_orders
        SET pickup_code_hash = $2,
            pickup_code_expires_at = now() + make_interval(mins => $3),
            pickup_code_verified_at = NULL
      WHERE order_id = $1`,
    [orderId, hashDeliveryCode(orderId, pickupCode), DELIVERY_CODE_TTL_MINUTES],
  )
}

export interface CodigoRecojoResult {
  ok: boolean
  pickupCode?: string
  expiresAt?: Date
  error?: 'no_encontrado' | 'no_es_tuyo' | 'mal_estado' | 'ya_recogido'
}

/**
 * El repartidor asignado pide su código de recojo (decisión del 2026-10-23).
 *
 * Antes lo generaba el panel al marcar LISTO y el repartidor lo tecleaba, pero
 * la app del repartidor nunca tuvo dónde: un pedido de comida no se podía
 * recoger. Ahora va al revés, como el código de entrega: el repartidor lo
 * muestra en su app y el local lo ingresa. Así el local comprueba que quien se
 * lleva la comida es el repartidor asignado, y con eso cierra la venta.
 *
 * Regenerar invalida el anterior: solo se guarda el hash.
 */
export async function generarCodigoRecojo(orderId: string, driverId: string): Promise<CodigoRecojoResult> {
  const fila = await queryOne<{ order_status: string; mo_status: string | null; driver_id: string | null; verificado: boolean }>(
    `SELECT o.status AS order_status, mo.status AS mo_status, d.driver_id,
            (mo.pickup_code_verified_at IS NOT NULL) AS verificado
       FROM orders o
       LEFT JOIN merchant_orders mo ON mo.order_id = o.id
       LEFT JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
      WHERE o.id = $1 AND o.order_kind = 'MERCHANT'`,
    [orderId],
  )
  if (!fila || !fila.mo_status) return { ok: false, error: 'no_encontrado' }
  if (fila.driver_id !== driverId) return { ok: false, error: 'no_es_tuyo' }
  if (fila.verificado) return { ok: false, error: 'ya_recogido' }
  // Con despacho inmediato el repartidor puede llegar mientras embolsan: el
  // código sirve desde que se le asigna hasta que se lo entregan.
  if (fila.order_status !== 'ASSIGNED' || !['PREPARING', 'READY'].includes(fila.mo_status)) {
    return { ok: false, error: 'mal_estado' }
  }

  const code = generateDeliveryCode()
  const vence = await withTransaction(async (client) => {
    await guardarCodigoRecojo(client, orderId, code)
    const { rows } = await client.query<{ pickup_code_expires_at: Date }>(
      `SELECT pickup_code_expires_at FROM merchant_orders WHERE order_id = $1`,
      [orderId],
    )
    return rows[0]?.pickup_code_expires_at
  })
  return { ok: true, pickupCode: code, expiresAt: vence }
}

/**
 * Marcar un pedido LISTO.
 *
 * El pedido pasa a `PENDING_ASSIGNMENT` con `published_at = now()`: el barrido lo anuncia a la
 * flota en su siguiente pasada. No hay ventana de gracia acá — la comida ya
 * está lista, esperar 30 segundos más no le hace bien a nadie.
 */
export async function marcarListo(
  merchantId: string,
  orderId: string,
  reportedBy: string,
): Promise<{ ok: boolean; error?: 'no_encontrado' | 'mal_estado' }> {
  return withTransaction<
    { ok: false; error: 'no_encontrado' | 'mal_estado' } |
    { ok: true; clienteId: string; orderStatus: string; deliveryPending: boolean }
  >(async (client) => {
    await client.query('SELECT id FROM orders WHERE id=$1 FOR UPDATE', [orderId])
    const { rows } = await client.query<{ status: string }>(
      `SELECT mo.status FROM merchant_orders mo
        WHERE mo.order_id = $1 AND mo.merchant_id = $2 FOR UPDATE`,
      [orderId, merchantId],
    )
    const mo = rows[0]
    if (!mo) return { ok: false, error: 'no_encontrado' }
    if (mo.status !== 'PREPARING') return { ok: false, error: 'mal_estado' }

    // El código de recojo ya no nace acá: lo pide el repartidor asignado.
    await client.query(
      `UPDATE merchant_orders
          SET status = 'READY', ready_at = now(), merchant_note = NULL
        WHERE order_id = $1 AND merchant_id = $2`,
      [orderId, merchantId],
    )

    // A la bolsa: el barrido hace el `order:new` + push. El bien de la cocina
    // ya no cuelga de esta transacción — el emit va después del commit.
    //
    // Ciclo 63: con despacho inmediato el pedido ya salió a la flota al
    // confirmarse, así que acá solo queda registrar que está listo. Filtrar por
    // `status = 'PREPARING'` dejaba a esos comercios sin poder marcar listo su
    // propio pedido: el UPDATE no tocaba ninguna fila y reventaba con
    // "El pedido ya no está en preparación".
    // `ASSIGNED` entra a propósito: con despacho inmediato el pedido sale a la
    // flota al confirmarse, así que puede tener repartidor elegido ANTES de que
    // el comercio termine de embolsar. Ese es justamente el tiempo que se gana,
    // y marcar listo tiene que seguir funcionando ahí.
    //
    // El CASE lee el valor viejo de `status`: solo el que venía de PREPARING
    // sale a la bolsa. A los demás no se les toca el estado.
    const { rows: orden } = await client.query<{ client_id: string; status: string; courier_delivery_pending: boolean }>(
      `UPDATE orders
          SET status = CASE WHEN status = 'PREPARING' AND NOT courier_delivery_pending THEN 'PENDING_ASSIGNMENT' ELSE status END,
              published_at = CASE WHEN status = 'PREPARING' AND NOT courier_delivery_pending THEN now() ELSE published_at END,
              announced_at = CASE WHEN status = 'PREPARING' THEN NULL ELSE announced_at END
        WHERE id = $1 AND status IN ('PREPARING', 'PENDING_ASSIGNMENT', 'ASSIGNED')
        RETURNING client_id, status, courier_delivery_pending`,
      [orderId],
    )
    if (orden.length === 0) {
      // Ya tiene repartidor asignado, se canceló, o avanzó más allá. Marcar
      // listo ahí no significa nada.
      throw new CheckoutRechazado('mal_estado', 'El pedido ya no admite marcarse listo.')
    }

    return { ok: true, clienteId: orden[0].client_id, orderStatus: orden[0].status, deliveryPending: orden[0].courier_delivery_pending }
  }).then((r) => {
    if (!r.ok) return r
    avisarPedidoListo(merchantId, orderId, r)
    return { ok: true, clienteId: r.clienteId }
  })
}

/**
 * Los avisos de "pedido listo": al panel del local, a la room del pedido y al
 * cliente por push. Los usa el botón LISTO del local y, desde el plan 93, el
 * pedido rápido que se pone LISTO solo al pagarse.
 */
function avisarPedidoListo(
  merchantId: string,
  orderId: string,
  datos: { clienteId: string; orderStatus: string; deliveryPending: boolean; rapido?: boolean },
): void {
  const { clienteId, orderStatus, deliveryPending, rapido } = datos
  getIo().to(`merchant:${merchantId}`).emit('merchant:order:state', {
    orderId,
    merchantId,
    status: 'READY',
    timestamp: new Date().toISOString(),
  })
  getIo().to(`order:${orderId}`).emit('order:status', { orderId, status: orderStatus, courierReady: true, timestamp: new Date().toISOString() })
  notifyUser(
    clienteId,
    rapido ? 'Pago confirmado' : 'Tu pedido está listo',
    deliveryPending ? 'Confirma la dirección de entrega en el mapa y elige repartidor.' : 'Elige un repartidor para que recoja tu pedido.',
    { type: 'courier_ready', orderId, deliveryPending },
  ).catch(() => {})
}

/**
 * La válvula: el local no puede cumplir.
 *
 * `SIN_STOCK` y `OTRO` dejan el pedido en FAILED (si todavía no estaba listo)
 * y cancelan el pedido con motivo `INCIDENTE_LOCAL`, que NO cuenta como
 * demanda perdida en el DW: no faltó quien lo llevara, faltó quien lo hiciera.
 * `CIERRE_IMPREVISTO` además apaga el local: si se fue la luz, el siguiente
 * cliente no debe caer en el mismo hoyo diez segundos después.
 */
export async function reportarIncidente(
  merchantId: string,
  orderId: string,
  kind: 'SIN_STOCK' | 'CIERRE_IMPREVISTO' | 'OTRO',
  notes: string | null,
  reportedBy: string,
): Promise<{ ok: boolean; error?: 'no_encontrado' | 'mal_estado' }> {
  const resultado = await withTransaction(async (client) => {
    const { rows } = await client.query<{ status: string; client_id: string; payment_status: string | null }>(
      `SELECT mo.status, o.client_id, o.payment_status
         FROM merchant_orders mo
         JOIN orders o ON o.id = mo.order_id
        WHERE mo.order_id = $1 AND mo.merchant_id = $2 FOR UPDATE`,
      [orderId, merchantId],
    )
    const mo = rows[0]
    if (!mo) return { error: 'no_encontrado' as const }
    if (!['PREPARING', 'READY'].includes(mo.status)) return { error: 'mal_estado' as const }

    await client.query(
      `INSERT INTO merchant_incidents (order_id, merchant_id, kind, notes, reported_by)
       VALUES ($1,$2,$3,$4,$5)`,
      [orderId, merchantId, kind, notes, reportedBy],
    )

    // El CHECK `no_falla_tras_listo` prohíbe FAILED después de READY: lo que
    // ya se declaró listo se cancela, no falla.
    const estadoCocina = mo.status === 'PREPARING' ? 'FAILED' : 'CANCELLED'
    await client.query(
      `UPDATE merchant_orders SET status = $2 WHERE order_id = $1`,
      [orderId, estadoCocina],
    )

    await client.query(
      `UPDATE orders SET status = 'CANCELLED', cancel_reason_code = 'INCIDENTE_LOCAL', cancel_notes = $2
        WHERE id = $1`,
      [orderId, notes],
    )

    if (kind === 'CIERRE_IMPREVISTO') {
      await client.query(`UPDATE merchants SET is_open = false WHERE id = $1`, [merchantId])
    }

    return { clienteId: mo.client_id, pagado: mo.payment_status === 'paid' }
  })

  if (!resultado || 'error' in resultado) {
    return { ok: false, error: resultado?.error ?? 'no_encontrado' }
  }
  const { clienteId, pagado } = resultado

  getIo().to(`merchant:${merchantId}`).emit('merchant:order:state', {
    orderId,
    merchantId,
    status: 'CANCELLED',
    timestamp: new Date().toISOString(),
  })
  getIo().to(`order:${orderId}`).emit('order:cancelled', { orderId, reason: 'INCIDENTE_LOCAL' })
  getIo().to(`order:${orderId}`).emit('order:deleted', { orderId })
  getIo().to(DRIVERS_ROOM).emit('order:deleted', { orderId })
  await borrarPedido(orderId)

  // Ciclo 81: lo pagado se devuelve entero y solo, desde la cuenta del comercio
  // que lo cobró. Antes el pedido se cancelaba y el dinero se quedaba.
  let reembolsado = false
  if (pagado) {
    const r = await reembolsarComida({
      orderId,
      kind: 'TOTAL',
      reason: 'INCIDENTE_LOCAL',
      notes: `Incidente del local (${kind})${notes ? `: ${notes}` : ''}`,
      fault: 'MERCHANT',
      requestedBy: reportedBy,
    }).catch((err) => {
      console.error('[merchantOrders] reembolso del incidente:', err)
      return null
    })
    reembolsado = !!r?.ok && r.reembolso.status !== 'FAILED'
  }
  notifyUser(
    clienteId,
    'No pudimos completar tu pedido',
    reembolsado
      ? 'El local reportó un inconveniente y canceló tu pedido. Ya te estamos devolviendo lo que pagaste.'
      : 'El local reportó un inconveniente y canceló tu pedido. Ponte en contacto con nosotros.',
    { type: 'merchant_order_failed', orderId },
  ).catch(() => {})

  return { ok: true }
}

async function borrarPedido(orderId: string): Promise<void> {
  await borrarPedidoSiNoTieneDinero(orderId)
}

/**
 * El local ingresa el código que le muestra el repartidor y le entrega la
 * comida: con eso termina la venta del lado del local.
 *
 * Mismo patrón que la entrega (ciclo 35): solo el hash en la base, y la
 * coincidencia se compara contra `orderId:código`. Verificado, el pedido sale
 * del tablero (`PICKED_UP`) y el repartidor ya puede marcar que lo recogió.
 */
export async function verificarCodigoRecojo(
  orderId: string,
  merchantId: string,
  code: string,
): Promise<{ ok: boolean; error?: 'no_encontrado' | 'sin_codigo' | 'vencido' | 'incorrecto' | 'mal_estado' }> {
  // `vigente` lo calcula la base y no TypeScript: el vencimiento lo escribió
  // Postgres con `now() + interval`, y compararlo contra el reloj del proceso
  // mete un segundo reloj en la decisión. Con la API y la base en máquinas
  // distintas, el código se caería antes de tiempo o valdría de más.
  const mo = await queryOne<{
    pickup_code_hash: string | null
    tiene_vencimiento: boolean
    vigente: boolean
    pickup_code_verified_at: Date | null
    status: string
    order_status: string
  }>(
    `SELECT mo.pickup_code_hash,
            (mo.pickup_code_expires_at IS NOT NULL) AS tiene_vencimiento,
            (mo.pickup_code_expires_at > now())     AS vigente,
            mo.pickup_code_verified_at, mo.status, o.status AS order_status
       FROM merchant_orders mo
       JOIN orders o ON o.id = mo.order_id
      WHERE mo.order_id = $1 AND mo.merchant_id = $2`,
    [orderId, merchantId],
  )
  if (!mo) return { ok: false, error: 'no_encontrado' }
  if (mo.order_status !== 'ASSIGNED' || !['PREPARING', 'READY'].includes(mo.status)) {
    return { ok: false, error: 'mal_estado' }
  }
  if (!mo.pickup_code_hash || !mo.tiene_vencimiento) return { ok: false, error: 'sin_codigo' }
  if (!mo.vigente) return { ok: false, error: 'vencido' }
  if (mo.pickup_code_verified_at) return { ok: false, error: 'vencido' }
  if (mo.pickup_code_hash !== hashDeliveryCode(orderId, code)) return { ok: false, error: 'incorrecto' }

  // La verificación ES el recojo: el local le dio la comida al repartidor. El
  // pedido pasa a PICKED_UP acá mismo (lo que antes hacía el repartidor con
  // "Llegué al punto de recojo"), y a él le queda solo salir "en camino".
  const clienteId = await withTransaction(async (client) => {
    await client.query(
      `UPDATE merchant_orders
          SET pickup_code_verified_at = now(), status = 'PICKED_UP', picked_up_at = now(),
              ready_at = COALESCE(ready_at, now())
        WHERE order_id = $1`,
      [orderId],
    )
    const { rows } = await client.query<{ client_id: string }>(
      `UPDATE orders SET status = 'PICKED_UP' WHERE id = $1 AND status = 'ASSIGNED' RETURNING client_id`,
      [orderId],
    )
    await client.query(
      `UPDATE deliveries SET status = 'ARRIVED_TO_PICKUP', arrived_at = COALESCE(arrived_at, now())
        WHERE order_id = $1 AND released_at IS NULL`,
      [orderId],
    )
    return rows[0]?.client_id ?? null
  })
  getIo().to(`order:${orderId}`).emit('order:status', {
    orderId,
    status: 'ARRIVED_TO_PICKUP',
    timestamp: new Date().toISOString(),
  })
  if (clienteId) {
    notifyUser(clienteId, 'Tu repartidor ya tiene tu pedido', 'El local se lo entregó. En breve sale hacia tu puerta.', {
      type: 'status_change',
      orderId,
      orderKind: 'MERCHANT',
    }).catch(() => {})
  }
  getIo().to(`merchant:${merchantId}`).emit('merchant:order:state', {
    orderId,
    merchantId,
    status: 'PICKED_UP',
    timestamp: new Date().toISOString(),
  })
  return { ok: true }
}

/**
 * Pedido recogido: lo marca la ruta de delivery-status al pasar a PICKED_UP.
 * Normalmente ya lo marcó el local al verificar el código; no pisa la hora.
 */
export async function marcarRecogido(orderId: string): Promise<void> {
  await query(
    `UPDATE merchant_orders SET status = 'PICKED_UP', picked_up_at = COALESCE(picked_up_at, now())
      WHERE order_id = $1`,
    [orderId],
  )
}
