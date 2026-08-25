import React, { useMemo, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, FlatList, Image, Dimensions } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { useDragToScroll } from '../../hooks/useDragToScroll'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList>

const SCREEN_WIDTH = Dimensions.get('window').width
const CARD_WIDTH = SCREEN_WIDTH - 32
const CARD_GAP = 12

const categories = [
  { id: 'restaurantes', name: 'Restaurantes', icon: 'restaurant-outline', color: '#FF6B40' },
  { id: 'tiendas', name: 'Tiendas', icon: 'storefront-outline', color: '#3B82F6' },
  { id: 'farmacias', name: 'Farmacias', icon: 'medkit-outline', color: '#00BFA6' },
  { id: 'licorerias', name: 'Licorerías', icon: 'wine-outline', color: '#9333EA' },
]

const promotions = [
  { id: '1', badge: 'Promo', title: 'Hasta 30% dscto en Hamburguesas', image: require('../../../assets/icon.png'), badgeTone: 'primary' as const },
  { id: '2', badge: '2x1', title: '2x1 en Rolls seleccionados', image: require('../../../assets/icon.png'), badgeTone: 'tertiary' as const },
  { id: '3', badge: 'Combo', title: 'Familiar de pollo + gaseosa desde S/ 39.90', image: require('../../../assets/icon.png'), badgeTone: 'primary' as const },
]

const featuredMerchants = [
  { id: '1', name: 'Burger House', status: 'open' as const },
  { id: '2', name: 'Pizza Palace', status: 'open' as const },
  { id: '3', name: 'Sushi Express', status: 'closed' as const },
]

const nearbyMerchants = [
  { id: '4', name: 'Tacos El Güero', category: 'Restaurantes', status: 'open' as const },
  { id: '5', name: 'Café Central', category: 'Restaurantes', status: 'open' as const },
  { id: '6', name: 'Fresh Market', category: 'Tiendas', status: 'open' as const },
]

const allCommerces = [
  { id: '1', name: 'Burger House', status: 'open' as const, category: 'restaurantes' },
  { id: '2', name: 'Pizza Palace', status: 'open' as const, category: 'restaurantes' },
  { id: '3', name: 'Sushi Express', status: 'closed' as const, category: 'restaurantes' },
  { id: '4', name: 'Fresh Market', status: 'open' as const, category: 'tiendas' },
  { id: '5', name: 'Farmacia Central', status: 'open' as const, category: 'farmacias' },
  { id: '6', name: 'Vinoteca Premium', status: 'closed' as const, category: 'licorerias' },
]

