import { query } from '../db'
import type { PoolClient } from 'pg'

// ============================================================
// MANDADITOS SAC - Qué precio tiene de verdad un producto (ciclo 44)
// ============================================================
// El precio de lista está en `menu_items.price`, pero lo que se cobra puede ser
// otro si hay una promoción vigente. **Ese cálculo lo hace el backend, siempre**:
// el móvil manda `{itemId, cantidad, opciones[]}` y nunca importes. Un carrito
// que manda precios es un carrito que un cliente modificado cobra a S/0.10.
//
// Las promociones las pone el comercio y las cubre el comercio. La plataforma
// no tiene instrumento de descuento propio ni debe tenerlo: un "te damos S/5
// para tu próximo pedido" es valor almacenado a favor de un usuario, y eso es
// dinero electrónico con la SBS de por medio.

export type PromoKind = 'PORCENTAJE' | 'MONTO' | 'PRECIO_FIJO' | 'CANTIDAD'

export interface PromoVigente {
  merchantId?: string
  id: string
  name: string
  kind: PromoKind
  value: number | null
  buyQty: number | null
  payQty: number | null
  scope: 'ITEM' | 'CATEGORIA' | 'PEDIDO'
  targetId: string | null
  minOrder: number | null
  /** Cupo total; `null` = ilimitada. Se re-chequea en el cobro bajo lock. */
  maxRedemptions: number | null
  redemptionMode?: 'LEGACY' | 'APPLICATIONS'
  maxPerOrder?: number | null
  maxPerCustomer?: number | null
  remainingTotal?: number | null
  remainingCustomer?: number | null
  conditionsText: string
  startsAt?: string | null
  weekdays?: number[] | null
  endsAt: string | null
  bannerUrl: string | null
}

/**
 * Promociones que hoy, a esta hora y con cupo, se pueden aplicar en un comercio.
 *
 * El cupo se cuenta desde `promo_redemptions` en vez de leer un contador: la
 * fila de canje no se borra ni se decrementa, deja de contar sola cuando el
 * pedido muere. Decrementar sería una escritura destructiva y una carrera.
 *
 * ⚠ Esto es para MOSTRAR. Al cobrar hay que volver a comprobar el cupo dentro
 * de la transacción y con `pg_advisory_xact_lock` sobre la promoción, o dos
 * checkouts simultáneos se llevan el mismo último.
 */
export async function promosVigentes(merchantId: string | string[], customerId?: string, client?: PoolClient): Promise<PromoVigente[]> {
  const sql = `SELECT p.*, u.total_used, u.customer_used
    FROM menu_promotions p
    LEFT JOIN LATERAL (
      SELECT COALESCE(sum(uses),0)::int total_used,
             COALESCE(sum(uses) FILTER (WHERE client_id=$3::uuid),0)::int customer_used
      FROM promo_usage WHERE promotion_id=p.id
    ) u ON true
    WHERE p.merchant_id=ANY($1::uuid[]) AND p.is_active
      AND (p.starts_at IS NULL OR p.starts_at<=now())
      AND (p.ends_at IS NULL OR p.ends_at>now())
      AND (p.weekdays IS NULL OR EXTRACT(DOW FROM now() AT TIME ZONE $2)::smallint=ANY(p.weekdays))
      AND (p.max_redemptions IS NULL OR p.max_redemptions > CASE WHEN p.redemption_mode='APPLICATIONS'
        THEN u.total_used ELSE (SELECT count(*) FROM promo_redemptions r JOIN orders o ON o.id=r.order_id WHERE r.promotion_id=p.id AND o.status<>'CANCELLED') END)
      AND (p.redemption_mode='LEGACY' OR p.max_per_customer IS NULL OR p.max_per_customer>u.customer_used)
    ORDER BY p.id`
  const params = [Array.isArray(merchantId) ? merchantId : [merchantId], process.env.BUSINESS_TIMEZONE ?? 'America/Lima', customerId ?? null]
  const filas = client ? (await client.query(sql, params)).rows : await query<any>(sql, params)
  return filas.map(f => ({
    merchantId:f.merchant_id,id:f.id,name:f.name,kind:f.kind,value:f.value===null?null:Number(f.value),
    buyQty:f.buy_qty,payQty:f.pay_qty,scope:f.scope,targetId:f.target_id,minOrder:f.min_order===null?null:Number(f.min_order),
    maxRedemptions:f.max_redemptions,redemptionMode:f.redemption_mode,maxPerOrder:f.max_per_order,maxPerCustomer:f.max_per_customer,
    remainingTotal:f.max_redemptions===null?null:Math.max(0,f.max_redemptions-f.total_used),
    remainingCustomer:f.max_per_customer===null?null:Math.max(0,f.max_per_customer-f.customer_used),
    conditionsText:f.conditions_text,startsAt:f.starts_at,weekdays:f.weekdays,endsAt:f.ends_at,bannerUrl:f.banner_url,
  }))
}

