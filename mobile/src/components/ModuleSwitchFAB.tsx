import React from 'react'
import { TouchableOpacity, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, CommonActions } from '@react-navigation/native'
import { Colors } from '../theme/colors'
import { clayPrimaryShadow } from '../theme/claymorphism'

/**
 * FAB flotante para cambiar entre Mandados y Courier.
 *
 * - En Mandados (ClientMainTabs): muestra storefront → navega a CourierModule
 * - En Courier (CourierStack): muestra bicycle → navega a ClientTabs
 */
export const ModuleSwitchFAB = ({ target }: { target: 'courier' | 'mandados' }) => {
  const navigation = useNavigation()

  const isCourier = target === 'courier'

  const handlePress = () => {
    const targetScreen = isCourier ? 'CourierModule' : 'ClientTabs'
    // Usar dispatch con CommonActions.navigate para navegar entre
    // navigators hermanos (Drawer → Stack, Stack → Stack).
    navigation.dispatch(
      CommonActions.navigate({ name: targetScreen }),
    )
  }

  return (
    <TouchableOpacity
      style={[styles.fab, isCourier ? styles.fabCourier : styles.fabMandados, clayPrimaryShadow]}
      onPress={handlePress}
      activeOpacity={0.8}
    >
      <Ionicons
        name={isCourier ? 'storefront-outline' : 'bicycle-outline'}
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
