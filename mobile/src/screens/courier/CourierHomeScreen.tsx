import { destinoPromocion } from '../../utils/promotionNavigation'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  RefreshControl,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, useFocusEffect, DrawerActions, CommonActions } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { ScreenState } from '../../components/ScreenState'
import { CourierHomeSkeleton } from '../../components/skeleton'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { CourierDiscovery, ProductRail } from '../../components/courier/CourierDiscovery'
import { merchantService } from '../../services'
import type { CourierDiscovery as Discovery, DiscoveryProduct } from '../../services/merchantService'
import { useDeviceLocation } from '../../hooks/useDeviceLocation'
import { MerchantPhoto } from '../../components/MerchantPhoto'
import { useCourierStore } from '../../store/courierStore'
import { useAuthStore } from '../../store/authStore'
import { useCartStore } from '../../store/cartStore'
import { UserAvatar } from '../../components/UserAvatar'
import { useProfilePhoto } from '../../hooks/useProfilePhoto'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { MerchantListItem } from '../../services'
import { courierPriority, inCourierFocus } from '../../utils/courierFocus'
import { SingleMerchantNotice } from '../../components/courier/SingleMerchantNotice'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { etiquetaPreparacion } from '../../utils'
import { EmptyState } from '../../components/EmptyState'
import { useFuncionesStore } from '../../store/funcionesStore'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList>

const CATEGORIES = [
  { id: 'restaurantes', name: 'Restaurantes', icon: 'restaurant-outline' as const, color: Colors.primary, bg: Colors.chipBg },
  { id: 'licorerias', name: 'Licorerías', icon: 'wine-outline' as const, color: Colors.error, bg: Colors.errorBg },
  { id: 'farmacias', name: 'Farmacias', icon: 'medkit-outline' as const, color: Colors.success, bg: Colors.successBg },
  { id: 'tiendas', name: 'Bodegas', icon: 'storefront-outline' as const, color: Colors.info, bg: Colors.infoBg },
]

const QUICK_FILTERS = [
  { id: 'all', label: 'Todos', icon: 'sparkles-outline' as const },
  { id: 'promo', label: 'Con ofertas', icon: 'pricetag-outline' as const },
  { id: 'cerca', label: 'Más cercanos', icon: 'navigate-outline' as const },
  { id: 'rapido', label: 'Más rápidos', icon: 'flash-outline' as const },
] as const

type FilterId = (typeof QUICK_FILTERS)[number]['id']

const NOMBRE_POR_KIND: Record<string, string> = {
  RESTAURANTE: 'Restaurante', BODEGA: 'Tienda', FARMACIA: 'Farmacia', LICORERIA: 'Licorería', OTRO: 'Especialidades',
}

