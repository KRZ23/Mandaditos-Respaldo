import React from 'react'
import { TouchableOpacity, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, CommonActions } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Colors } from '../theme/colors'
import { clayPrimaryShadow, spacing } from '../theme/claymorphism'
import { FAB_SIZE } from '../hooks/useBottomSpace'

/**
 * FAB flotante para cambiar entre Mandados y Courier.
 *
 * - En Mandados (ClientDrawer): muestra storefront → navega a CourierModule
 * - En Courier (CourierStack): muestra bicycle → navega a ClientTabs
 */
export const ModuleSwitchFAB = ({ target }: { target: 'courier' | 'mandados' }) => {
  const navigation = useNavigation()
  // Fijo a 24 px quedaba debajo de la barra de tres botones de Android (48 dp).
  const { bottom } = useSafeAreaInsets()

  const isCourier = target === 'courier'

  const handlePress = () => {
    const targetScreen = isCourier ? 'CourierModule' : 'ClientTabs'
    navigation.dispatch(CommonActions.navigate({ name: targetScreen }))
  }

  return (
    <TouchableOpacity
      style={[
        styles.fab,
        { bottom: bottom + spacing.md },
        isCourier ? styles.fabCourier : styles.fabMandados,
        clayPrimaryShadow,
      ]}
      onPress={handlePress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={isCourier ? 'Ir a Courier, pedidos de comercios' : 'Ir a Mandados'}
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
    right: 20,
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: FAB_SIZE / 2,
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
