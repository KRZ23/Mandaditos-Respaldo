import React from 'react'
import { View, Text, FlatList, TouchableOpacity, StyleSheet } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { useShallow } from 'zustand/react/shallow'
import { useAuthStore } from '../../store/authStore'
import { useOrderStore, selectAvailableOrders } from '../../store/orderStore'
import { OnlineToggle } from '../../components/OnlineToggle'
import { OrderCard } from '../../components/OrderCard'
import { EmptyState } from '../../components/EmptyState'
import { OfflineBanner } from '../../components/OfflineBanner'
import { apiService } from '../../services'
import { getTrackingSocket } from '../../ws/trackingSocket'
import { useNetworkStatus } from '../../hooks/useNetworkStatus'
import { useOfflineSync } from '../../hooks/useOfflineSync'
import { Colors } from '../../theme/colors'
import { clay, typography, spacing, radius, clayShadow, clayPrimaryShadow } from '../../theme/claymorphism'
import type { Order } from '../../types'
import type { DriverTabParamList } from '../../types/navigation'
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs'

type HomeNavProp = BottomTabNavigationProp<DriverTabParamList, 'Home'>

export const HomeScreen = () => {
  const insets = useSafeAreaInsets()
  const { user } = useAuthStore()
  // useShallow: selectAvailableOrders devuelve un array nuevo en cada llamada
  // (usa .filter()), y sin comparación shallow Zustand lo ve siempre distinto
  // y entra en un bucle de renders.
  const availableOrders = useOrderStore(useShallow(selectAvailableOrders))
  const isLoading = useOrderStore((s) => s.isLoading)
  const acceptOrder = useOrderStore((s) => s.acceptOrder)
  const fetchAvailableOrders = useOrderStore((s) => s.fetchAvailableOrders)
  const applyRemoteFee = useOrderStore((s) => s.applyRemoteFee)
  const navigation = useNavigation<HomeNavProp>()
  const { isConnected } = useNetworkStatus()
  const { pendingCount } = useOfflineSync()

  const [isOnline, setIsOnline] = React.useState(false)

  useFocusEffect(
    React.useCallback(() => {
      fetchAvailableOrders()
    }, [])
  )

  React.useEffect(() => {
    const socket = getTrackingSocket()
    const handler = (data: { orderId: string; deliveryFee: number }) => {
      applyRemoteFee(data.orderId, data.deliveryFee)
    }
    socket.on('order:fee', handler)
    return () => { socket.off('order:fee', handler) }
  }, [applyRemoteFee])

  const handleToggleOnline = async (online: boolean) => {
    setIsOnline(online)
    try {
      await apiService.post('/gps/online', {
        isOnline: online,
        latitude: -5.1941, // default Piura center
        longitude: -80.6327,
      })
    } catch (err) {
      console.error('[GPS] online toggle error:', err)
      setIsOnline(!online) // revert on failure
    }
  }

  const handleAccept = async (orderId: string) => {
    await acceptOrder(orderId)
    navigation.navigate('ActiveDelivery')
  }

  const renderOrder = ({ item }: { item: Order }) => (
    <OrderCard order={item} onAccept={handleAccept} showAccept />
  )

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
        <View>
          <Text style={styles.greeting}>Hola, {user?.firstName}</Text>
          <Text style={styles.subtitle}>Pedidos cerca de ti</Text>
        </View>
        <TouchableOpacity
          style={styles.profileButton}
          onPress={() => navigation.navigate('Profile')}
        >
          <Ionicons name="person-circle-outline" size={32} color={Colors.textPrimary} />
        </TouchableOpacity>
      </View>

      <OnlineToggle isOnline={isOnline} onToggle={handleToggleOnline} />

      <OfflineBanner isConnected={isConnected} pendingCount={pendingCount} />

      <FlatList
        data={availableOrders}
        keyExtractor={(item) => item.id}
        renderItem={renderOrder}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <EmptyState
            icon="bicycle-outline"
            title={isOnline ? 'Esperando pedidos...' : 'Actívate para recibir pedidos'}
            subtitle={isOnline ? 'Te notificaremos cuando haya uno cerca' : 'Usa el interruptor de arriba para ponerte disponible'}
          />
        }
      />

      <TouchableOpacity
        style={styles.earningsButton}
        onPress={() => navigation.navigate('Earnings')}
      >
        <Ionicons name="wallet-outline" size={20} color={Colors.textPrimary} />
        <Text style={styles.earningsText}>Mis Ganancias</Text>
        <Ionicons name="chevron-forward" size={20} color={Colors.textSecondary} />
      </TouchableOpacity>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 20,
    backgroundColor: Colors.surface,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    ...clayShadow,
  },
  greeting: {
    ...typography.title,
  },
  subtitle: {
    ...typography.caption,
    marginTop: 2,
  },
  profileButton: {
    padding: 4,
  },
  list: {
    padding: 16,
    paddingBottom: 100,
  },
  earningsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    marginHorizontal: 16,
    marginBottom: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: radius.lg,
    gap: 10,
    ...clayShadow,
  },
  earningsText: {
    flex: 1,
    ...typography.bodyBold,
  },
})
