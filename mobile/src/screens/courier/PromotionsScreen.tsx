import React, { useMemo, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Image } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList>

type Promotion = {
  id: string
  badge: string
  title: string
  image: any
  badgeTone: 'primary' | 'tertiary'
  category: string
  merchantId?: string
}

const PROMOTIONS_FILTERS = ['Todos', 'Restaurantes', 'Tiendas', 'Farmacias', 'Licorerías'] as const
type PromotionsFilter = (typeof PROMOTIONS_FILTERS)[number]

const PROMOTIONS_DATA: Promotion[] = [
  {
    id: 'promo-1',
    badge: 'Promo',
    title: 'Hasta 30% dscto en Hamburguesas',
    image: require('../../../assets/icon.png'),
    badgeTone: 'primary',
    category: 'restaurantes',
    merchantId: '1',
  },
  {
    id: 'promo-2',
    badge: 'Supermercado',
    title: 'Envío Gratis en tu primera compra',
    image: require('../../../assets/icon.png'),
    badgeTone: 'tertiary',
    category: 'tiendas',
  },
  {
    id: 'promo-3',
    badge: '2x1',
    title: '2x1 en Rolls seleccionados',
    image: require('../../../assets/icon.png'),
    badgeTone: 'tertiary',
    category: 'restaurantes',
  },
  {
    id: 'promo-4',
    badge: 'Combo',
    title: 'Familiar de pollo + gaseosa desde S/ 39.90',
    image: require('../../../assets/icon.png'),
    badgeTone: 'primary',
    category: 'restaurantes',
  },
  {
    id: 'promo-5',
    badge: 'Salud',
    title: '20% dscto en vitaminas y suplementos',
    image: require('../../../assets/icon.png'),
    badgeTone: 'primary',
    category: 'farmacias',
  },
]

function filterToCategory(f: PromotionsFilter) {
  switch (f) {
    case 'Restaurantes': return 'restaurantes'
    case 'Tiendas': return 'tiendas'
    case 'Farmacias': return 'farmacias'
    case 'Licorerías': return 'licorerias'
    default: return undefined
  }
}

export const PromotionsScreen = () => {
  const navigation = useNavigation<NavigationProp>()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<PromotionsFilter>('Todos')

  const filteredPromotions = useMemo(() => {
    const normalizedQuery = query.toLowerCase().trim()
    return PROMOTIONS_DATA.filter((p) => {
      if (filter !== 'Todos' && p.category !== filterToCategory(filter)) return false
      return p.title.toLowerCase().includes(normalizedQuery)
    })
  }, [query, filter])

  return (
    <View style={styles.container}>
      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.searchContainer}>
          <View style={[styles.searchBar, clayShadow]}>
            <Ionicons name="search-outline" size={20} color={Colors.textDisabled} />
            <Text style={styles.searchPlaceholder}>Buscar promociones...</Text>
          </View>
        </View>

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

        <View style={styles.countContainer}>
          <Text style={styles.countText}>
            {filteredPromotions.length} promociones encontradas
          </Text>
        </View>

        <View style={styles.promosList}>
          {filteredPromotions.map((promo) => (
            <TouchableOpacity
              key={promo.id}
              style={[styles.promoCard, clayShadow]}
              onPress={() => promo.merchantId && navigation.navigate('Merchant', { id: promo.merchantId })}
              activeOpacity={0.7}
            >
              <Image source={promo.image} style={styles.promoImage} resizeMode="cover" />
              <View style={styles.promoOverlay} />
              <View style={styles.promoContent}>
                <View style={[
                  styles.promoBadge,
                  { backgroundColor: promo.badgeTone === 'primary' ? Colors.primary : Colors.success }
                ]}>
                  <Text style={styles.promoBadgeText}>{promo.badge}</Text>
                </View>
                <Text style={styles.promoTitle}>{promo.title}</Text>
              </View>
            </TouchableOpacity>
          ))}
          {filteredPromotions.length === 0 && (
            <Text style={styles.emptyText}>No se encontraron promociones.</Text>
          )}
        </View>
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
  searchPlaceholder: {
    ...typography.body,
    color: Colors.textDisabled,
    flex: 1,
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
  },
  promoOverlay: {
    // `StyleSheet.absoluteFillObject` no existe en React Native 0.85. Spread de
    // `undefined` no revienta: el overlay se quedaba sin posición absoluta y en
    // vez de tapar la imagen se apilaba debajo.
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
  emptyText: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    paddingVertical: spacing.xxl,
  },
})