export const CourierHomeScreen = () => {
  const navigation = useNavigation<NavigationProp>()
  const [query, setQuery] = useState('')
  const { scrollRef: promosScrollRef } = useDragToScroll()
  const { scrollRef: featuredScrollRef } = useDragToScroll()

  const isSearching = query.trim().length >= 2

  const searchResults = useMemo(() => {
    if (!isSearching) return []
    const normalizedQuery = query.toLowerCase().trim()
    return allCommerces.filter((c) => c.name.toLowerCase().includes(normalizedQuery))
  }, [query, isSearching])

  const renderCategory = ({ item }: { item: typeof categories[0] }) => (
    <TouchableOpacity
      style={[styles.categoryCard, clayShadow]}
      onPress={() => navigation.navigate('Category', { type: item.id })}
      activeOpacity={0.7}
    >
      <View style={[styles.categoryIcon, { backgroundColor: item.color + '20' }]}>
        <Ionicons name={item.icon as any} size={28} color={item.color} />
      </View>
      <Text style={styles.categoryName}>{item.name}</Text>
    </TouchableOpacity>
  )

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <TouchableOpacity style={styles.menuButton} onPress={() => navigation.navigate('Comercios')}>
            <Ionicons name="menu-outline" size={24} color={Colors.textPrimary} />
          </TouchableOpacity>
          <View style={styles.headerTitle}>
            <Text style={styles.greeting}>Courier</Text>
            <Text style={styles.subtitle}>¿Qué se te antoja?</Text>
          </View>
          <TouchableOpacity
            style={styles.ordersButton}
            onPress={() => navigation.navigate('CourierOrders')}
          >
            <Ionicons name="receipt-outline" size={24} color={Colors.primary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.cartButton}
            onPress={() => navigation.navigate('Cart')}
          >
            <Ionicons name="cart-outline" size={24} color={Colors.primary} />
          </TouchableOpacity>
        </View>

        <View style={[styles.searchBar, clayShadow]}>
          <Ionicons name="search-outline" size={20} color={Colors.textDisabled} />
          <Text style={styles.searchPlaceholder}>Buscar restaurantes o tiendas...</Text>
        </View>
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        {isSearching ? (
          <View style={styles.searchResults}>
            <Text style={styles.searchResultsTitle}>
              Resultados para "{query.trim()}"
            </Text>
            {searchResults.length === 0 ? (
              <Text style={styles.emptyText}>No se encontraron comercios.</Text>
            ) : (
              <View style={styles.searchResultsList}>
                {searchResults.map((commerce) => (
                  <TouchableOpacity
                    key={`${commerce.category}-${commerce.id}`}
                    style={[styles.searchResultCard, clayShadow]}
                    onPress={() => navigation.navigate('Merchant', { id: commerce.id })}
                    activeOpacity={0.7}
                  >
                    <View style={styles.searchResultImage}>
                      <Ionicons name="storefront-outline" size={24} color={Colors.textDisabled} />
                    </View>
                    <View style={styles.searchResultInfo}>
                      <Text style={styles.searchResultName}>{commerce.name}</Text>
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
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        ) : (
          <>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Categorías</Text>
              <FlatList
                data={categories}
                renderItem={renderCategory}
                keyExtractor={(item) => item.id}
                numColumns={2}
                columnWrapperStyle={styles.categoryRow}
                scrollEnabled={false}
              />
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Promociones</Text>
              <ScrollView
                ref={promosScrollRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.promosContainer}
              >
                {promotions.map((promo) => (
                  <TouchableOpacity
                    key={promo.id}
                    style={[styles.promoCard, { width: CARD_WIDTH }]}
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
              </ScrollView>
            </View>

            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Destacados</Text>
                <TouchableOpacity onPress={() => navigation.navigate('Comercios')}>
                  <Text style={styles.seeAll}>Ver todos</Text>
                </TouchableOpacity>
              </View>
              <ScrollView
                ref={featuredScrollRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.featuredContainer}
              >
                {featuredMerchants.map((merchant) => (
                  <TouchableOpacity
                    key={merchant.id}
                    style={[styles.featuredCard, clayShadow]}
                    onPress={() => navigation.navigate('Merchant', { id: merchant.id })}
                    activeOpacity={0.7}
                  >
                    <View style={styles.featuredImage}>
                      <Ionicons name="storefront-outline" size={32} color={Colors.textDisabled} />
                    </View>
                    <Text style={styles.featuredName} numberOfLines={1}>{merchant.name}</Text>
                    <View style={[
                      styles.statusBadge,
                      { backgroundColor: merchant.status === 'open' ? '#E8F8F5' : '#FEE2E2' }
                    ]}>
                      <Text style={[
                        styles.statusText,
                        { color: merchant.status === 'open' ? Colors.success : Colors.error }
                      ]}>
                        {merchant.status === 'open' ? 'Abierto' : 'Cerrado'}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>

            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Cerca de ti</Text>
                <TouchableOpacity onPress={() => navigation.navigate('Comercios')}>
                  <Text style={styles.seeAll}>Ver todos</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.nearbyList}>
                {nearbyMerchants.map((merchant) => (
                  <TouchableOpacity
                    key={merchant.id}
                    style={[styles.nearbyCard, clayShadow]}
                    onPress={() => navigation.navigate('Merchant', { id: merchant.id })}
                    activeOpacity={0.7}
                  >
                    <View style={styles.nearbyImage}>
                      <Ionicons name="storefront-outline" size={24} color={Colors.textDisabled} />
                    </View>
                    <View style={styles.nearbyInfo}>
                      <Text style={styles.nearbyName}>{merchant.name}</Text>
                      <Text style={styles.nearbyCategory}>{merchant.category}</Text>
                      <View style={[
                        styles.statusBadge,
                        { backgroundColor: merchant.status === 'open' ? '#E8F8F5' : '#FEE2E2' }
                      ]}>
                        <Text style={[
                          styles.statusText,
                          { color: merchant.status === 'open' ? Colors.success : Colors.error }
                        ]}>
                          {merchant.status === 'open' ? 'Abierto' : 'Cerrado'}
                        </Text>
                      </View>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </>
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
  header: {
    paddingTop: 60,
    paddingHorizontal: spacing.margin,
    paddingBottom: spacing.md,
    backgroundColor: Colors.surface,
    borderBottomLeftRadius: radius.xl,
    borderBottomRightRadius: radius.xl,
    ...clayShadow,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  menuButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    marginLeft: spacing.md,
  },
  greeting: {
    ...typography.headline,
    fontSize: 20,
  },
  subtitle: {
    ...typography.caption,
    color: Colors.textSecondary,
  },
  cartButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFF1ED',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ordersButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFF1ED',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.background,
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
  content: {
    flex: 1,
  },
  section: {
    paddingHorizontal: spacing.margin,
    marginTop: spacing.lg,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  sectionTitle: {
    ...typography.title,
    marginBottom: spacing.md,
  },
  seeAll: {
    ...typography.bodyBold,
    color: Colors.primary,
    marginBottom: spacing.md,
  },
  categoryRow: {
    gap: spacing.md,
  },
  categoryCard: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  categoryIcon: {
    width: 56,
    height: 56,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  categoryName: {
    ...typography.bodyBold,
    fontSize: 14,
  },
  promosContainer: {
    gap: CARD_GAP,
    paddingBottom: spacing.md,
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
  featuredContainer: {
    gap: spacing.sm,
    paddingBottom: spacing.md,
  },
  featuredCard: {
    width: 88,
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.sm,
    alignItems: 'center',
  },
  featuredImage: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  featuredName: {
    ...typography.small,
    fontSize: 11,
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  nearbyList: {
    gap: spacing.md,
  },
  nearbyCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
  },
  nearbyImage: {
    width: 64,
    height: 64,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  nearbyInfo: {
    flex: 1,
  },
  nearbyName: {
    ...typography.bodyBold,
    marginBottom: 2,
  },
  nearbyCategory: {
    ...typography.small,
    color: Colors.textSecondary,
    marginBottom: spacing.xs,
  },
  statusBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '600',
  },
  searchResults: {
    paddingHorizontal: spacing.margin,
    paddingTop: spacing.md,
  },
  searchResultsTitle: {
    ...typography.headline,
    fontSize: 18,
    marginBottom: spacing.md,
  },
  searchResultsList: {
    gap: spacing.md,
  },
  searchResultCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
  },
  searchResultImage: {
    width: 64,
    height: 64,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  searchResultInfo: {
    flex: 1,
  },
  searchResultName: {
    ...typography.bodyBold,
    marginBottom: spacing.xs,
  },
  emptyText: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    paddingVertical: spacing.xxl,
  },
  bottomSpacer: {
    height: spacing.xl,
  },
})
