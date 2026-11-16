import { merchantImageUrl } from '../../utils/merchantImage'
import React, { useState, useEffect, useCallback } from 'react'
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Image, RefreshControl } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, useRoute, useFocusEffect, type RouteProp } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { ScreenState } from '../../components/ScreenState'
import { MerchantListSkeleton } from '../../components/skeleton'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { useCourierStore } from '../../store/courierStore'
import type { MerchantListItem } from '../../services'
import { useDeviceLocation } from '../../hooks/useDeviceLocation'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { etiquetaPreparacion } from '../../utils'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList, 'Category'>
type CategoryRouteProp = RouteProp<CourierStackParamList, 'Category'>

const categoryNames: Record<string, string> = {
  restaurantes: 'Restaurantes',
  tiendas: 'Tiendas',
  farmacias: 'Farmacias',
  licorerias: 'Licorerías',
}

const kindByCategory: Record<string, string> = {
  restaurantes: 'RESTAURANTE',
  tiendas: 'BODEGA',
  farmacias: 'FARMACIA',
  licorerias: 'LICORERIA',
}

export const CategoryScreen = () => {
  const bottomSpace = useBottomSpace()
  const navigation = useNavigation<NavigationProp>()
  const route = useRoute<CategoryRouteProp>()
  const { type } = route.params
  const { location } = useDeviceLocation()

  const [merchants, setMerchants] = useState<MerchantListItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const fetchMerchantsStore = useCourierStore((s) => s.fetchMerchants)
  const refreshMerchantsStore = useCourierStore((s) => s.refreshMerchants)
  const [refreshing, setRefreshing] = useState(false)

  /**
   * @param forzar ignora la caché del store. El catálogo cambia desde afuera,
   *   así que al entrar y al arrastrar se relee de verdad.
   */
  const fetchMerchants = useCallback(async (forzar = false) => {
    if (!location) return
    if (!forzar) setIsLoading(true)
    setError(null)
    try {
      const kind = kindByCategory[type]
      const leer = forzar ? refreshMerchantsStore : fetchMerchantsStore
      const data = await leer(location.latitude, location.longitude, kind)
      setMerchants(data)
    } catch (err) {
      setError('No pudimos cargar los comercios. Intenta de nuevo.')
    } finally {
      setIsLoading(false)
      setRefreshing(false)
    }
  }, [location, type, fetchMerchantsStore, refreshMerchantsStore])

  const refrescar = useCallback(async () => {
    setRefreshing(true)
    await fetchMerchants(true)
  }, [fetchMerchants])

  useFocusEffect(
    useCallback(() => {
      fetchMerchants(true)
    }, [fetchMerchants]),
  )

  useEffect(() => {
    fetchMerchants()
  }, [fetchMerchants])

  const renderMerchant = ({ item }: { item: MerchantListItem }) => (
    <TouchableOpacity accessibilityRole="button"
      style={[styles.merchantCard, clayShadow]}
      onPress={() => navigation.navigate('Merchant', { id: item.id, listId: item.listId })}
      activeOpacity={0.7}
    >
      <View style={styles.merchantImage}>
        {item.logoFileName ? (
          <Image source={{ uri: merchantImageUrl(item.logoFileName) }} style={styles.logoImage} />
        ) : (
          <Ionicons name="storefront-outline" size={32} color={Colors.textDisabled} />
        )}
      </View>
      <View style={styles.merchantInfo}>
        <Text style={styles.merchantName}>{item.name}</Text>
        <View style={styles.merchantMeta}>
          <Text style={styles.merchantDistance}>{item.distanceKm} km</Text>
          <Text style={styles.merchantDot}>•</Text>
          <Text style={styles.merchantTime}>{etiquetaPreparacion(item.prepMinutes)}</Text>
          {item.promoCount > 0 && (
            <>
              <Text style={styles.merchantDot}>•</Text>
              <Text style={styles.merchantPromo}>{item.promoCount} promos</Text>
            </>
          )}
        </View>
      </View>
    </TouchableOpacity>
  )

  if (isLoading || error) {
    return (
      <ScreenState
        loading={isLoading}
        error={error}
        onRetry={fetchMerchants}
        skeleton={<MerchantListSkeleton image={72} style={[styles.container, styles.list]} />}
      />
    )
  }

  return (
    <View style={styles.container}>
      <FlatList
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refrescar} tintColor={Colors.primary} />
        }
        data={merchants}
        renderItem={renderMerchant}
        keyExtractor={(item) => item.listId ?? item.id}
        contentContainerStyle={[styles.list, { paddingBottom: bottomSpace.scroll }]}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Ionicons name="storefront-outline" size={64} color={Colors.textDisabled} />
            <Text style={styles.emptyTitle}>No hay comercios disponibles</Text>
            <Text style={styles.emptySubtitle}>Vuelve a intentar más tarde</Text>
          </View>
        }
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  list: {
    padding: spacing.margin,
  },
  merchantCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  merchantImage: {
    width: 72,
    height: 72,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
    overflow: 'hidden',
  },
  logoImage: {
    width: 72,
    height: 72,
    borderRadius: radius.md,
  },
  merchantInfo: {
    flex: 1,
  },
  merchantName: {
    ...typography.bodyBold,
    marginBottom: 4,
  },
  merchantMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  merchantDistance: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  merchantDot: {
    ...typography.small,
    color: Colors.textDisabled,
  },
  merchantTime: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  merchantPromo: {
    ...typography.small,
    color: Colors.successText,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: spacing.xxl,
  },
  emptyTitle: {
    ...typography.title,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  emptySubtitle: {
    ...typography.body,
    color: Colors.textSecondary,
  },
})
