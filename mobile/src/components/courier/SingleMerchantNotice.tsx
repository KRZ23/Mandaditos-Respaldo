import React from 'react'
import {StyleSheet,Text,View} from 'react-native'
import {Ionicons} from '@expo/vector-icons'
import {Colors} from '../../theme/colors'
import {typography,radius} from '../../theme/claymorphism'

/** Explica la regla antes de comprar; el cambio de comercio exige confirmación. */
export function SingleMerchantNotice() {
  return <View style={styles.notice}>
    <Ionicons name="cart-outline" size={21} color={Colors.primaryText}/>
    <View style={styles.body}>
      <Text style={styles.title}>Un comercio por pedido</Text>
      <Text style={styles.text}>Agrega productos del mismo negocio. Si cambias de comercio, te pediremos confirmar antes de reemplazar tu carrito.</Text>
    </View>
  </View>
}
const styles=StyleSheet.create({
  notice:{flexDirection:'row',alignItems:'flex-start',gap:10,padding:14,borderRadius:radius.md,backgroundColor:Colors.chipBg},
  body:{flex:1,gap:4},title:{...typography.bodyBold,fontSize:14,color:Colors.textPrimary},
  text:{...typography.small,color:Colors.textSecondary,lineHeight:19},
})
