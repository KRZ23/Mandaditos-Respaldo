import React, { useState, useEffect, useCallback } from 'react'
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Image, ActivityIndicator } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { useCourierStore } from '../../store/courierStore'
import type { MerchantListItem } from '../../services'
import { useDeviceLocation } from '../../hooks/useDeviceLocation'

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
  const navigation = useNavigation<NavigationProp>()
  const route = useRoute<CategoryRouteProp>()
  const { type } = route.params
  const { location } = useDeviceLocation()

  const [merchants, setMerchants] = useState<MerchantListItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const fetchMerchantsStore = useCourierStore((s) => s.fetchMerchants)

  const fetchMerchants = useCallback(async () => {
    if (!location) return
    setIsLoading(true)
    setError(null)
    try {
      const kind = kindByCategory[type]
      const data = await fetchMerchantsStore(location.latitude, location.longitude, kind)
      setMerchants(data)
    } catch (err) {
      setError('No pudimos cargar los comercios. Intenta de nuevo.')
    } finally {
      setIsLoading(false)
    }
  }, [location, type, fetchMerchantsStore])

  useEffect(() => {
    fetchMerchants()
  }, [fetchMerchants])

  const renderMerchant = ({ item }: { item: MerchantListItem }) => (
    <TouchableOpacity
      style={[styles.merchantCard, clayShadow]}
      onPress={() => navigation.navigate('Merchant', { id: item.id })}
      activeOpacity={0.7}
    >
      <View style={styles.merchantImage}>
        {item.logoFileName ? (
          <Image source={{ uri: item.logoFileName }} style={styles.logoImage} />
        ) : (
          <Ionicons name="storefront-outline" size={32} color={Colors.textDisabled} />
        )}
      </View>
      <View style={styles.merchantInfo}>
        <Text style={styles.merchantName}>{item.name}</Text>
        <View style={styles.merchantMeta}>
          <Text style={styles.merchantDistance}>{item.distanceKm} km</Text>
          <Text style={styles.merchantDot}>•</Text>
          <Text style={styles.merchantTime}>{item.prepMinutes} min</Text>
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

  if (isLoading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={Colors.primary} />
        <Text style={styles.loadingText}>Cargando comercios...</Text>
      </View>
    )
  }

  if (error) {
    return (
      <View style={styles.centered}>
        <Ionicons name="cloud-offline-outline" size={64} color={Colors.textDisabled} />
        <Text style={styles.errorTitle}>Algo salió mal</Text>
        <Text style={styles.errorSubtitle}>{error}</Text>
        <TouchableOpacity style={styles.retryButton} onPress={fetchMerchants} activeOpacity={0.7}>
          <Text style={styles.retryText}>Reintentar</Text>
        </TouchableOpacity>
      </View>
    )
  }

  return (
    <View style={styles.container}>
      <FlatList
        data={merchants}
        renderItem={renderMerchant}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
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
  centered: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.margin,
  },
  loadingText: {
    ...typography.body,
    color: Colors.textSecondary,
    marginTop: spacing.md,
  },
  errorTitle: {
    ...typography.title,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  errorSubtitle: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginBottom: spacing.lg,
  },
  retryButton: {
    backgroundColor: Colors.primary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
  },
  retryText: {
    ...typography.bodyBold,
    color: '#fff',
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
    color: Colors.success,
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
