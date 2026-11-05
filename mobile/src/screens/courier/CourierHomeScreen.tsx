import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  RefreshControl,
  useWindowDimensions,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, useFocusEffect, DrawerActions, CommonActions } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { ScreenState } from '../../components/ScreenState'
import { CourierHomeSkeleton } from '../../components/skeleton'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { useDragToScroll } from '../../hooks/useDragToScroll'
import { useDeviceLocation } from '../../hooks/useDeviceLocation'
import { MerchantPhoto } from '../../components/MerchantPhoto'
import { useCourierStore } from '../../store/courierStore'
import { useAuthStore } from '../../store/authStore'
import { useCartStore } from '../../store/cartStore'
import { UserAvatar } from '../../components/UserAvatar'
import { useProfilePhoto } from '../../hooks/useProfilePhoto'
import { responsiveCardWidth } from '../../utils/responsive'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { MerchantListItem } from '../../services'
import { useBottomSpace } from '../../hooks/useBottomSpace'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList>

const CARD_GAP = 12

const CATEGORIES = [
  { id: 'restaurantes', name: 'Restaurantes', icon: 'restaurant-outline' as const, color: Colors.primary, bg: Colors.chipBg },
  { id: 'tiendas', name: 'Tiendas', icon: 'storefront-outline' as const, color: Colors.info, bg: Colors.infoBg },
  { id: 'farmacias', name: 'Farmacias', icon: 'medkit-outline' as const, color: Colors.success, bg: Colors.successBg },
  { id: 'licorerias', name: 'Licorerías', icon: 'wine-outline' as const, color: Colors.error, bg: Colors.errorBg },
]

const QUICK_FILTERS = [
  { id: 'all', label: 'Todos', icon: 'sparkles-outline' as const },
  { id: 'promo', label: 'Con ofertas', icon: 'pricetag-outline' as const },
  { id: 'cerca', label: 'Más cercanos', icon: 'navigate-outline' as const },
  { id: 'rapido', label: 'Más rápidos', icon: 'flash-outline' as const },
] as const

type FilterId = (typeof QUICK_FILTERS)[number]['id']

const NOMBRE_POR_KIND: Record<string, string> = {
  restaurantes: 'Restaurante',
  tiendas: 'Tienda',
  farmacias: 'Farmacia',
  licorerias: 'Licorería',
}

