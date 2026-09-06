import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { useDeviceLocation } from '../../hooks/useDeviceLocation'
import { useCourierStore } from '../../store/courierStore'
import type { MerchantListItem } from '../../services'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList>

const PROMOTIONS_FILTERS = ['Todos', 'Restaurantes', 'Tiendas', 'Farmacias', 'Licorerías'] as const
type PromotionsFilter = (typeof PROMOTIONS_FILTERS)[number]

const KIND_MAP: Record<string, string> = {
  restaurantes: 'Restaurantes',
  tiendas: 'Tiendas',
  farmacias: 'Farmacias',
  licorerias: 'Licorerías',
}

function filterToKind(f: PromotionsFilter): string | undefined {
  switch (f) {
    case 'Restaurantes': return 'restaurantes'
    case 'Tiendas': return 'tiendas'
    case 'Farmacias': return 'farmacias'
    case 'Licorerías': return 'licorerias'
    default: return undefined
  }
}

function formatearDistancia(km: number): string {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`
}

export const PromotionsScreen = () => {
  const navigation = useNavigation<NavigationProp>()
  const { location } = useDeviceLocation()
  const [filter, setFilter] = useState<PromotionsFilter>('Todos')
  const [merchants, setMerchants] = useState<MerchantListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const fetchMerchantsStore = useCourierStore((s) => s.fetchMerchants)

  const fetchMerchants = useCallback(async () => {
    if (!location) return
    setLoading(true)
    setError(null)
    try {
      const kind = filterToKind(filter)
      const data = await fetchMerchantsStore(location.latitude, location.longitude, kind)
      setMerchants(data.filter((m) => m.promoCount > 0))
    } catch (err: any) {
      setError(err?.message || 'No pudimos cargar las promociones')
    } finally {
      setLoading(false)
    }
  }, [location, filter, fetchMerchantsStore])

  useEffect(() => {
    fetchMerchants()
  }, [fetchMerchants])

  const filteredPromotions = useMemo(() => {
    if (filter === 'Todos') return merchants
    const kind = filterToKind(filter)
    return merchants.filter((m) => m.kind === kind)
  }, [merchants, filter])

  return (
    <View style={styles.container}>
      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filtersContainer}
        >
          {PROMOTIONS_FILTERS.map((f) => (
            <TouchableOpacity
              key={f}
              style={[
                styles.filterChip,
                filter === f && styles.filterChipActive,
              ]}
              onPress={() => setFilter(f)}
            >
              <Text style={[
                styles.filterText,
                filter === f && styles.filterTextActive,
              ]}>
                {f}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {loading && (
          <View style={styles.stateBox}>
            <ActivityIndicator size="large" color={Colors.primary} />
          </View>
        )}

        {!loading && error && (
          <View style={styles.stateBox}>
            <Ionicons name="cloud-offline-outline" size={40} color={Colors.textDisabled} />
            <Text style={styles.emptyText}>{error}</Text>
            <TouchableOpacity style={[styles.retryButton, clayShadow]} onPress={fetchMerchants}>
              <Text style={styles.retryText}>Reintentar</Text>
            </TouchableOpacity>
          </View>
        )}

        {!loading && !error && filteredPromotions.length === 0 && (
          <View style={styles.stateBox}>
            <Ionicons name="pricetags-outline" size={40} color={Colors.textDisabled} />
            <Text style={styles.emptyText}>No hay promociones disponibles ahora.</Text>
          </View>
        )}

        {!loading && !error && filteredPromotions.length > 0 && (
          <View style={styles.promosList}>
            {filteredPromotions.map((merchant) => (
              <TouchableOpacity
                key={merchant.id}
                style={[styles.promoCard, clayShadow]}
                onPress={() => navigation.navigate('Merchant', { id: merchant.id })}
                activeOpacity={0.7}
              >
                <View style={styles.promoImage}>
                  <Ionicons name="storefront-outline" size={40} color={Colors.textDisabled} />
                </View>
                <View style={styles.promoOverlay} />
                <View style={styles.promoContent}>
                  <View style={styles.promoBadge}>
                    <Text style={styles.promoBadgeText}>
                      {merchant.promoCount} promo{merchant.promoCount > 1 ? 's' : ''}
                    </Text>
                  </View>
                  <Text style={styles.promoTitle}>{merchant.name}</Text>
                  <Text style={styles.promoSubtitle}>
                    {KIND_MAP[merchant.kind] ?? merchant.kind}
                    {' • '}{formatearDistancia(merchant.distanceKm)}
                    {' • '}{merchant.prepMinutes} min
                  </Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}

        <View style={styles.bottomSpacer} />
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    flex: 1,
  },
  filtersContainer: {
    paddingHorizontal: spacing.margin,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  filterChip: {
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  filterChipActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primary,
  },
  filterText: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  filterTextActive: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
  promosList: {
    paddingHorizontal: spacing.margin,
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  promoCard: {
    height: 168,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  promoImage: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
  },
  promoOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  promoContent: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: spacing.md,
  },
  promoBadge: {
    alignSelf: 'flex-start',
    borderRadius: radius.full,
    backgroundColor: Colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginBottom: spacing.sm,
  },
  promoBadgeText: {
    ...typography.small,
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  promoTitle: {
    ...typography.bodyBold,
    color: '#FFFFFF',
    fontSize: 16,
  },
  promoSubtitle: {
    ...typography.small,
    color: 'rgba(255,255,255,0.8)',
    marginTop: 2,
  },
  stateBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xl,
    gap: spacing.sm,
  },
  emptyText: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    paddingVertical: spacing.xxl,
  },
  retryButton: {
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
  },
  retryText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
  bottomSpacer: {
    height: spacing.xl,
  },
})
