import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  TextInput,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { useCourierStore } from '../../store/courierStore'
import type { MerchantListItem } from '../../services'
import { useDeviceLocation } from '../../hooks/useDeviceLocation'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList>

const COMMERCE_FILTERS = ['Todos', 'Restaurantes', 'Tiendas', 'Farmacias', 'Licorerías'] as const
type CommerceFilter = (typeof COMMERCE_FILTERS)[number]

function kindToFilter(kind: string): CommerceFilter {
  switch (kind) {
    case 'restaurantes': return 'Restaurantes'
    case 'tiendas': return 'Tiendas'
    case 'farmacias': return 'Farmacias'
    case 'licorerias': return 'Licorerías'
    default: return 'Todos'
  }
}

function filterToKind(f: CommerceFilter): string | undefined {
  switch (f) {
    case 'Restaurantes': return 'restaurantes'
    case 'Tiendas': return 'tiendas'
    case 'Farmacias': return 'farmacias'
    case 'Licorerías': return 'licorerias'
    default: return undefined
  }
}

const KIND_ICONS: Record<string, string> = {
  restaurantes: 'restaurant-outline',
  tiendas: 'storefront-outline',
  farmacias: 'medkit-outline',
  licorerias: 'wine-outline',
}

export const ComerciosScreen = () => {
  const navigation = useNavigation<NavigationProp>()
  const { location } = useDeviceLocation()
  const [query, setQuery] = useState('')
  /** Lo que ya se puede consultar: la caja escribe `query` y esto la sigue con retardo. */
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [filter, setFilter] = useState<CommerceFilter>('Todos')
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
      const q = debouncedQuery.length >= 2 ? debouncedQuery : undefined
      const data = await fetchMerchantsStore(
        location.latitude,
        location.longitude,
        kind,
      )
      // Búsqueda local sobre lo ya cacheado
      if (q) {
        const texto = q.toLowerCase()
        setMerchants(data.filter((m) => m.name.toLowerCase().includes(texto)))
      } else {
        setMerchants(data)
      }
    } catch (err: any) {
      setError(err?.message || 'No se pudieron cargar los comercios')
    } finally {
      setLoading(false)
    }
  }, [location, filter, debouncedQuery, fetchMerchantsStore])

  useEffect(() => {
    fetchMerchants()
  }, [fetchMerchants])

  // Sin esto cada tecla dispara un request al catálogo.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 350)
    return () => clearTimeout(t)
  }, [query])

  return (
    <View style={styles.container}>
      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.searchContainer}>
          <View style={[styles.searchBar, clayShadow]}>
            <Ionicons name="search-outline" size={20} color={Colors.textDisabled} />
            <TextInput
              style={styles.searchInput}
              placeholder="Buscar comercios..."
              placeholderTextColor={Colors.textDisabled}
              value={query}
              onChangeText={setQuery}
              returnKeyType="search"
              autoCorrect={false}
            />
            {query.length > 0 && (
              <TouchableOpacity onPress={() => setQuery('')} hitSlop={8}>
                <Ionicons name="close-circle" size={18} color={Colors.textDisabled} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filtersContainer}
        >
          {COMMERCE_FILTERS.map((f) => (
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

        <View style={styles.countContainer}>
          {!loading && (
            <Text style={styles.countText}>
              {merchants.length} comercios encontrados
            </Text>
          )}
        </View>

        {loading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={Colors.primary} />
            <Text style={styles.loadingText}>Cargando comercios...</Text>
          </View>
        ) : error ? (
          <View style={styles.errorContainer}>
            <Ionicons name="cloud-offline-outline" size={48} color={Colors.textDisabled} />
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity style={[styles.retryButton, clayShadow]} onPress={fetchMerchants}>
              <Text style={styles.retryText}>Reintentar</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.grid}>
            {merchants.map((merchant) => (
              <TouchableOpacity
                key={merchant.id}
                style={[styles.commerceCard, clayShadow]}
                onPress={() => navigation.navigate('Merchant', { id: merchant.id })}
                activeOpacity={0.7}
              >
                <View style={styles.commerceImageContainer}>
                  <Ionicons
                    name={(KIND_ICONS[merchant.kind] || 'storefront-outline') as any}
                    size={28}
                    color={Colors.primary}
                  />
                </View>
                <Text style={styles.commerceName} numberOfLines={1}>{merchant.name}</Text>
                {merchant.promoCount > 0 && (
                  <View style={styles.promoBadge}>
                    <Text style={styles.promoText}>{merchant.promoCount} promo{merchant.promoCount > 1 ? 's' : ''}</Text>
                  </View>
                )}
                <Text style={styles.distanceText}>
                  {merchant.distanceKm < 1
                    ? `${Math.round(merchant.distanceKm * 1000)} m`
                    : `${merchant.distanceKm.toFixed(1)} km`}
                  {' • '}{merchant.prepMinutes} min
                </Text>
              </TouchableOpacity>
            ))}
            {merchants.length === 0 && (
              <Text style={styles.emptyText}>No se encontraron comercios.</Text>
            )}
          </View>
        )}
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
  searchContainer: {
    paddingHorizontal: spacing.margin,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
    gap: spacing.sm,
  },
  searchInput: {
    ...typography.body,
    color: Colors.textPrimary,
    flex: 1,
    padding: 0,
  },
  filtersContainer: {
    paddingHorizontal: spacing.margin,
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
  countContainer: {
    paddingHorizontal: spacing.margin,
    paddingBottom: spacing.sm,
  },
  countText: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  loadingContainer: {
    alignItems: 'center',
    paddingVertical: spacing.xxl * 2,
    gap: spacing.md,
  },
  loadingText: {
    ...typography.body,
    color: Colors.textSecondary,
  },
  errorContainer: {
    alignItems: 'center',
    paddingVertical: spacing.xxl * 2,
    gap: spacing.md,
  },
  errorText: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    paddingHorizontal: spacing.xxl,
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
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: spacing.margin - 4,
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
  },
  commerceCard: {
    width: '31%',
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.sm + 4,
    alignItems: 'center',
  },
  commerceImageContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.background,
    overflow: 'hidden',
    marginBottom: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  commerceName: {
    ...typography.small,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  promoBadge: {
    backgroundColor: Colors.chipBg,
    borderRadius: radius.full,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginBottom: spacing.xs,
  },
  promoText: {
    fontSize: 10,
    fontWeight: '600',
    color: Colors.primary,
  },
  distanceText: {
    fontSize: 10,
    color: Colors.textSecondary,
  },
  emptyText: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    paddingVertical: spacing.xxl,
    width: '100%',
  },
})
