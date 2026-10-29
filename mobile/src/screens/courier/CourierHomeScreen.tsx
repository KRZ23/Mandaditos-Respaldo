import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  FlatList,
  RefreshControl,
  useWindowDimensions,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, useFocusEffect, DrawerActions } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { ScreenState } from '../../components/ScreenState'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import { ModuleSwitchFAB } from '../../components/ModuleSwitchFAB'
import type { CourierStackParamList } from '../../types/navigation'
import { useDragToScroll } from '../../hooks/useDragToScroll'
import { useDeviceLocation } from '../../hooks/useDeviceLocation'
import { MerchantPhoto } from '../../components/MerchantPhoto'
import { useCourierStore } from '../../store/courierStore'
import { useAuthStore } from '../../store/authStore'
import { UserAvatar } from '../../components/UserAvatar'
import { useProfilePhoto } from '../../hooks/useProfilePhoto'
import { responsiveCardWidth } from '../../utils/responsive'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { MerchantListItem } from '../../services'
import { useBottomSpace } from '../../hooks/useBottomSpace'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList>

const CARD_GAP = 12

const categories = [
  { id: 'restaurantes', name: 'Restaurantes', icon: 'restaurant-outline', color: Colors.primary },
  { id: 'tiendas', name: 'Tiendas', icon: 'storefront-outline', color: Colors.info },
  { id: 'farmacias', name: 'Farmacias', icon: 'medkit-outline', color: Colors.success },
  { id: 'licorerias', name: 'Licorerías', icon: 'wine-outline', color: '#9333EA' },
]

/** Cuántos comercios se pintan en "Cerca de ti" antes de mandar a la lista completa. */
const CERCANOS_VISIBLES = 6

const NOMBRE_POR_KIND: Record<string, string> = {
  restaurantes: 'Restaurantes',
  tiendas: 'Tiendas',
  farmacias: 'Farmacias',
  licorerias: 'Licorerías',
}

