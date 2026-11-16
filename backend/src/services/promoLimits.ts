interface Linea { itemId: string; quantity: number; base: number; discounted: number; options: number }
interface Limites {
  kind: string; buyQty?: number | null; payQty?: number | null
  maxPerOrder?: number | null; remainingTotal?: number | null; remainingCustomer?: number | null
}
const r2 = (n: number) => Math.round(n * 100) / 100
export function saldoPromocion(p: Limites): number {
  return Math.max(0, Math.min(p.maxPerOrder ?? Infinity, p.remainingTotal ?? Infinity, p.remainingCustomer ?? Infinity))
}
/** Comparte el cupo entre todas las líneas; las opciones/notas no crean cupos nuevos. */
export function limitarPromocion(lineas: Linea[], promo: Limites): { totals: number[]; uses: number } {
  const totals = lineas.map(l => r2((l.base + l.options) * l.quantity))
  let saldo = saldoPromocion(promo), uses = 0
  if (promo.kind !== 'CANTIDAD') {
    const indices = lineas.map((_, i) => i).sort((a,b) => (lineas[b].base-lineas[b].discounted)-(lineas[a].base-lineas[a].discounted))
    for (const i of indices) {
      const l = lineas[i], descuento = r2(l.base-l.discounted)
      if (descuento <= 0) continue
      const n = Math.min(l.quantity, saldo)
      totals[i] = r2(totals[i]-descuento*n); uses += n; saldo -= n
    }
    return { totals, uses }
  }
  if (!promo.buyQty || !promo.payQty || promo.buyQty <= promo.payQty) return { totals, uses }
  // NxM de categoría: grupos del mismo producto, sin mezclar platos distintos.
  const items = [...new Set(lineas.map(l => l.itemId))].sort()
  for (const id of items) {
    const indices = lineas.map((l,i) => l.itemId === id ? i : -1).filter(i=>i>=0)
      .sort((a,b)=>(lineas[a].base+lineas[a].options)-(lineas[b].base+lineas[b].options))
    const cantidad = indices.reduce((n,i)=>n+lineas[i].quantity,0)
    const aplicaciones = Math.min(Math.floor(cantidad/promo.buyQty),saldo)
    let gratis = aplicaciones*(promo.buyQty-promo.payQty)
    let ahorro = 0
    for (const i of indices) {
      const n = Math.min(gratis,lineas[i].quantity)
      const descuento = r2(n*(lineas[i].base+lineas[i].options))
      totals[i] = r2(totals[i]-descuento); ahorro += descuento; gratis -= n
    }
    if (ahorro > 0) { uses += aplicaciones; saldo -= aplicaciones }
  }
  return { totals, uses }
}
