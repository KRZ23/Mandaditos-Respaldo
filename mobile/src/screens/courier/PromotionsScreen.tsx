import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { ScreenState } from '../../components/ScreenState'
import { PromoListSkeleton } from '../../components/skeleton'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { useDeviceLocation } from '../../hooks/useDeviceLocation'
import { useCourierStore } from '../../store/courierStore'
import type { MerchantListItem } from '../../services'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { etiquetaPreparacion } from '../../utils'
import { MerchantPhoto } from '../../components/MerchantPhoto'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList>

const PROMOTIONS_FILTERS = ['Todos', 'Restaurantes', 'Tiendas', 'Farmacias', 'Licorerías'] as const
type PromotionsFilter = (typeof PROMOTIONS_FILTERS)[number]

// Las claves son `merchants.kind` del backend. Antes eran 'restaurantes',
// 'tiendas'…: el servidor rechazaba el filtro con un 400 y la etiqueta nunca
// coincidía (2026-11-15).
const KIND_MAP: Record<string, string> = {
  RESTAURANTE: 'Restaurantes',
  BODEGA: 'Tiendas',
  FARMACIA: 'Farmacias',
  LICORERIA: 'Licorerías',
  OTRO: 'Otros',
}

function filterToKind(f: PromotionsFilter): string | undefined {
  switch (f) {
    case 'Restaurantes': return 'RESTAURANTE'
    case 'Tiendas': return 'BODEGA'
    case 'Farmacias': return 'FARMACIA'
    case 'Licorerías': return 'LICORERIA'
    default: return undefined
  }
}

function formatearDistancia(km: number): string {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`
}

export const PromotionsScreen = () => {
  const bottomSpace = useBottomSpace()
  const navigation = useNavigation<NavigationProp>()
  const { location } = useDeviceLocation()
  const [filter, setFilter] = useState<PromotionsFilter>('Todos')
  const [merchants, setMerchants] = useState<MerchantListItem[]>([])
  const [loading, setLoading] = useState(true)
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
    if (!forzar) setLoading(true)
    setError(null)
    try {
      const kind = filterToKind(filter)
      const leer = forzar ? refreshMerchantsStore : fetchMerchantsStore
      const data = await leer(location.latitude, location.longitude, kind)
      setMerchants(data.filter((m) => m.promoCount > 0))
    } catch (err: any) {
      setError(err?.message || 'No pudimos cargar las promociones')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [location, filter, fetchMerchantsStore, refreshMerchantsStore])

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

  const filteredPromotions = useMemo(() => {
    if (filter === 'Todos') return merchants
    const kind = filterToKind(filter)
    return merchants.filter((m) => m.kind === kind)
  }, [merchants, filter])

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refrescar} tintColor={Colors.primary} />
        }
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filtersContainer}
        >
          {PROMOTIONS_FILTERS.map((f) => (
            <TouchableOpacity accessibilityRole="button"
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

        <ScreenState
          variant="inline"
          loading={loading}
          error={error}
          onRetry={fetchMerchants}
          skeleton={<PromoListSkeleton style={styles.skeleton} />}
          isEmpty={filteredPromotions.length === 0}
          empty={{
            icon: 'pricetags-outline',
            title: 'Sin promociones',
            subtitle: 'No hay promociones disponibles ahora.',
          }}
        />

        {!loading && !error && filteredPromotions.length > 0 && (
          <View style={styles.promosList}>
            {filteredPromotions.map((merchant) => (
              <TouchableOpacity accessibilityRole="button"
                key={merchant.listId ?? merchant.id}
                style={[styles.promoCard, clayShadow]}
                onPress={() => navigation.navigate('Merchant', { id: merchant.id, listId: merchant.listId })}
                activeOpacity={0.7}
              >
                {/* La imagen de su promo más reciente; sin imagen, el logo del local. */}
                <MerchantPhoto
                  uri={merchant.promoBannerUrl ?? merchant.logoFileName}
                  style={styles.promoImage}
                  iconSize={40}
                />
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
                    {' • '}{etiquetaPreparacion(merchant.prepMinutes)}
                  </Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}

        <View style={{ height: bottomSpace.scroll }} />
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
  skeleton: {
    paddingHorizontal: spacing.margin,
    paddingTop: spacing.md,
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
    color: Colors.white,
    fontFamily: 'NunitoSans_700Bold',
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
    backgroundColor: Colors.imageScrim,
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
    color: Colors.white,
    fontSize: 10,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  promoTitle: {
    ...typography.bodyBold,
    color: Colors.white,
    fontSize: 16,
  },
  promoSubtitle: {
    ...typography.small,
    color: Colors.onPrimaryMuted,
    marginTop: 2,
  },
})