function formatearDistancia(km: number): string {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`
}

export const CourierHomeScreen = () => {
  const bottomSpace = useBottomSpace()
  const navigation = useNavigation<NavigationProp>()
  const user = useAuthStore((s) => s.user)
  const { ocupado: subiendoFoto, elegirOrigen } = useProfilePhoto()
  const [query, setQuery] = useState('')
  const { scrollRef: promosScrollRef } = useDragToScroll()
  const { scrollRef: featuredScrollRef } = useDragToScroll()
  const { width: screenW } = useWindowDimensions()
  const insets = useSafeAreaInsets()

  const { location } = useDeviceLocation()
  const fetchMerchants = useCourierStore((s) => s.fetchMerchants)
  const refreshMerchants = useCourierStore((s) => s.refreshMerchants)
  const preload = useCourierStore((s) => s.preload)
  const merchantsLoading = useCourierStore((s) => s.merchantsLoading)
  const merchantsCache = useCourierStore((s) => s.merchantsCache)
  const [merchants, setMerchants] = useState<MerchantListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onRefresh = useCallback(async () => {
    if (!location) return
    setRefreshing(true)
    try {
      const data = await refreshMerchants(location.latitude, location.longitude)
      setMerchants(data)
      setError(null)
    } catch (err: any) {
      setError(err?.message || 'Error al actualizar')
    } finally {
      setRefreshing(false)
    }
  }, [location, refreshMerchants])

  // Preload en background tan pronto como location esté disponible
  useEffect(() => {
    if (!location) return
    preload(location.latitude, location.longitude)
  }, [location, preload])

  useEffect(() => {
    if (!location) return
    let cancelled = false
    // Si hay cache, mostrarlo ya sin spinner
    const key = `${location.latitude.toFixed(3)},${location.longitude.toFixed(3)}`
    const cached = merchantsCache.get(key)
    if (cached && cached.length > 0) {
      setMerchants(cached)
      setLoading(false)
    } else {
      setLoading(true)
    }
    fetchMerchants(location.latitude, location.longitude)
      .then((data) => { if (!cancelled) setMerchants(data) })
      .catch((err) => { if (!cancelled) setError(err?.message || 'No pudimos cargar los comercios') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [location, fetchMerchants])

  // El catálogo cambia desde afuera: comercios que abren, cierran o publican
  // promociones. Al entrar se relee ignorando la caché, igual que el gesto de
  // arrastre; el efecto de montaje sigue pintando lo cacheado para no dejar la
  // pantalla en blanco mientras tanto.
  useFocusEffect(
    useCallback(() => {
      if (!location) return
      refreshMerchants(location.latitude, location.longitude)
        .then(setMerchants)
        .catch(() => {})
    }, [location, refreshMerchants]),
  )

  const isSearching = query.trim().length >= 2

  // La búsqueda es local sobre lo ya cargado: son los comercios que reparten
  // hasta acá, que es exactamente el universo que le sirve al cliente.
  const searchResults = useMemo(() => {
    if (!isSearching) return []
    const texto = query.toLowerCase().trim()
    return merchants.filter((m) => m.name.toLowerCase().includes(texto))
  }, [merchants, query, isSearching])

  /** Destacados: los que tienen promoción viva. Si no hay ninguna, los más cercanos. */
  const featured = useMemo(() => {
    const conPromo = merchants.filter((m) => m.promoCount > 0)
    return (conPromo.length > 0 ? conPromo : merchants).slice(0, 8)
  }, [merchants])

  const nearby = useMemo(() => merchants.slice(0, CERCANOS_VISIBLES), [merchants])

  /** El carrusel sale de las promos reales de cada comercio, no de tarjetas fijas. */
  const promotions = useMemo(
    () => merchants.filter((m) => m.promoCount > 0).slice(0, 5),
    [merchants],
  )

  const renderCategory = ({ item }: { item: typeof categories[0] }) => (
    <TouchableOpacity accessibilityRole="button"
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
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <View style={styles.headerTop}>
          {/* Abre el menú del módulo. Antes saltaba directo a Mandados: el
              mismo icono que en el resto de la app, con otro comportamiento.
              Volver a Mandados es ahora un ítem del propio menú. */}
          <TouchableOpacity
            style={styles.menuButton}
            onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
            accessibilityRole="button"
            accessibilityLabel="Abrir menú"
          >
            <Ionicons name="menu" size={24} color={Colors.textPrimary} />
          </TouchableOpacity>
          {/* Ciclo 64. Courier no tiene pantalla de perfil propia —es el mismo
              usuario del módulo de mandados—, así que el avatar hace acá lo
              único que tendría sentido hacer desde una portada: cambiar la
              foto. El icono promete lo que cumple. */}
          <TouchableOpacity
            style={styles.avatarButton}
            onPress={elegirOrigen}
            disabled={subiendoFoto}
            accessibilityRole="button"
            accessibilityLabel="Mi foto de perfil"
          >
            <UserAvatar
              userId={user?.id}
              photoFileName={user?.photoFileName}
              firstName={user?.firstName}
              lastName={user?.lastName}
              size={40}
            />
          </TouchableOpacity>
          <View style={styles.headerTitle}>
            <Text style={styles.greeting} numberOfLines={1}>
              Courier
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              ¿Qué se te antoja?
            </Text>
          </View>
          <TouchableOpacity accessibilityLabel="Mis pedidos" accessibilityRole="button"
            style={styles.ordersButton}
            onPress={() => navigation.navigate('CourierOrders')}
          >
            <Ionicons name="receipt-outline" size={24} color={Colors.primary} />
          </TouchableOpacity>
          <TouchableOpacity accessibilityLabel="Carrito" accessibilityRole="button"
            style={styles.cartButton}
            onPress={() => navigation.navigate('Cart')}
          >
            <Ionicons name="cart-outline" size={24} color={Colors.primary} />
          </TouchableOpacity>
        </View>

        <View style={[styles.searchBar, clayShadow]}>
          <Ionicons name="search-outline" size={20} color={Colors.textDisabled} />
          <TextInput
            style={styles.searchInput}
            placeholder="Buscar restaurantes o tiendas..."
            placeholderTextColor={Colors.textDisabled}
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
            autoCorrect={false}
          />
          {query.length > 0 && (
            <TouchableOpacity accessibilityLabel="Borrar búsqueda" accessibilityRole="button" onPress={() => setQuery('')} hitSlop={12}>
              <Ionicons name="close-circle" size={18} color={Colors.textDisabled} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <ScrollView
        style={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[Colors.primary]}
            tintColor={Colors.primary}
          />
        }
      >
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
                  <TouchableOpacity accessibilityRole="button"
                    key={commerce.id}
                    style={[styles.searchResultCard, clayShadow]}
                    onPress={() => navigation.navigate('Merchant', { id: commerce.id })}
                    activeOpacity={0.7}
                  >
                    <MerchantPhoto uri={commerce.logoFileName} style={styles.searchResultImage} iconSize={24} />
                    <View style={styles.searchResultInfo}>
                      <Text style={styles.searchResultName}>{commerce.name}</Text>
                      <Text style={styles.nearbyCategory}>
                        {NOMBRE_POR_KIND[commerce.kind] ?? commerce.kind}
                        {' • '}{formatearDistancia(commerce.distanceKm)}
                      </Text>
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

            <ScreenState
              variant="inline"
              loading={loading}
              error={error}
              onRetry={() => {
                if (location) fetchMerchants(location.latitude, location.longitude)
              }}
              isEmpty={merchants.length === 0}
              empty={{
                icon: 'storefront-outline',
                title: 'Sin comercios cerca',
                subtitle: 'Todavía no hay comercios que repartan hasta acá.',
              }}
            />

            {promotions.length > 0 && (
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Promociones</Text>
                <TouchableOpacity accessibilityRole="button" onPress={() => navigation.navigate('Promotions')}>
                  <Text style={styles.seeAll}>Ver todas</Text>
                </TouchableOpacity>
              </View>
              <ScrollView
                ref={promosScrollRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.promosContainer}
              >
                {promotions.map((promo) => (
                  <TouchableOpacity accessibilityRole="button"
                    key={promo.id}
                    style={[styles.promoCard, { width: responsiveCardWidth(screenW) }]}
                    onPress={() => navigation.navigate('Merchant', { id: promo.id })}
                    activeOpacity={0.7}
                  >
                    <MerchantPhoto
                      uri={promo.logoFileName}
                      style={styles.promoImage}
                      iconName="pricetags-outline"
                      iconSize={40}
                    />
                    <View style={styles.promoOverlay} />
                    <View style={styles.promoContent}>
                      <View style={[styles.promoBadge, { backgroundColor: Colors.primary }]}>
                        <Text style={styles.promoBadgeText}>
                          {promo.promoCount} promo{promo.promoCount > 1 ? 's' : ''}
                        </Text>
                      </View>
                      <Text style={styles.promoTitle}>{promo.name}</Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
            )}

            {featured.length > 0 && (
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Destacados</Text>
                <TouchableOpacity accessibilityRole="button" onPress={() => navigation.navigate('Comercios')}>
                  <Text style={styles.seeAll}>Ver todos</Text>
                </TouchableOpacity>
              </View>
              <ScrollView
                ref={featuredScrollRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.featuredContainer}
              >
                {featured.map((merchant) => (
                  <TouchableOpacity accessibilityRole="button"
                    key={merchant.id}
                    style={[styles.featuredCard, clayShadow]}
                    onPress={() => navigation.navigate('Merchant', { id: merchant.id })}
                    activeOpacity={0.7}
                  >
                    <MerchantPhoto uri={merchant.logoFileName} style={styles.featuredImage} />
                    <Text style={styles.featuredName} numberOfLines={1}>{merchant.name}</Text>
                    {/* Abierto/cerrado no viaja en el catálogo: eso lo resuelve la
                        pantalla del comercio, que sí consulta su disponibilidad. */}
                    <View style={[styles.statusBadge, { backgroundColor: Colors.chipBg }]}>
                      <Text style={[styles.statusText, { color: Colors.primaryText }]}>
                        {merchant.promoCount > 0
                          ? `${merchant.promoCount} promo${merchant.promoCount > 1 ? 's' : ''}`
                          : formatearDistancia(merchant.distanceKm)}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
            )}

            {nearby.length > 0 && (
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Cerca de ti</Text>
                <TouchableOpacity accessibilityRole="button" onPress={() => navigation.navigate('Comercios')}>
                  <Text style={styles.seeAll}>Ver todos</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.nearbyList}>
                {nearby.map((merchant) => (
                  <TouchableOpacity accessibilityRole="button"
                    key={merchant.id}
                    style={[styles.nearbyCard, clayShadow]}
                    onPress={() => navigation.navigate('Merchant', { id: merchant.id })}
                    activeOpacity={0.7}
                  >
                    <MerchantPhoto uri={merchant.logoFileName} style={styles.nearbyImage} iconSize={24} />
                    <View style={styles.nearbyInfo}>
                      <Text style={styles.nearbyName}>{merchant.name}</Text>
                      <Text style={styles.nearbyCategory}>
                        {NOMBRE_POR_KIND[merchant.kind] ?? merchant.kind}
                        {' • '}{formatearDistancia(merchant.distanceKm)}
                        {' • '}{merchant.prepMinutes} min
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
            )}
          </>
        )}

        <View style={{ height: bottomSpace.scroll }} />
      </ScrollView>
      <ModuleSwitchFAB target="mandados" />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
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
  headerTitle: {
    flex: 1,
    marginLeft: spacing.sm,
  },
  avatarButton: {
    marginLeft: spacing.sm,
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
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ordersButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.chipBg,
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
  searchInput: {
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
    color: Colors.primaryText,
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
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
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
    fontFamily: 'NunitoSans_700Bold',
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
    fontFamily: 'NunitoSans_700Bold',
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
})
