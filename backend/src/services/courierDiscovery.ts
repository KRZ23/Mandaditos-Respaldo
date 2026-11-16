import { query } from '../db'
import { SQL_COMERCIO_PEDIBLE } from './merchantAvailability'
import { aplicarPromo, promosVigentes, vendibleAhora } from './menuPricing'
import { BUSINESS_TIMEZONE, sqlPrepVisible } from '../config/merchants'
import { GATEWAY_FEE_ENABLED, GATEWAY_FEE_FIXED, GATEWAY_FEE_RATE } from '../config/gatewayFee'

/** Productos de locales que realmente reparten hasta el punto consultado. */
export async function courierDiscovery(lat: number, lng: number, customerId?: string) {
  const rows = await query<{
    merchant_id: string; merchant_name: string; kind: string; logo_file_name: string | null
    distancia_km: string; default_prep_minutes: number; hora: string; payment_mode: string
    item_id: string; category_id: string | null; name: string; description: string | null
    photo_url: string | null; price: string; is_available: boolean; stock: number | null
    sale_starts_at: string | null; sale_ends_at: string | null; requires_age_check: boolean
  }>(`WITH nearby AS (
    SELECT m.*, 6371 * acos(LEAST(1,GREATEST(-1,
      cos(radians($1))*cos(radians(m.lat))*cos(radians(m.lng)-radians($2))
      +sin(radians($1))*sin(radians(m.lat))))) AS distancia_km
      FROM merchants m WHERE ${SQL_COMERCIO_PEDIBLE}
  ), covered AS (
    SELECT * FROM nearby WHERE distancia_km <= delivery_radius_km
    ORDER BY distancia_km,id LIMIT 12
  )
  SELECT m.id AS merchant_id,m.name AS merchant_name,m.kind,m.logo_file_name,m.payment_mode,
    m.distancia_km,${sqlPrepVisible('m')} AS default_prep_minutes,to_char(now() AT TIME ZONE $3,'HH24:MI:SS') AS hora,
    i.*
    FROM covered m CROSS JOIN LATERAL (
      SELECT item_id,category_id,name,description,photo_url,price,is_available,stock,
        sale_starts_at::text,sale_ends_at::text,requires_age_check
      FROM fn_carta_del_local(m.id) WHERE NOT is_hidden
      ORDER BY sort_order,name,item_id LIMIT 24
    ) i ORDER BY m.distancia_km,m.id,i.name`, [lat,lng,BUSINESS_TIMEZONE])
  const ids = [...new Set(rows.map(r => r.merchant_id))]
  const promos = ids.length ? await promosVigentes(ids, customerId) : []
  const products = rows.filter(r => vendibleAhora(r.is_available,r.stock,r.sale_starts_at,r.sale_ends_at,r.hora)).map(r => {
    const price = aplicarPromo(Number(r.price),r.category_id,r.item_id,promos.filter(p=>p.merchantId===r.merchant_id))
    return {
      id:r.item_id,merchantId:r.merchant_id,merchantName:r.merchant_name,kind:r.kind,
      logoFileName:r.logo_file_name,distanceKm:Math.round(Number(r.distancia_km)*100)/100,
      prepMinutes:r.default_prep_minutes,name:r.name,description:r.description,photoUrl:r.photo_url,
      listPrice:price.listPrice,price:price.unitPrice,promo:price.promo??null,requiresAgeCheck:r.requires_age_check,
      // 2026-11-15: con pasarela, la app muestra el precio con la comisión incluida.
      feeApplies:r.payment_mode!=='QR_MANUAL',
    }
  })
  // Alterna locales para que el más cercano no ocupe todo el carrusel.
  const groups = ids.map(id=>products.filter(p=>p.merchantId===id))
  const mixed = [] as typeof products
  for(let i=0;i<24;i++) for(const group of groups) if(group[i]) mixed.push(group[i])
  return { products:mixed,
  serviceFee:GATEWAY_FEE_ENABLED?{rate:GATEWAY_FEE_RATE,fixed:GATEWAY_FEE_FIXED}:null,
  orderPromos:promos.filter(p=>p.scope==='PEDIDO').map(p=>({
    id:p.id,merchantId:p.merchantId!,merchantName:rows.find(r=>r.merchant_id===p.merchantId)!.merchant_name,
    name:p.name,conditionsText:p.conditionsText,minOrder:p.minOrder,bannerUrl:p.bannerUrl,
  })),
  // 2026-11-15: todas las vigentes (producto, categoría y pedido) con su imagen,
  // para el carrusel del inicio. `orderPromos` queda por las builds anteriores.
  promotions: promos.map(p=>({
    id:p.id,merchantId:p.merchantId!,merchantName:rows.find(r=>r.merchant_id===p.merchantId)!.merchant_name,
    name:p.name,scope:p.scope,targetId:p.targetId,redemptionMode:p.redemptionMode,maxPerOrder:p.maxPerOrder,maxPerCustomer:p.maxPerCustomer,conditionsText:p.conditionsText,minOrder:p.minOrder,bannerUrl:p.bannerUrl,
  })) }
}
