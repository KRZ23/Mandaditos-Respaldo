import React from 'react'
import { TouchableOpacity, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation } from '@react-navigation/native'
import { Colors } from '../theme/colors'
import { clayPrimaryShadow } from '../theme/claymorphism'

/**
 * FAB flotante para cambiar entre Mandados y Courier.
 *
 * - En Mandados (ClientDrawer): muestra ícono de storefront → navega a CourierModule
 * - En Courier (CourierStack): muestra ícono de bicycle → navega a ClientTabs
 */
export const ModuleSwitchFAB = ({ target }: { target: 'courier' | 'mandados' }) => {
  const navigation = useNavigation()

  const isCourier = target === 'courier'

  const handlePress = () => {
    if (isCourier) {
      navigation.getParent()?.navigate('CourierModule')
    } else {
      navigation.getParent()?.navigate('ClientTabs')
    }
  }

  return (
    <TouchableOpacity
      style={[styles.fab, isCourier ? styles.fabMandados : styles.fabCourier, clayPrimaryShadow]}
      onPress={handlePress}
      activeOpacity={0.8}
    >
      <Ionicons
        name={isCourier ? 'bicycle-outline' : 'storefront-outline'}
        size={24}
        color="#FFFFFF"
      />
    </TouchableOpacity>
  )
}

const styles = StyleSheet.create({
  fab: {
    position: 'absolute',
    bottom: 24,
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
  },
  fabCourier: {
    backgroundColor: Colors.primary,
  },
  fabMandados: {
    backgroundColor: Colors.success,
  },
})
