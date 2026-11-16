import React from 'react'
import {StyleSheet,Text,View} from 'react-native'
import {Ionicons} from '@expo/vector-icons'
import type {MenuItem} from '../../services/merchantService'
import {promotionDetails} from '../../utils/promotionDetails'
import {formatCurrency, precioConComision} from '../../utils'
import {Colors} from '../../theme/colors'
import {typography,radius} from '../../theme/claymorphism'

export function ProductPromotionInfo({item,serviceFee}:{item:MenuItem;serviceFee?:{rate:number;fixed:number}|null}) {
  if(!item.promo)return null
  // El ahorro, con los precios como se muestran (comisión porcentual incluida).
  const savings=Math.max(0,precioConComision(item.listPrice,serviceFee)-precioConComision(item.price,serviceFee))
  const detail=promotionDetails(item.promo,savings)
  return <View style={styles.card}>
    <View style={styles.heading}><View style={styles.icon}><Ionicons name="pricetag" size={20} color={Colors.primary}/></View><View style={styles.flex}><Text style={styles.eyebrow}>PROMOCIÓN DEL COMERCIO</Text><Text style={styles.title}>{item.promo.name}</Text></View></View>
    {savings>0?<Text style={styles.saving}>Ahorras {formatCurrency(savings)} por unidad beneficiada</Text>:null}
    {detail.rows.map(row=><View key={row.label} style={styles.row}><Text style={styles.label}>{row.label}</Text><Text style={styles.value}>{row.value}</Text></View>)}
    {detail.hasDates?<Text style={styles.note}>Fechas y horas de Perú (Lima).</Text>:null}
    <View style={styles.conditions}><Text style={styles.conditionsTitle}>Condiciones</Text><Text style={styles.conditionsText}>{item.promo.conditionsText}</Text></View>
    {item.promo.redemptionMode==='APPLICATIONS'?<Text style={styles.note}>El límite se comparte entre los productos de esta promoción. Las unidades adicionales se cobran a precio normal. El carrito confirma el descuento disponible.</Text>:null}
    {item.promo.kind==='CANTIDAD'?<Text style={styles.note}>El precio mostrado es por unidad. El descuento por cantidad se aplica al calcular el pedido.</Text>:null}
  </View>
}
const styles=StyleSheet.create({
  flex:{flex:1},card:{padding:18,gap:13,borderRadius:radius.lg,backgroundColor:Colors.surface,marginBottom:20,borderWidth:1,borderColor:Colors.primaryBorder},
  heading:{flexDirection:'row',alignItems:'flex-start',gap:12},icon:{width:40,height:40,borderRadius:20,backgroundColor:Colors.chipBg,alignItems:'center',justifyContent:'center'},
  eyebrow:{...typography.small,color:Colors.primaryText,fontFamily:'NunitoSans_800ExtraBold',fontSize:10,letterSpacing:.6,marginBottom:5},
  title:{...typography.bodyBold,color:Colors.textPrimary,lineHeight:23},saving:{...typography.bodyBold,color:Colors.successText},
  row:{flexDirection:'row',alignItems:'flex-start',gap:14},label:{...typography.caption,color:Colors.textSecondary,width:65},value:{...typography.caption,color:Colors.textPrimary,flex:1,lineHeight:21},
  note:{...typography.small,color:Colors.textSecondary,lineHeight:18},conditions:{borderTopWidth:1,borderTopColor:Colors.border,paddingTop:13,gap:6},
  conditionsTitle:{...typography.bodyBold,fontSize:14,color:Colors.textPrimary},conditionsText:{...typography.caption,color:Colors.textSecondary,lineHeight:21},
})
