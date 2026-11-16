import type { ProductPromotion } from '../services/merchantService'
import { formatCurrency } from './index'
import { aplicaciones } from './promotionNavigation'

const days=['domingo','lunes','martes','miércoles','jueves','viernes','sábado']
function dateAndTime(value: string | null | undefined): string | null {
  if(!value)return null
  const date=new Date(value)
  if(!Number.isFinite(date.getTime()))return null
  return new Intl.DateTimeFormat('es-PE',{timeZone:'America/Lima',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true}).format(date)
}
/** Solo explica lo que informa el servidor; no calcula ni altera descuentos. */
export function promotionDetails(promo: ProductPromotion, savings: number) {
  const type=promo.kind==='PORCENTAJE'?promo.value!=null?`${promo.value}% de descuento`:'Descuento porcentual':
    promo.kind==='MONTO'?`${formatCurrency(promo.value??savings)} de descuento`:
    promo.kind==='PRECIO_FIJO'?promo.value!=null?`Precio especial: ${formatCurrency(promo.value)}`:'Precio especial del comercio':
    promo.buyQty&&promo.payQty?`Lleva ${promo.buyQty} y paga ${promo.payQty}`:'Descuento por cantidad'
  const rows: {label:string;value:string}[]=[{label:'Tipo',value:type}]
  if(promo.scope) rows.push({label:'Aplica a',value:promo.scope==='ITEM'?'Este producto':promo.scope==='CATEGORIA'?'Productos de esta categoría':'El pedido completo'})
  const weekdays=promo.weekdays?.filter(d=>Number.isInteger(d)&&d>=0&&d<=6)
  rows.push({label:'Días',value:weekdays?.length&&new Set(weekdays).size<7?[...new Set(weekdays)].map(d=>days[d]).join(', '):'Todos los días durante la vigencia'})
  const starts=dateAndTime(promo.startsAt),ends=dateAndTime(promo.endsAt)
  if(starts)rows.push({label:'Desde',value:starts})
  if(ends)rows.push({label:'Hasta',value:ends})
  if(!starts&&!ends)rows.push({label:'Vigencia',value:'Mientras el comercio mantenga activa la promoción'})
  if(promo.redemptionMode==='APPLICATIONS') {
    rows.push({label:'Por pedido',value:promo.maxPerOrder==null?'Sin límite':aplicaciones(promo.maxPerOrder)})
    rows.push({label:'Por cliente',value:promo.maxPerCustomer==null?'Sin límite':`${aplicaciones(promo.maxPerCustomer)} durante toda la promoción`})
    if(promo.remainingCustomer!=null) rows.push({label:'Te quedan',value:`${aplicaciones(promo.remainingCustomer)} (incluye tus reservas)`})
  }
  if(promo.maxRedemptions)rows.push({label:'Cupo',value:`Limitada a ${promo.maxRedemptions} ${promo.redemptionMode==='APPLICATIONS'?'aplicaciones':'pedidos'} en total`})
  return {type,rows,hasDates:!!(starts||ends)}
}
