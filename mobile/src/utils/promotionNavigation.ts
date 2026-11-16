import type { PromotionLimits } from '../services/merchantService'
type Promocion = { id: string; scope: 'ITEM' | 'CATEGORIA' | 'PEDIDO'; targetId?: string | null }
type Producto = { id: string; promo: { id: string } | null }

/** Solo abrimos directamente un producto si la promoción que el servidor le aplicó coincide. */
export function destinoPromocion(promo: Promocion, productos: Producto[]): string | null {
  if (promo.scope !== 'ITEM') return null
  return productos.find(p => p.id === promo.targetId && p.promo?.id === promo.id)?.id ?? null
}

/** La promoción de pedido aplica al carrito; las otras a sus productos vigentes. */
export function productosPromocion<T extends Producto>(productos: T[], promo: Promocion | null): T[] {
  if (!promo || promo.scope === 'PEDIDO') return productos
  return productos.filter(p => p.promo?.id === promo.id)
}

/**
 * Con un N×M (2x1, 3x2…) la ficha arranca en la cantidad que activa la oferta,
 * venga de la promo, de la carta o de la búsqueda: con 1 unidad el cliente cree
 * que la oferta no aplica. Si al cliente ya no le queda cupo, o abrió la ficha
 * desde otra promoción, se queda en 1.
 */
export function cantidadInicialPromocion(
  promo: (PromotionLimits & { id: string; kind: string; buyQty?: number }) | null,
  seleccionada?: string,
): number {
  if (!promo || promo.kind !== 'CANTIDAD') return 1
  if (seleccionada && promo.id !== seleccionada) return 1
  if (aplicacionesDisponibles(promo) < 1) return 1
  return Math.min(99, Math.max(1, promo.buyQty ?? 1))
}

/** En promociones de cantidad se cobra solo el número de unidades indicado. */
export function unidadesCobradas(cantidad: number, promo: (PromotionLimits & { kind: string; buyQty?: number; payQty?: number }) | null): number {
  if (promo?.kind !== 'CANTIDAD' || !promo.buyQty || !promo.payQty || promo.buyQty <= promo.payQty) return cantidad
  return cantidad - Math.min(Math.floor(cantidad / promo.buyQty), aplicacionesDisponibles(promo)) * (promo.buyQty - promo.payQty)
}

export function aplicacionesDisponibles(p: PromotionLimits): number {
  if (p.redemptionMode !== 'APPLICATIONS') return Infinity
  return Math.max(0, Math.min(p.maxPerOrder ?? Infinity, p.remainingCustomer ?? Infinity, p.remainingTotal ?? Infinity))
}
export function textoLimites(p: PromotionLimits): string {
  if (p.redemptionMode !== 'APPLICATIONS') return ''
  return `Por pedido: ${p.maxPerOrder ?? 'sin límite'}. Por cliente durante toda la promoción: ${p.maxPerCustomer ?? 'sin límite'}. Las unidades adicionales se cobran a precio normal.`
}

/** "1 aplicación" / "2 aplicaciones". */
export function aplicaciones(n: number): string {
  return `${n} ${n === 1 ? 'aplicación' : 'aplicaciones'}`
}
