import React, { useMemo, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Image } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList>

type CommerceItem = {
  id: string
  name: string
  image: any
  status: 'open' | 'closed'
  category: string
  merchantId?: string
}

const COMMERCE_FILTERS = ['Todos', 'Restaurantes', 'Tiendas', 'Farmacias', 'Licorerías'] as const
type CommerceFilter = (typeof COMMERCE_FILTERS)[number]

const ALL_COMMERCES: CommerceItem[] = [
  { id: '1', name: 'Burger House', image: require('../../../assets/icon.png'), status: 'open', category: 'restaurantes', merchantId: '1' },
  { id: '2', name: 'Pizza Palace', image: require('../../../assets/icon.png'), status: 'open', category: 'restaurantes', merchantId: '2' },
  { id: '3', name: 'Sushi Express', image: require('../../../assets/icon.png'), status: 'closed', category: 'restaurantes', merchantId: '3' },
  { id: '4', name: 'Fresh Market', image: require('../../../assets/icon.png'), status: 'open', category: 'tiendas', merchantId: '4' },
  { id: '5', name: 'Farmacia Central', image: require('../../../assets/icon.png'), status: 'open', category: 'farmacias', merchantId: '5' },
  { id: '6', name: 'Vinoteca Premium', image: require('../../../assets/icon.png'), status: 'closed', category: 'licorerias', merchantId: '6' },
  { id: '7', name: 'Tacos El Güero', image: require('../../../assets/icon.png'), status: 'open', category: 'restaurantes', merchantId: '7' },
  { id: '8', name: 'La Parrilla', image: require('../../../assets/icon.png'), status: 'open', category: 'restaurantes', merchantId: '8' },
  { id: '9', name: 'Minimarket 24h', image: require('../../../assets/icon.png'), status: 'open', category: 'tiendas', merchantId: '9' },
  { id: '10', name: 'Super Express', image: require('../../../assets/icon.png'), status: 'open', category: 'tiendas', merchantId: '10' },
  { id: '11', name: 'Farmacia Salud', image: require('../../../assets/icon.png'), status: 'open', category: 'farmacias', merchantId: '11' },
  { id: '12', name: 'El Bodegón', image: require('../../../assets/icon.png'), status: 'open', category: 'licorerias', merchantId: '12' },
]

function filterToCategory(f: CommerceFilter) {
  switch (f) {
    case 'Restaurantes': return 'restaurantes'
    case 'Tiendas': return 'tiendas'
    case 'Farmacias': return 'farmacias'
    case 'Licorerías': return 'licorerias'
    default: return undefined
  }
}

export const ComerciosScreen = () => {
  const navigation = useNavigation<NavigationProp>()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<CommerceFilter>('Todos')

  const filteredCommerces = useMemo(() => {
    const normalizedQuery = query.toLowerCase().trim()
    return ALL_COMMERCES.filter((c) => {
      if (filter !== 'Todos' && c.category !== filterToCategory(filter)) return false
      return c.name.toLowerCase().includes(normalizedQuery)
    })
  }, [query, filter])

  return (
    <View style={styles.container}>
      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.searchContainer}>
          <View style={[styles.searchBar, clayShadow]}>
            <Ionicons name="search-outline" size={20} color={Colors.textDisabled} />
            <Text style={styles.searchPlaceholder}>Buscar comercios...</Text>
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
          <Text style={styles.countText}>
            {filteredCommerces.length} comercios encontrados
          </Text>
        </View>

        <View style={styles.grid}>
          {filteredCommerces.map((commerce) => (
            <TouchableOpacity
              key={`${commerce.category}-${commerce.id}`}
              style={[styles.commerceCard, clayShadow]}
              onPress={() => commerce.merchantId && navigation.navigate('Merchant', { id: commerce.merchantId })}
              activeOpacity={0.7}
            >
              <View style={styles.commerceImageContainer}>
                <Image source={commerce.image} style={styles.commerceImage} resizeMode="cover" />
              </View>
              <Text style={styles.commerceName} numberOfLines={1}>{commerce.name}</Text>
              <View style={[
                styles.statusBadge,
                { backgroundColor: commerce.status === 'open' ? '#E8F8F5' : '#FEE2E2' }
              ]}>
                <Text style={[
                  styles.statusText,
                  { color: commerce.status === 'open' ? Colors.success : Colors.error }
                ]}>
                  {commerce.status === 'open' ? 'Abierto' : 'Cerrado'}
                </Text>
              </View>
            </TouchableOpacity>
          ))}
          {filteredCommerces.length === 0 && (
            <Text style={styles.emptyText}>No se encontraron comercios.</Text>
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
  },
  commerceImage: {
    width: 64,
    height: 64,
  },
  commerceName: {
    ...typography.small,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  statusBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  statusText: {
    fontSize: 10,
    fontWeight: '600',
  },
  emptyText: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    paddingVertical: spacing.xxl,
    width: '100%',
  },
})
