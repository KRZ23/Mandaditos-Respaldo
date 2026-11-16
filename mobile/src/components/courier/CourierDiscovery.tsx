import React from 'react'
import { FlatList, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { MerchantPhoto } from '../MerchantPhoto'
import { Colors } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'
import { inCourierFocus } from '../../utils/courierFocus'
import { formatCurrency, etiquetaPreparacion, precioConComision } from '../../utils'
import type { CourierDiscovery as Discovery, DiscoveryProduct } from '../../services/merchantService'

export const ProductRail = ({ title, subtitle, products, onProduct, serviceFee }: {
  title: string; subtitle?: string; products: DiscoveryProduct[]; onProduct: (p: DiscoveryProduct) => void
  /** 2026-11-15: la comisión de la pasarela; se suma a los productos con `feeApplies`. */
  serviceFee?: { rate: number; fixed: number } | null
}) => {
  // Precio mostrado: con la parte porcentual de la comisión si el local cobra con pasarela.
  const ver = (p: DiscoveryProduct, monto: number) => precioConComision(monto, p.feeApplies ? serviceFee : null)
  const { width } = useWindowDimensions()
  const cardWidth = Math.min(250, Math.round(width * .63))
  if (!products.length) return null
  return <View style={styles.section}>
    <View style={styles.heading}>
      <Text style={styles.title}>{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </View>
    <FlatList horizontal data={products.slice(0,16)} showsHorizontalScrollIndicator={false}
      keyExtractor={p=>`${p.merchantId}:${p.id}`} contentContainerStyle={styles.rail}
      renderItem={({item:p})=><TouchableOpacity accessibilityRole="button"
        accessibilityLabel={`${p.name}, ${formatCurrency(ver(p,p.price))}, ${p.merchantName}`}
        activeOpacity={.85} style={[styles.card,{width:cardWidth},clayShadow]} onPress={()=>onProduct(p)}>
        <View>
          <MerchantPhoto uri={p.photoUrl} style={styles.photo} iconName="restaurant-outline" />
          {p.promo ? <View style={styles.badge}><Text style={styles.badgeText} numberOfLines={2}>
            {p.promo.kind==='CANTIDAD' ? `${p.promo.buyQty} por ${p.promo.payQty}` : p.listPrice>p.price ? `−${Math.round((1-p.price/p.listPrice)*100)}%` : p.promo.name}
          </Text></View> : null}
          {p.requiresAgeCheck ? <View style={styles.age}><Text style={styles.ageText}>18+</Text></View> : null}
        </View>
        <View style={styles.body}>
          <Text style={styles.name} numberOfLines={2}>{p.name}</Text>
          <View style={styles.shopRow}>
            <MerchantPhoto uri={p.logoFileName} style={styles.logo} iconSize={12}/>
            <Text style={styles.shop} numberOfLines={1}>{p.merchantName}</Text>
          </View>
          <Text style={styles.description} numberOfLines={2}>{p.description}</Text>
          <Text style={styles.meta}>Preparación: {etiquetaPreparacion(p.prepMinutes)} · {p.distanceKm<1?`${Math.round(p.distanceKm*1000)} m`:`${p.distanceKm.toFixed(1)} km`}</Text>
          <View style={styles.priceRow}>
            <View style={styles.prices}>
              {p.listPrice>p.price ? <Text style={styles.oldPrice}>{formatCurrency(ver(p,p.listPrice))}</Text>:null}
              <Text style={styles.price}>{formatCurrency(ver(p,p.price))}</Text>
            </View>
            <View style={styles.choose}><Ionicons name="arrow-forward" size={18} color={Colors.primaryText}/></View>
          </View>
          {p.promo ? <Text style={styles.conditions} numberOfLines={2}>{p.promo.name}</Text>:null}
        </View>
      </TouchableOpacity>}/>
  </View>
}

/** Los tipos que no son comida, cada uno con su sección. Comida va arriba. */
const SECCIONES_POR_TIPO = [
  { kind: 'BODEGA', title: 'Bodegas y tiendas cerca de ti', subtitle: 'Abarrotes y lo del día a día, sin salir de casa' },
  { kind: 'LICORERIA', title: 'Licorerías y bebidas', subtitle: 'Encuentra tu bebida y revisa sus promociones' },
  { kind: 'FARMACIA', title: 'Farmacias cerca de ti', subtitle: 'Productos de cuidado personal disponibles en tu zona' },
] as const

export const CourierDiscovery = ({data, filter, onProduct, onMerchant, onPromotion}: {
  data: Discovery; filter: string; onProduct: (p: DiscoveryProduct)=>void; onMerchant:(id:string)=>void
  onPromotion: (p: NonNullable<Discovery['promotions']>[number]) => void
}) => {
  let products=data.products.filter(p=>inCourierFocus(p.kind))
  if(filter==='promo') products=products.filter(p=>p.promo)
  if(filter==='rapido') products.sort((a,b)=>a.prepMinutes-b.prepMinutes)
  if(filter==='cerca') products.sort((a,b)=>a.distanceKm-b.distanceKm)
  const food=products.filter(p=>['RESTAURANTE','OTRO'].includes(p.kind))
  const deals=food.filter(p=>p.promo)
  const selected=new Set(deals.slice(0,6).map(p=>p.id))
  const more=food.filter(p=>!selected.has(p.id))
  // 2026-11-15: el carrusel de promociones con la imagen que sube el comercio.
  // Con la imagen primero: una promo sin ella se ve con el ícono.
  const conLocal=(merchantId:string)=>products.some(item=>item.merchantId===merchantId)
  const promos=(data.promotions??[]).filter(p=>conLocal(p.merchantId))
    .sort((a,b)=>Number(Boolean(b.bannerUrl))-Number(Boolean(a.bannerUrl)))
  return <>
    {promos.length>0 ? <View style={styles.section}>
      <View style={styles.heading}><Text style={styles.title}>Promociones</Text><Text style={styles.subtitle}>Lo que tus locales tienen en oferta hoy</Text></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail}>
        {promos.map(p=><TouchableOpacity key={p.id} accessibilityRole="button" accessibilityLabel={`${p.name}, ${p.merchantName}. ${p.conditionsText}`} style={[styles.card,styles.promoCard]} onPress={()=>onPromotion(p)} activeOpacity={0.85}>
          <MerchantPhoto uri={p.bannerUrl} style={styles.promoBanner} iconName="pricetags-outline" iconSize={36}/>
          <View style={styles.body}><Text style={styles.name} numberOfLines={1}>{p.name}</Text><Text style={styles.shop} numberOfLines={1}>{p.merchantName}</Text><Text style={styles.conditions} numberOfLines={2}>{p.conditionsText}</Text></View>
        </TouchableOpacity>)}
      </ScrollView>
    </View>:null}
    <ProductRail title="Platos en oferta" subtitle="Elige el plato y descubre sus opciones" products={deals.slice(0,6)} onProduct={onProduct} serviceFee={data.serviceFee}/>
    <ProductRail title={filter==='rapido'?'Para preparar en menos tiempo':'¿Qué se te antoja?'} subtitle="Más sabores de los locales de tu zona" products={more} onProduct={onProduct} serviceFee={data.serviceFee}/>
    {!data.promotions && data.orderPromos.some(p=>products.some(item=>item.merchantId===p.merchantId)) ? <View style={styles.section}>
      <View style={styles.heading}><Text style={styles.title}>Ahorra en tu pedido</Text><Text style={styles.subtitle}>Descuentos que se aplican al total de productos</Text></View>
      {data.orderPromos.filter(p=>products.some(item=>item.merchantId===p.merchantId)).map(p=><TouchableOpacity key={p.id} accessibilityRole="button" style={styles.orderPromo} onPress={()=>onMerchant(p.merchantId)}>
        <MerchantPhoto uri={p.bannerUrl} style={styles.orderPhoto} iconSize={24}/>
        <View style={styles.flex}><Text style={styles.name}>{p.name}</Text><Text style={styles.shop}>{p.merchantName}</Text><Text style={styles.conditions}>{p.conditionsText}</Text></View>
        <Ionicons name="chevron-forward" size={20} color={Colors.primaryText}/>
      </TouchableOpacity>)}
    </View>:null}
    {/* 2026-11-15: una sección por tipo de comercio, ordenadas por el local
        más cercano de cada una. Antes solo Licorerías y Farmacias tenían la
        suya, en orden fijo, y las bodegas no salían en el inicio. */}
    {SECCIONES_POR_TIPO
      .map(sec=>({...sec,items:products.filter(p=>p.kind===sec.kind)}))
      .filter(sec=>sec.items.length>0)
      .sort((a,b)=>Math.min(...a.items.map(p=>p.distanceKm))-Math.min(...b.items.map(p=>p.distanceKm)))
      .map(sec=><ProductRail key={sec.kind} title={sec.title} subtitle={sec.subtitle} products={sec.items} onProduct={onProduct} serviceFee={data.serviceFee}/>)}
  </>
}
const styles=StyleSheet.create({
  flex:{flex:1}, section:{marginTop:24},heading:{paddingHorizontal:20,marginBottom:14,gap:5},
  title:{...typography.title,color:Colors.textPrimary,fontSize:21},subtitle:{...typography.caption,color:Colors.textSecondary},
  rail:{paddingHorizontal:20,paddingBottom:8,gap:14},card:{backgroundColor:Colors.surface,borderRadius:radius.lg,overflow:'hidden'},
  photo:{width:'100%',height:145,backgroundColor:Colors.chipBg,alignItems:'center',justifyContent:'center'},
  badge:{position:'absolute',top:10,left:10,maxWidth:'80%',borderRadius:10,paddingHorizontal:10,paddingVertical:6,backgroundColor:Colors.primary},
  badgeText:{...typography.small,color:Colors.white,fontFamily:'NunitoSans_800ExtraBold'},
  age:{position:'absolute',bottom:8,right:8,padding:5,borderRadius:8,backgroundColor:Colors.textPrimary},ageText:{...typography.small,color:Colors.white},
  body:{padding:14,gap:8},name:{...typography.bodyBold,color:Colors.textPrimary,lineHeight:23},
  shopRow:{flexDirection:'row',alignItems:'center',gap:6},logo:{width:22,height:22,borderRadius:11,backgroundColor:Colors.background,alignItems:'center',justifyContent:'center'},
  shop:{...typography.small,color:Colors.textSecondary,flexShrink:1},description:{...typography.caption,color:Colors.textSecondary,lineHeight:19},
  meta:{fontSize:11,fontFamily:'NunitoSans_600SemiBold',color:Colors.textSecondary,lineHeight:17},
  priceRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,marginTop:3},prices:{gap:1,flex:1},
  oldPrice:{...typography.small,color:Colors.textDisabled,textDecorationLine:'line-through'},price:{...typography.bodyBold,color:Colors.primaryText,fontSize:20},
  choose:{height:38,width:38,borderRadius:19,backgroundColor:Colors.chipBg,alignItems:'center',justifyContent:'center'},
  conditions:{...typography.small,color:Colors.textSecondary,lineHeight:17},
  orderPromo:{marginHorizontal:20,marginBottom:12,padding:14,borderRadius:radius.lg,backgroundColor:Colors.chipBg,flexDirection:'row',alignItems:'center',gap:12},
  promoCard:{width:280},promoBanner:{width:'100%',height:140,backgroundColor:Colors.chipBg,alignItems:'center',justifyContent:'center'},
  orderPhoto:{height:76,width:76,borderRadius:12,alignItems:'center',justifyContent:'center'},
})