function formatearDistancia(km: number): string {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`
}

/**
 * 2026-11-30: con Courier apagado desde Ajustes del admin, la portada no carga
 * el catálogo (el servidor lo rechaza con 409) sino un aviso claro. Se llega acá
 * solo por una notificación vieja o un pedido en curso; esos siguen en el menú,
 * en "Mis pedidos".
 */
export const CourierHomeScreen = () => {
  const courierEnabled = useFuncionesStore((s) => s.courierEnabled)
  return courierEnabled ? <CourierHomeContent /> : <CourierPausado />
}

const CourierPausado = () => {
  const navigation = useNavigation<NavigationProp>()
  const insets = useSafeAreaInsets()
  return (
    <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
      <TouchableOpacity
        style={[styles.menuButton, { marginLeft: 20 }]}
        onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
        accessibilityRole="button"
        accessibilityLabel="Abrir menú"
      >
        <Ionicons name="menu" size={22} color={Colors.textPrimary} />
      </TouchableOpacity>
      <EmptyState
        icon="storefront-outline"
        title="Restaurantes y tiendas no están disponibles por ahora"
        subtitle="Por ahora solo hacemos mandados. Si tienes un pedido en curso, sigue en «Mis pedidos» del menú."
        buttonLabel="Pedir un mandado"
        onButtonPress={() => navigation.dispatch(CommonActions.navigate({ name: 'ClientTabs' }))}
      />
    </View>
  )
}

const CourierHomeContent = () => {
  const bottomSpace = useBottomSpace()
  const navigation = useNavigation<NavigationProp>()
  const user = useAuthStore((s) => s.user)
  const cartCount = useCartStore((s) => s.items.reduce((sum, item) => sum + item.quantity, 0))
  const { ocupado: subiendoFoto, elegirOrigen } = useProfilePhoto()
  const [query, setQuery] = useState('')
  const [activeFilter, setActiveFilter] = useState<FilterId>('all')
  const insets = useSafeAreaInsets()

  // 2026-11-17. La cabecera (menú, carrito, buscador) se esconde al bajar y
  // vuelve apenas se sube un poco, como en las apps de delivery: ocupaba casi
  // un cuarto de la pantalla todo el tiempo.
  const [headerHeight, setHeaderHeight] = useState(140)
  const scrollY = useRef(new Animated.Value(0)).current
  const recorrido = Math.max(1, headerHeight - insets.top)
  const headerShift = useMemo(
    () =>
      Animated.diffClamp(scrollY.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolateLeft: 'clamp' }), 0, recorrido)
        .interpolate({ inputRange: [0, recorrido], outputRange: [0, -recorrido] }),
    [scrollY, recorrido],
  )

  const { location } = useDeviceLocation()
  const fetchMerchants = useCourierStore((s) => s.fetchMerchants)
  const refreshMerchants = useCourierStore((s) => s.refreshMerchants)
  const preload = useCourierStore((s) => s.preload)
  const merchantsCache = useCourierStore((s) => s.merchantsCache)
  const [merchants, setMerchants] = useState<MerchantListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [discovery,setDiscovery] = useState<Discovery>({products:[],orderPromos:[]})
  const [discoveryError,setDiscoveryError] = useState<string | null>(null)
  const loadDiscovery = useCallback(async () => {
    if(!location) return
    try {
      const data=await merchantService.getDiscovery(location.latitude,location.longitude)
      setDiscovery(data)
      setDiscoveryError(null)
    } catch { setDiscoveryError('No pudimos cargar los productos. Toca para reintentar.') }
  },[location?.latitude,location?.longitude])
  const openProduct = useCallback((p: DiscoveryProduct)=>navigation.navigate('Product',{merchantId:p.merchantId,productId:p.id}),[navigation])


  const onRefresh = useCallback(async () => {
    if (!location) return
    setRefreshing(true)
    try {
      const data = await refreshMerchants(location.latitude, location.longitude)
      setMerchants(data)
      await loadDiscovery()
      setError(null)
    } catch (err: any) {
      setError(err?.message || 'Error al actualizar comercios')
    } finally {
      setRefreshing(false)
    }
  }, [location, refreshMerchants, loadDiscovery])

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
      void loadDiscovery()
      refreshMerchants(location.latitude, location.longitude)
        .then(setMerchants)
        .catch(() => {})
    }, [location, refreshMerchants, loadDiscovery]),
  )

  const isSearching = query.trim().length >= 2

  const searchResults = useMemo(() => {
    if (!isSearching) return []
    const texto = query.toLowerCase().trim()
    return merchants.filter(m=>inCourierFocus(m.kind)).filter(
      (m) =>
        m.name.toLowerCase().includes(texto) ||
        (NOMBRE_POR_KIND[m.kind] ?? m.kind).toLowerCase().includes(texto) ||
        m.address.toLowerCase().includes(texto),
    )
  }, [merchants, query, isSearching])

  const dishResults = useMemo(() => {
    if(!isSearching) return []
    const text=query.toLowerCase().trim()
    return discovery.products.filter(p=>inCourierFocus(p.kind)).filter(p=>`${p.name} ${p.description??''} ${p.merchantName}`.toLowerCase().includes(text))
  },[discovery.products,query,isSearching])

  /** Cerca de ti filtrado por el chip activo. */
  const filteredNearby = useMemo(() => {
    let list = merchants.filter(m=>inCourierFocus(m.kind)).sort((a,b)=>courierPriority(a.kind)-courierPriority(b.kind))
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
      <Animated.View
        style={[styles.header, { paddingTop: insets.top + 8, transform: [{ translateY: headerShift }] }]}
        onLayout={(e) => setHeaderHeight(Math.round(e.nativeEvent.layout.height))}
      >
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
        <View style={styles.searchBar}>
          <Ionicons name="search-outline" size={18} color={Colors.primary} />
          <TextInput
            style={styles.searchInput}
            placeholder="Buscar platos, restaurantes o bebidas..."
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
      </Animated.View>

      <Animated.ScrollView
        style={styles.content}
        contentContainerStyle={{ paddingTop: headerHeight }}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[Colors.primary]}
            tintColor={Colors.primary}
            progressViewOffset={headerHeight}
          />
        }
      >
        {isSearching ? (
          <View style={styles.searchResults}>
            <Text style={styles.searchResultsTitle}>
              Resultados para "{query.trim()}"
            </Text>
            <ProductRail title="Productos" products={dishResults} onProduct={openProduct} serviceFee={discovery.serviceFee}/>
            {searchResults.length === 0 && dishResults.length === 0 ? (
              <Text style={styles.emptyText}>
                No encontramos productos ni comercios que coincidan con tu búsqueda.
              </Text>
            ) : (
              <View style={styles.searchResultsList}>
                {searchResults.map((commerce) => (
                  <TouchableOpacity
                    accessibilityRole="button"
                    key={commerce.listId ?? commerce.id}
                    style={[styles.searchResultCard, clayShadow]}
                    onPress={() => navigation.navigate('Merchant', { id: commerce.id, listId: commerce.listId })}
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
                        {' • '}{etiquetaPreparacion(commerce.prepMinutes)}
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
            {/* Categorías: cada tipo con su tono; la tarjeta entera es tocable. */}
            <View style={styles.categoriesWrapper}>
              <Text style={styles.blockTitle}>¿Qué buscas hoy?</Text>
              <View style={styles.categoriesRow}>
                {CATEGORIES.map((cat) => (
                  <TouchableOpacity
                    accessibilityRole="button"
                    key={cat.id}
                    style={[styles.categoryTile, { backgroundColor: cat.bg }]}
                    onPress={() => navigation.navigate('Category', { type: cat.id })}
                    activeOpacity={0.8}
                  >
                    <View style={[styles.categoryTileIcon, clayShadow]}>
                      <Ionicons name={cat.icon} size={24} color={cat.color} />
                    </View>
                    <Text style={styles.categoryTileName} numberOfLines={1}>
                      {cat.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* Volver a Mandados: una fila discreta, no compite con la comida. */}
            <View style={styles.bannerWrapper}>
              <TouchableOpacity
                style={[styles.mandadosBanner, clayShadow]}
                onPress={() => navigation.dispatch(CommonActions.navigate({ name: 'ClientTabs' }))}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Ir a Mandados: envía un paquete o pide un encargo"
              >
                <View style={styles.mandadosBannerIcon}>
                  <Ionicons name="cube-outline" size={22} color={Colors.success} />
                </View>
                <View style={styles.mandadosBannerTextWrap}>
                  <Text style={styles.mandadosBannerTitle}>¿Necesitas enviar un paquete?</Text>
                  <Text style={styles.mandadosBannerSubtitle} numberOfLines={1}>
                    Un repartidor lo recoge y lo lleva
                  </Text>
                </View>
                <View style={styles.mandadosBannerBtn}>
                  <Ionicons name="arrow-forward" size={16} color={Colors.white} />
                </View>
              </TouchableOpacity>
            </View>

            <View style={styles.cartRule}><SingleMerchantNotice /></View>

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

            {discoveryError ? <TouchableOpacity accessibilityRole="button" onPress={loadDiscovery} style={styles.discoveryRetry}>
              <Text style={styles.nearbyMetaText}>{discoveryError}</Text>
            </TouchableOpacity>:null}
            <CourierDiscovery data={discovery} filter={activeFilter} onProduct={openProduct}
              onMerchant={id=>navigation.navigate('Merchant',{id})}
              onPromotion={p=>{
                const productId = destinoPromocion(p, discovery.products.filter(product => product.merchantId === p.merchantId))
                if (productId) navigation.navigate('Product',{merchantId:p.merchantId,productId,promotionId:p.id})
                else navigation.navigate('Merchant',{id:p.merchantId,promotionId:p.id})
              }}/>

            {/* Lista Principal de Comercios */}
            {!loading && merchants.length > 0 && filteredNearby.length === 0 && (
              <Text style={styles.filterEmpty}>
                {activeFilter === 'promo' ? 'Ningún local cercano tiene promociones ahora.' : 'No hay locales para este filtro.'}
              </Text>
            )}
            {filteredNearby.length > 0 && (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <View style={styles.sectionTitleRow}>
                    <Ionicons name="storefront" size={16} color={Colors.primary} />
                    <Text style={styles.sectionTitle}>
                      {activeFilter === 'promo'
                        ? 'Locales con promociones'
                        : activeFilter === 'rapido'
                          ? 'Locales con menor preparación'
                          : 'Restaurantes y locales cerca de ti'}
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
                      key={merchant.listId ?? merchant.id}
                      style={[styles.nearbyCard, clayShadow]}
                      onPress={() => navigation.navigate('Merchant', { id: merchant.id, listId: merchant.listId })}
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
                            <Text style={styles.nearbyMetaText}>{etiquetaPreparacion(merchant.prepMinutes)}</Text>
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
      </Animated.ScrollView>

      {/* La franja de la barra de estado no se va: sin ella el contenido
          pasaría por debajo de la hora y la batería al esconder la cabecera. */}
      <View style={[styles.statusStrip, { height: insets.top }]} pointerEvents="none" />
    </View>
  )
}

const styles = StyleSheet.create({
  cartRule:{marginHorizontal:20,marginTop:16},
  blockTitle: { ...typography.bodyBold, fontSize: 17, color: Colors.textPrimary, marginBottom: 10 },
  statusStrip: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 11, backgroundColor: Colors.surface },
  filterEmpty: { ...typography.caption, color: Colors.textSecondary, marginHorizontal: 20, marginTop: 12 },
  discoveryRetry: {padding:16,marginHorizontal:20,borderRadius:16,backgroundColor:Colors.chipBg},
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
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
    paddingVertical: 6,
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
    paddingVertical: spacing.sm + 3,
    gap: spacing.sm,
  },
  searchInput: {
    ...typography.body,
    fontSize: 15,
    color: Colors.textPrimary,
    flex: 1,
    paddingVertical: 0,
  },
  content: {
    flex: 1,
  },
  bannerWrapper: {
    marginHorizontal: spacing.margin,
    marginTop: spacing.md,
  },
  mandadosBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.surface,
  },
  mandadosBannerIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.successBg,
  },
  mandadosBannerTextWrap: {
    flex: 1,
    gap: 1,
  },
  mandadosBannerTitle: {
    ...typography.bodyBold,
    fontSize: 15,
    color: Colors.textPrimary,
  },
  mandadosBannerSubtitle: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  mandadosBannerBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.success,
  },
  categoriesWrapper: {
    marginHorizontal: spacing.margin,
    marginTop: spacing.md + 4,
  },
  categoriesRow: {
    flexDirection: 'row',
    gap: 10,
  },
  categoryTile: {
    flex: 1,
    borderRadius: radius.lg,
    paddingTop: 14,
    paddingBottom: 12,
    paddingHorizontal: 4,
    alignItems: 'center',
    gap: 8,
  },
  categoryTileIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryTileName: {
    ...typography.small,
    fontSize: 12,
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
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  nearbyImage: {
    width: 76,
    height: 76,
    borderRadius: radius.md,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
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
    fontSize: 16,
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