function formatearDistancia(km: number): string {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`
}

export const CourierHomeScreen = () => {
  const bottomSpace = useBottomSpace()
  const navigation = useNavigation<NavigationProp>()
  const user = useAuthStore((s) => s.user)
  const cartCount = useCartStore((s) => s.items.reduce((sum, item) => sum + item.quantity, 0))
  const { ocupado: subiendoFoto, elegirOrigen } = useProfilePhoto()
  const [query, setQuery] = useState('')
  const [activeFilter, setActiveFilter] = useState<FilterId>('all')
  const { scrollRef: promosScrollRef } = useDragToScroll()
  const { scrollRef: featuredScrollRef } = useDragToScroll()
  const { width: screenW } = useWindowDimensions()
  const insets = useSafeAreaInsets()

  const { location } = useDeviceLocation()
  const fetchMerchants = useCourierStore((s) => s.fetchMerchants)
  const refreshMerchants = useCourierStore((s) => s.refreshMerchants)
  const preload = useCourierStore((s) => s.preload)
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
      setError(err?.message || 'Error al actualizar comercios')
    } finally {
      setRefreshing(false)
    }
  }, [location, refreshMerchants])

  useEffect(() => {
    if (!location) return
    preload(location.latitude, location.longitude)
  }, [location, preload])

  useEffect(() => {
    if (!location) return
    let cancelled = false
    const key = `${location.latitude.toFixed(3)},${location.longitude.toFixed(3)}`
    const cached = merchantsCache.get(key)
    if (cached && cached.length > 0) {
      setMerchants(cached)
      setLoading(false)
    } else {
      setLoading(true)
    }
    fetchMerchants(location.latitude, location.longitude)
      .then((data) => {
        if (!cancelled) setMerchants(data)
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || 'No pudimos cargar los comercios')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [location, fetchMerchants])

  useFocusEffect(
    useCallback(() => {
      if (!location) return
      refreshMerchants(location.latitude, location.longitude)
        .then(setMerchants)
        .catch(() => {})
    }, [location, refreshMerchants]),
  )

  const isSearching = query.trim().length >= 2

  const searchResults = useMemo(() => {
    if (!isSearching) return []
    const texto = query.toLowerCase().trim()
    return merchants.filter(
      (m) =>
        m.name.toLowerCase().includes(texto) ||
        (NOMBRE_POR_KIND[m.kind] ?? m.kind).toLowerCase().includes(texto) ||
        m.address.toLowerCase().includes(texto),
    )
  }, [merchants, query, isSearching])

  /** Destacados: con promoción o mayor cercanía. */
  const featured = useMemo(() => {
    const conPromo = merchants.filter((m) => m.promoCount > 0)
    return (conPromo.length > 0 ? conPromo : merchants).slice(0, 6)
  }, [merchants])

  /** Promociones reales con ofertas activas. */
  const promotions = useMemo(
    () => merchants.filter((m) => m.promoCount > 0).slice(0, 5),
    [merchants],
  )

  /** Cerca de ti filtrado por el chip activo. */
  const filteredNearby = useMemo(() => {
    let list = [...merchants]
    if (activeFilter === 'promo') {
      list = list.filter((m) => m.promoCount > 0)
    } else if (activeFilter === 'cerca') {
      list.sort((a, b) => a.distanceKm - b.distanceKm)
    } else if (activeFilter === 'rapido') {
      list.sort((a, b) => a.prepMinutes - b.prepMinutes)
    }
    return list.slice(0, 8)
  }, [merchants, activeFilter])

  return (
    <View style={styles.container}>
      {/* Header Contextual */}
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <View style={styles.headerTop}>
          <View style={styles.headerLeftGroup}>
            <TouchableOpacity
              style={styles.menuButton}
              onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
              accessibilityRole="button"
              accessibilityLabel="Abrir menú"
            >
              <Ionicons name="menu" size={22} color={Colors.textPrimary} />
            </TouchableOpacity>

            <View style={styles.locationBadge}>
              <Ionicons name="location-sharp" size={13} color={Colors.primary} />
              <Text style={styles.locationCity} numberOfLines={1}>
                Paita, Perú
              </Text>
            </View>
          </View>

          <View style={styles.headerRightGroup}>
            <TouchableOpacity
              accessibilityLabel="Mis pedidos"
              accessibilityRole="button"
              style={styles.iconButton}
              onPress={() => navigation.navigate('CourierOrders')}
            >
              <Ionicons name="receipt-outline" size={20} color={Colors.textPrimary} />
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityLabel="Carrito de compras"
              accessibilityRole="button"
              style={styles.iconButton}
              onPress={() => navigation.navigate('Cart')}
            >
              <Ionicons name="cart-outline" size={20} color={Colors.primary} />
              {cartCount > 0 && (
                <View style={styles.cartBadge}>
                  <Text style={styles.cartBadgeText}>{cartCount > 9 ? '9+' : cartCount}</Text>
                </View>
              )}
            </TouchableOpacity>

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
                size={36}
              />
            </TouchableOpacity>
          </View>
        </View>

        {/* Buscador Integrado */}
        <View style={[styles.searchBar, clayShadow]}>
          <Ionicons name="search-outline" size={18} color={Colors.primary} />
          <TextInput
            style={styles.searchInput}
            placeholder="Buscar pollerías, cevicherías, tiendas..."
            placeholderTextColor={Colors.textDisabled}
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
            autoCorrect={false}
          />
          {query.length > 0 && (
            <TouchableOpacity
              accessibilityLabel="Borrar búsqueda"
              accessibilityRole="button"
              onPress={() => setQuery('')}
              hitSlop={12}
            >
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
              <Text style={styles.emptyText}>
                No encontramos comercios que coincidan con tu búsqueda.
              </Text>
            ) : (
              <View style={styles.searchResultsList}>
                {searchResults.map((commerce) => (
                  <TouchableOpacity
                    accessibilityRole="button"
                    key={commerce.id}
                    style={[styles.searchResultCard, clayShadow]}
                    onPress={() => navigation.navigate('Merchant', { id: commerce.id })}
                    activeOpacity={0.75}
                  >
                    <MerchantPhoto
                      uri={commerce.logoFileName}
                      style={styles.searchResultImage}
                      iconSize={26}
                    />
                    <View style={styles.searchResultInfo}>
                      <View style={styles.searchResultHeaderRow}>
                        <Text style={styles.searchResultName} numberOfLines={1}>
                          {commerce.name}
                        </Text>
                        {commerce.promoCount > 0 && (
                          <View style={styles.promoTagSmall}>
                            <Text style={styles.promoTagSmallText}>{commerce.promoCount} promo</Text>
                          </View>
                        )}
                      </View>
                      <Text style={styles.nearbyCategory}>
                        {NOMBRE_POR_KIND[commerce.kind] ?? commerce.kind}
                        {' • '}{formatearDistancia(commerce.distanceKm)}
                        {' • '}{commerce.prepMinutes} min
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={Colors.textDisabled} />
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        ) : (
          <>
            {/* Banner Recíproco para volver a Mandados */}
            <View style={styles.bannerWrapper}>
              <TouchableOpacity
                style={[styles.mandadosBanner, clayShadow]}
                onPress={() => navigation.dispatch(CommonActions.navigate({ name: 'ClientTabs' }))}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Ir a Mandados y traslados"
              >
                <View style={styles.mandadosBannerLeft}>
                  <View style={styles.mandadosBannerIcon}>
                    <Ionicons name="bicycle" size={18} color={Colors.success} />
                  </View>
                  <View style={styles.mandadosBannerTextWrap}>
                    <Text style={styles.mandadosBannerTitle}>¿Necesitas enviar un paquete?</Text>
                    <Text style={styles.mandadosBannerSubtitle}>
                      Pide un repartidor por mandado o encargo
                    </Text>
                  </View>
                </View>
                <View style={styles.mandadosBannerBtn}>
                  <Text style={styles.mandadosBannerBtnText}>Mandados</Text>
                  <Ionicons name="arrow-forward" size={12} color={Colors.successText} />
                </View>
              </TouchableOpacity>
            </View>

            {/* Categorías: Tira horizontal compacta (sin IA-slop de bloques gigantes) */}
            <View style={styles.categoriesWrapper}>
              <View style={styles.categoriesRow}>
                {CATEGORIES.map((cat) => (
                  <TouchableOpacity
                    accessibilityRole="button"
                    key={cat.id}
                    style={[styles.categoryTile, clayShadow]}
                    onPress={() => navigation.navigate('Category', { type: cat.id })}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.categoryTileIcon, { backgroundColor: cat.bg }]}>
                      <Ionicons name={cat.icon} size={22} color={cat.color} />
                    </View>
                    <Text style={styles.categoryTileName} numberOfLines={1}>
                      {cat.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* Chips de filtro rápido */}
            <View style={styles.filtersWrapper}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterChipsContainer}
              >
                {QUICK_FILTERS.map((f) => {
                  const isSelected = activeFilter === f.id
                  return (
                    <TouchableOpacity
                      key={f.id}
                      style={[styles.filterChip, isSelected && styles.filterChipActive]}
                      onPress={() => setActiveFilter(f.id)}
                      activeOpacity={0.7}
                    >
                      <Ionicons
                        name={f.icon}
                        size={13}
                        color={isSelected ? Colors.white : Colors.textSecondary}
                      />
                      <Text
                        style={[
                          styles.filterChipText,
                          isSelected && styles.filterChipTextActive,
                        ]}
                      >
                        {f.label}
                      </Text>
                    </TouchableOpacity>
                  )
                })}
              </ScrollView>
            </View>

            <ScreenState
              variant="inline"
              loading={loading}
              skeleton={<CourierHomeSkeleton />}
              error={error}
              onRetry={() => {
                if (location) fetchMerchants(location.latitude, location.longitude)
              }}
              isEmpty={merchants.length === 0}
              empty={{
                icon: 'storefront-outline',
                title: 'Sin comercios en esta zona',
                subtitle: 'Aún no hay restaurantes o tiendas que repartan hasta acá.',
              }}
            />

            {/* Promociones Hero */}
            {promotions.length > 0 && (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <View style={styles.sectionTitleRow}>
                    <Ionicons name="flame" size={18} color={Colors.primary} />
                    <Text style={styles.sectionTitle}>Promociones de hoy</Text>
                  </View>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => navigation.navigate('Promotions')}
                  >
                    <Text style={styles.seeAll}>Ver todas ({promotions.length})</Text>
                  </TouchableOpacity>
                </View>
                <ScrollView
                  ref={promosScrollRef}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.promosContainer}
                >
                  {promotions.map((promo) => (
                    <TouchableOpacity
                      accessibilityRole="button"
                      key={promo.id}
                      style={[
                        styles.promoCard,
                        { width: responsiveCardWidth(screenW) },
                        clayShadow,
                      ]}
                      onPress={() => navigation.navigate('Merchant', { id: promo.id })}
                      activeOpacity={0.8}
                    >
                      <MerchantPhoto
                        uri={promo.logoFileName}
                        style={styles.promoImage}
                        iconName="pricetags-outline"
                        iconSize={36}
                      />
                      <View style={styles.promoOverlay} />
                      <View style={styles.promoContent}>
                        <View style={styles.promoBadge}>
                          <Ionicons name="pricetag" size={10} color={Colors.white} />
                          <Text style={styles.promoBadgeText}>
                            {promo.promoCount} OFERTA{promo.promoCount > 1 ? 'S' : ''}
                          </Text>
                        </View>
                        <Text style={styles.promoTitle} numberOfLines={1}>
                          {promo.name}
                        </Text>
                        <View style={styles.promoFooterRow}>
                          <Text style={styles.promoSub}>
                            ⏱ ~{promo.prepMinutes} min • 📍 {formatearDistancia(promo.distanceKm)}
                          </Text>
                          <View style={styles.promoCtaBtn}>
                            <Text style={styles.promoCtaText}>Ver carta</Text>
                            <Ionicons name="chevron-forward" size={12} color={Colors.white} />
                          </View>
                        </View>
                      </View>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}

            {/* Comercios Destacados */}
            {featured.length > 0 && (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <View style={styles.sectionTitleRow}>
                    <Ionicons name="star" size={16} color={Colors.warning} />
                    <Text style={styles.sectionTitle}>Destacados</Text>
                  </View>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => navigation.navigate('Comercios')}
                  >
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
                    <TouchableOpacity
                      accessibilityRole="button"
                      key={merchant.id}
                      style={[styles.featuredCard, clayShadow]}
                      onPress={() => navigation.navigate('Merchant', { id: merchant.id })}
                      activeOpacity={0.8}
                    >
                      <View style={styles.featuredImageWrap}>
                        <MerchantPhoto
                          uri={merchant.logoFileName}
                          style={styles.featuredImage}
                          iconSize={28}
                        />
                        <View style={styles.featuredTimeBadge}>
                          <Ionicons name="time-outline" size={10} color={Colors.textPrimary} />
                          <Text style={styles.featuredTimeText}>{merchant.prepMinutes} min</Text>
                        </View>
                      </View>
                      <View style={styles.featuredBody}>
                        <Text style={styles.featuredName} numberOfLines={1}>
                          {merchant.name}
                        </Text>
                        <Text style={styles.featuredKind} numberOfLines={1}>
                          {NOMBRE_POR_KIND[merchant.kind] ?? merchant.kind}
                        </Text>
                        <View style={styles.featuredFooter}>
                          <Ionicons name="navigate-outline" size={11} color={Colors.primary} />
                          <Text style={styles.featuredDistance}>
                            {formatearDistancia(merchant.distanceKm)}
                          </Text>
                        </View>
                      </View>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}

            {/* Lista Principal de Comercios */}
            {filteredNearby.length > 0 && (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <View style={styles.sectionTitleRow}>
                    <Ionicons name="storefront" size={16} color={Colors.primary} />
                    <Text style={styles.sectionTitle}>
                      {activeFilter === 'promo'
                        ? 'Locales con promociones'
                        : activeFilter === 'rapido'
                          ? 'Entregas más rápidas'
                          : 'Cerca de ti'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => navigation.navigate('Comercios')}
                  >
                    <Text style={styles.seeAll}>Ver todos</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.nearbyList}>
                  {filteredNearby.map((merchant) => (
                    <TouchableOpacity
                      accessibilityRole="button"
                      key={merchant.id}
                      style={[styles.nearbyCard, clayShadow]}
                      onPress={() => navigation.navigate('Merchant', { id: merchant.id })}
                      activeOpacity={0.8}
                    >
                      <MerchantPhoto
                        uri={merchant.logoFileName}
                        style={styles.nearbyImage}
                        iconSize={26}
                      />
                      <View style={styles.nearbyInfo}>
                        <View style={styles.nearbyHeaderRow}>
                          <Text style={styles.nearbyName} numberOfLines={1}>
                            {merchant.name}
                          </Text>
                          {merchant.promoCount > 0 && (
                            <View style={styles.nearbyPromoPill}>
                              <Text style={styles.nearbyPromoPillText}>
                                {merchant.promoCount} promo
                              </Text>
                            </View>
                          )}
                        </View>
                        <Text style={styles.nearbyCategory}>
                          {NOMBRE_POR_KIND[merchant.kind] ?? merchant.kind} •{' '}
                          {merchant.address || 'Paita'}
                        </Text>
                        <View style={styles.nearbyMetaRow}>
                          <View style={styles.nearbyMetaItem}>
                            <Ionicons name="time-outline" size={12} color={Colors.textSecondary} />
                            <Text style={styles.nearbyMetaText}>{merchant.prepMinutes} min</Text>
                          </View>
                          <Text style={styles.nearbyDot}>•</Text>
                          <View style={styles.nearbyMetaItem}>
                            <Ionicons
                              name="navigate-outline"
                              size={12}
                              color={Colors.textSecondary}
                            />
                            <Text style={styles.nearbyMetaText}>
                              {formatearDistancia(merchant.distanceKm)}
                            </Text>
                          </View>
                        </View>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={Colors.textDisabled} />
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}
          </>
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
    marginBottom: spacing.sm + 4,
  },
  headerLeftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  menuButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locationBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.chipBg,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
  },
  locationCity: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.primaryText,
    fontSize: 12,
  },
  headerRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  cartBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  cartBadgeText: {
    ...typography.small,
    fontSize: 10,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.white,
    lineHeight: 12,
  },
  avatarButton: {
    marginLeft: 2,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.background,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    gap: spacing.sm,
  },
  searchInput: {
    ...typography.body,
    fontSize: 13,
    color: Colors.textPrimary,
    flex: 1,
    paddingVertical: 0,
  },
  content: {
    flex: 1,
  },
  bannerWrapper: {
    paddingHorizontal: spacing.margin,
    marginTop: spacing.md,
  },
  mandadosBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: Colors.successBorder,
  },
  mandadosBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    marginRight: 8,
  },
  mandadosBannerIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.successBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mandadosBannerTextWrap: {
    flex: 1,
  },
  mandadosBannerTitle: {
    ...typography.bodyBold,
    fontSize: 13,
    color: Colors.textPrimary,
  },
  mandadosBannerSubtitle: {
    ...typography.caption,
    fontSize: 11,
    color: Colors.textSecondary,
  },
  mandadosBannerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.successBg,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  mandadosBannerBtnText: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    fontSize: 11,
    color: Colors.successText,
  },
  categoriesWrapper: {
    paddingHorizontal: spacing.margin,
    marginTop: spacing.md,
  },
  categoriesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  categoryTile: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    paddingVertical: 10,
    paddingHorizontal: 4,
    alignItems: 'center',
    gap: 6,
  },
  categoryTileIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryTileName: {
    ...typography.small,
    fontSize: 11,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  filtersWrapper: {
    marginTop: spacing.md,
  },
  filterChipsContainer: {
    paddingHorizontal: spacing.margin,
    gap: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  filterChipActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  filterChipText: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    fontSize: 12,
    color: Colors.textSecondary,
  },
  filterChipTextActive: {
    color: Colors.white,
  },
  section: {
    paddingHorizontal: spacing.margin,
    marginTop: spacing.lg,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm + 2,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionTitle: {
    ...typography.title,
    fontSize: 17,
  },
  seeAll: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.primaryText,
    fontSize: 12,
  },
  promosContainer: {
    gap: CARD_GAP,
    paddingBottom: spacing.sm,
  },
  promoCard: {
    height: 160,
    borderRadius: radius.xl,
    overflow: 'hidden',
    backgroundColor: Colors.surface,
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.primary,
    borderRadius: radius.full,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginBottom: 6,
  },
  promoBadgeText: {
    ...typography.small,
    color: Colors.white,
    fontSize: 10,
    fontFamily: 'NunitoSans_800ExtraBold',
    letterSpacing: 0.5,
  },
  promoTitle: {
    ...typography.bodyBold,
    color: Colors.white,
    fontSize: 16,
    textShadowColor: Colors.imageScrim,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  promoFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  promoSub: {
    ...typography.small,
    color: Colors.onPrimaryMuted,
    fontSize: 11,
    fontFamily: 'NunitoSans_600SemiBold',
  },
  promoCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: Colors.onPrimarySubtle,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  promoCtaText: {
    ...typography.small,
    fontSize: 10,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.white,
  },
  featuredContainer: {
    gap: spacing.sm + 2,
    paddingBottom: spacing.sm,
  },
  featuredCard: {
    width: 140,
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  featuredImageWrap: {
    width: '100%',
    height: 90,
    backgroundColor: Colors.background,
    position: 'relative',
  },
  featuredImage: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  featuredTimeBadge: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: Colors.surfaceGlass,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  featuredTimeText: {
    ...typography.small,
    fontSize: 10,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.textPrimary,
  },
  featuredBody: {
    padding: spacing.sm,
    gap: 2,
  },
  featuredName: {
    ...typography.bodyBold,
    fontSize: 13,
    color: Colors.textPrimary,
  },
  featuredKind: {
    ...typography.small,
    fontSize: 11,
    color: Colors.textSecondary,
  },
  featuredFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  featuredDistance: {
    ...typography.small,
    fontSize: 11,
    fontFamily: 'NunitoSans_600SemiBold',
    color: Colors.primaryText,
  },
  nearbyList: {
    gap: spacing.sm + 4,
  },
  nearbyCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  nearbyImage: {
    width: 60,
    height: 60,
    borderRadius: radius.lg,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  nearbyInfo: {
    flex: 1,
    gap: 2,
  },
  nearbyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginRight: 4,
  },
  nearbyName: {
    ...typography.bodyBold,
    fontSize: 14,
    color: Colors.textPrimary,
    flex: 1,
  },
  nearbyPromoPill: {
    backgroundColor: Colors.chipBg,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  nearbyPromoPillText: {
    ...typography.small,
    fontSize: 10,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.primaryText,
  },
  nearbyCategory: {
    ...typography.small,
    color: Colors.textSecondary,
    fontSize: 11,
  },
  nearbyMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  nearbyMetaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  nearbyMetaText: {
    ...typography.small,
    fontSize: 11,
    color: Colors.textSecondary,
  },
  nearbyDot: {
    ...typography.small,
    color: Colors.border,
  },
  searchResults: {
    paddingHorizontal: spacing.margin,
    paddingTop: spacing.md,
  },
  searchResultsTitle: {
    ...typography.title,
    fontSize: 16,
    marginBottom: spacing.md,
  },
  searchResultsList: {
    gap: spacing.sm + 2,
  },
  searchResultCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
  },
  searchResultImage: {
    width: 56,
    height: 56,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  searchResultInfo: {
    flex: 1,
    gap: 2,
  },
  searchResultHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginRight: 4,
  },
  searchResultName: {
    ...typography.bodyBold,
    fontSize: 14,
  },
  promoTagSmall: {
    backgroundColor: Colors.chipBg,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  promoTagSmallText: {
    ...typography.small,
    fontSize: 10,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.primaryText,
  },
  emptyText: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    paddingVertical: spacing.xxl,
  },
})