export interface PrecioAplicado {
  /** Precio de lista, el que estaba antes de la promoción. */
  listPrice: number
  /** Lo que paga por unidad. Igual al de lista si no hay promoción de precio. */
  unitPrice: number
  promo?: {
    id: string
    name: string
    kind: PromoKind
    value?: number | null
    scope?: 'ITEM' | 'CATEGORIA' | 'PEDIDO'
    startsAt?: string | null
    weekdays?: number[] | null
    maxRedemptions?: number | null
    redemptionMode?: 'LEGACY' | 'APPLICATIONS'
    maxPerOrder?: number | null
    maxPerCustomer?: number | null
    remainingTotal?: number | null
    remainingCustomer?: number | null
    conditionsText: string
    endsAt: string | null
    /** Solo en CANTIDAD: "lleva 3, paga 2". El descuento depende de cuántas lleve. */
    buyQty?: number
    payQty?: number
  }
}

const redondear = (n: number) => Math.round(n * 100) / 100

/**
 * Aplica al producto la promoción que más le conviene AL CLIENTE.
 *
 * Cuando varias alcanzan al mismo producto —una del plato y otra de su
 * categoría— hay que elegir, y elegir la más barata es lo único defendible: la
 * alternativa es que el cliente vea "-30%" en el catálogo y pague el "-10%" que
 * el sistema prefirió. Acumularlas tampoco, porque dos promociones del 50% no
 * son un producto gratis, son un comercio que no quiso decir eso.
 *
 * Las de tipo CANTIDAD no cambian el precio unitario —un 2x1 depende de cuántas
 * lleve—, así que se anotan para que la app las muestre y el carrito las
 * resuelva al sumar.
 */
export function aplicarPromo(
  precioLista: number,
  categoriaId: string | null,
  itemId: string,
  promos: PromoVigente[],
): PrecioAplicado {
  const alcanzan = promos.filter(
    (p) =>
      (p.scope === 'ITEM' && p.targetId === itemId) ||
      (p.scope === 'CATEGORIA' && categoriaId !== null && p.targetId === categoriaId),
  )
  if (alcanzan.length === 0) return { listPrice: precioLista, unitPrice: precioLista }

  // Las de PEDIDO no se resuelven acá: dependen del total del carrito, no del
  // producto, y mostrarlas en la ficha de un plato sería mentir sobre su precio.

  let mejor: PromoVigente | null = null
  let mejorPrecio = precioLista

  for (const p of alcanzan) {
    let candidato: number | null = null
    if (p.kind === 'PORCENTAJE' && p.value !== null) {
      candidato = precioLista * (1 - p.value / 100)
    } else if (p.kind === 'MONTO' && p.value !== null) {
      candidato = precioLista - p.value
    } else if (p.kind === 'PRECIO_FIJO' && p.value !== null) {
      candidato = p.value
    } else if (p.kind === 'CANTIDAD') {
      // No toca el unitario. Se queda como candidata solo si nada mejor apareció.
      if (!mejor) mejor = p
      continue
    }
    if (candidato === null) continue
    // Un descuento no puede dejar el precio en cero o en negativo: sería un
    // producto regalado por un error de captura del comercio.
    candidato = Math.max(0.1, redondear(candidato))
    if (candidato < mejorPrecio) {
      mejorPrecio = candidato
      mejor = p
    }
  }

  if (!mejor) return { listPrice: precioLista, unitPrice: precioLista }

  return {
    listPrice: precioLista,
    unitPrice: mejor.kind === 'CANTIDAD' ? precioLista : mejorPrecio,
    promo: {
      id: mejor.id,
      name: mejor.name,
      kind: mejor.kind,
      value: mejor.value,
      scope: mejor.scope,
      startsAt: mejor.startsAt ?? null,
      weekdays: mejor.weekdays ?? null,
      maxRedemptions: mejor.maxRedemptions,
      redemptionMode: mejor.redemptionMode, maxPerOrder: mejor.maxPerOrder, maxPerCustomer: mejor.maxPerCustomer,
      remainingTotal: mejor.remainingTotal, remainingCustomer: mejor.remainingCustomer,
      conditionsText: mejor.conditionsText,
      endsAt: mejor.endsAt,
      ...(mejor.kind === 'CANTIDAD'
        ? { buyQty: mejor.buyQty ?? undefined, payQty: mejor.payQty ?? undefined }
        : {}),
    },
  }
}

/**
 * ¿Se puede vender este producto ahora mismo?
 *
 * `is_available` es la verdad operativa —el botón "se acabó"—, y encima está la
 * franja propia del producto, que existe para el horario municipal de venta de
 * alcohol y NO es el horario del local: una bodega abierta hasta las 2 deja de
 * poder vender cerveza mucho antes.
 */
export function vendibleAhora(
  isAvailable: boolean,
  stock: number | null,
  saleStartsAt: string | null,
  saleEndsAt: string | null,
  ahoraLocal: string,
): boolean {
  if (!isAvailable) return false
  if (stock !== null && stock <= 0) return false
  if (saleStartsAt && saleEndsAt) {
    if (ahoraLocal < saleStartsAt || ahoraLocal > saleEndsAt) return false
  }
  return true
}
