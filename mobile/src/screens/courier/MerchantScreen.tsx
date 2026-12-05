import React, { useEffect, useState, useCallback, useLayoutEffect, useRef } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useCartStore } from '../../store/cartStore'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, useRoute, useFocusEffect, type RouteProp } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { ScreenState } from '../../components/ScreenState'
import { MerchantDetailSkeleton } from '../../components/skeleton'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { useCourierStore } from '../../store/courierStore'
import type { Merchant, MerchantMenu } from '../../services'
import { DeliveryMap } from '../../components/DeliveryMap'
import { MerchantPhoto } from '../../components/MerchantPhoto'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { comisionPorPedido, etiquetaPreparacion, precioConComision } from '../../utils'
import { destinoPromocion, productosPromocion, textoLimites } from '../../utils/promotionNavigation'
import { explicarComision } from '../../components/courier/ComisionInfo'
import { formatCurrency } from '../../utils'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList, 'Merchant'>
type MerchantRouteProp = RouteProp<CourierStackParamList, 'Merchant'>

export const MerchantScreen = () => {
  const bottomSpace = useBottomSpace()
  const navigation = useNavigation<NavigationProp>()
  const route = useRoute<MerchantRouteProp>()
  const { id, promotionId, listId } = route.params
  const [seleccionId, setSeleccionId] = useState<string | undefined>(promotionId)
  useEffect(() => { setSeleccionId(promotionId) }, [id, promotionId])

  const fetchMerchantDetail = useCourierStore((s) => s.fetchMerchantDetail)
  const fetchMenu = useCourierStore((s) => s.fetchMenu)
  const [merchant, setMerchant] = useState<Merchant | null>(null)
  const [menu, setMenu] = useState<MerchantMenu | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const insets = useSafeAreaInsets()
  const scrollRef = useRef<ScrollView>(null)
  // Dónde empieza cada sección dentro del scroll, para que los chips salten a ella.
  const posiciones = useRef<Record<string, number>>({})
  // Las secciones viven dentro de `content`, que va después de la portada, la
  // tarjeta y los chips: su `y` se mide desde ahí.
  const seccionesOffset = useRef(0)
  const [seccionActiva, setSeccionActiva] = useState<string | null>(null)
  const cantidadCarrito = useCartStore((s) => (s.merchantId === id ? s.items.reduce((n, i) => n + i.quantity, 0) : 0))
  const carritoAqui = cantidadCarrito > 0

  // La portada ocupa el lugar de la cabecera: el botón de volver va encima.
  useLayoutEffect(() => {
    navigation.setOptions({ headerShown: false })
  }, [navigation])

  /**
   * @param forzar ignora la caché. Si el comercio cerró o cambió su carta, con
   *   la caché servida el cliente arma un pedido que ya no existe.
   */
  const fetchData = useCallback(async (forzar = false) => {
    if (!forzar) setLoading(true)
    setError(null)
    try {
      const [merchantData, menuData] = await Promise.all([
        fetchMerchantDetail(id, forzar),
        fetchMenu(id, forzar, listId),
      ])
      setMerchant(merchantData)
      setMenu(menuData)
    } catch (err: any) {
      setError(err?.message || 'No pudimos cargar el comercio')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [id, listId, fetchMerchantDetail, fetchMenu])

  const refrescar = useCallback(async () => {
    setRefreshing(true)
    await fetchData(true)
  }, [fetchData])

  useFocusEffect(
    useCallback(() => {
      fetchData(true)
    }, [fetchData]),
  )

  useEffect(() => {
    fetchData()
  }, [fetchData])

  if (loading || error || !merchant || !menu) {
    return (
      <View style={styles.container}>
        <ScreenState
          loading={loading}
          error={error ?? (merchant && menu ? null : 'Comercio no encontrado')}
          onRetry={fetchData}
          skeleton={<MerchantDetailSkeleton />}
        />
        <BotonVolver top={insets.top + 8} onPress={() => navigation.goBack()} />
      </View>
    )
  }

  // Con pasarela, los precios se muestran con la comisión porcentual incluida.
  const tarifa = menu.serviceFee !== undefined ? menu.serviceFee : (merchant.serviceFee ?? null)
  // 2026-11-15: las promos con su imagen. Un backend anterior solo manda las
  // de pedido completo, y entonces se muestran esas.
  const promos = menu.promotions ?? menu.orderPromos.map((p) => ({ ...p, scope: 'PEDIDO' as const, redemptionMode: 'LEGACY' as const }))
  const seleccion = promos.find(p => p.id === seleccionId) ?? null
  const categories = menu.categories
    .map(c => ({ ...c, items: productosPromocion(c.items, seleccion) }))
    .filter(c => c.items.length > 0)
  const uncategorized = productosPromocion(menu.uncategorized, seleccion)
  const allProducts = [...menu.categories.flatMap(c => c.items), ...menu.uncategorized]
  const abrirPromo = (promo: typeof promos[number]) => {
    const productId = destinoPromocion(promo, allProducts)
    if (productId) navigation.navigate('Product', { merchantId: id, productId, promotionId: promo.id, listId })
    else setSeleccionId(promo.id)
  }
  const secciones = [
    ...categories.map((c) => ({ id: c.id, name: c.name, items: c.items })),
    ...(uncategorized.length > 0 ? [{ id: '__otros', name: 'Otros', items: uncategorized }] : []),
  ]
  // La portada: el banner que el local subió en el panel; sin él, la foto del
  // primer plato que tenga una, y si tampoco, el logo.
  const portada =
    merchant.bannerFileName ??
    allProducts.find((p) => p.photoUrl)?.photoUrl ??
    menu.listLogoFileName ??
    merchant.logoFileName
  const abierto = merchant.available.abierto
  const abrirProducto = (productId: string) =>
    navigation.navigate('Product', { merchantId: id, productId, promotionId: seleccion?.id, listId })
  const irASeccion = (sid: string) => {
    setSeccionActiva(sid)
    const y = posiciones.current[sid]
    if (y != null) scrollRef.current?.scrollTo({ y: Math.max(0, y + seccionesOffset.current - 64), animated: true })
  }

  return (
    <View style={styles.container}>
      <ScrollView
        ref={scrollRef}
        style={styles.flex}
        showsVerticalScrollIndicator={false}
        stickyHeaderIndices={secciones.length > 1 ? [2] : undefined}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refrescar} tintColor={Colors.primary} />
        }
      >
        {/* 0 · Portada */}
        <View style={styles.hero}>
          <MerchantPhoto uri={portada} style={styles.heroImage} iconName="restaurant-outline" iconSize={56} />
        </View>

        {/* 1 · Tarjeta del local, montada sobre la portada */}
        <View style={styles.infoWrap}>
          <View style={[styles.infoCard, clayShadow]}>
            <View style={styles.infoTop}>
              <MerchantPhoto uri={menu.listLogoFileName ?? merchant.logoFileName} style={styles.logo} iconSize={30} />
              <View style={styles.flex}>
                {/* Plan 84: con carta, el nombre es el de la carta y abajo, quién la atiende. */}
                <Text style={styles.merchantName} numberOfLines={2}>{menu.listName ?? merchant.name}</Text>
                {menu.listName && menu.listName !== merchant.name ? (
                  <Text style={styles.atiende} numberOfLines={1}>Te atiende {merchant.name}</Text>
                ) : null}
                <View style={styles.addressRow}>
                  <Ionicons name="location-outline" size={13} color={Colors.textSecondary} />
                  <Text style={styles.merchantAddress} numberOfLines={1}>{merchant.address}</Text>
                </View>
              </View>
            </View>

            <View style={styles.pills}>
              <View style={[styles.pill, { backgroundColor: abierto ? Colors.successBg : Colors.errorSurface }]}>
                <View style={[styles.dot, { backgroundColor: abierto ? Colors.success : Colors.error }]} />
                <Text style={[styles.pillText, { color: abierto ? Colors.successText : Colors.errorText }]} numberOfLines={1}>
                  {abierto ? 'Abierto' : merchant.available.motivo}
                </Text>
              </View>
              <View style={styles.pill}>
                <Ionicons name="time-outline" size={13} color={Colors.primary} />
                <Text style={styles.pillText}>{etiquetaPreparacion(merchant.prepMinutes)}</Text>
              </View>
              {merchant.ratingAvg != null && (merchant.ratingCount ?? 0) > 0 ? (
                <View
                  style={styles.pill}
                  accessible
                  accessibilityLabel={`Calificación ${merchant.ratingAvg} de 5, ${merchant.ratingCount} opiniones`}
                >
                  <Ionicons name="star" size={13} color={Colors.warning} />
                  <Text style={styles.pillText}>{merchant.ratingAvg.toFixed(1)} ({merchant.ratingCount})</Text>
                </View>
              ) : null}
            </View>

            {/* 2026-11-15: la carta ya incluye la parte porcentual; la fija se
                anuncia acá, antes del carrito, para que no aparezca de sorpresa. */}
            {tarifa && (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`Comisión por pasarela: ${formatCurrency(comisionPorPedido(tarifa))} por pedido. Ver qué es`}
                onPress={explicarComision}
                style={styles.comisionRow}
                hitSlop={8}
              >
                <Ionicons name="card-outline" size={14} color={Colors.textSecondary} />
                <Text style={styles.comisionText}>
                  + Comisión por pasarela: aprox. {formatCurrency(comisionPorPedido(tarifa))} por pedido
                </Text>
                <Ionicons name="information-circle-outline" size={15} color={Colors.textSecondary} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* 2 · Categorías (fija arriba al bajar) */}
        {secciones.length > 1 ? (
          <View style={styles.tabsBar}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
              {secciones.map((sec) => {
                const activa = seccionActiva === sec.id
                return (
                  <TouchableOpacity
                    key={sec.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: activa }}
                    style={[styles.tab, activa && styles.tabActive]}
                    onPress={() => irASeccion(sec.id)}
                  >
                    <Text style={[styles.tabText, activa && styles.tabTextActive]}>{sec.name}</Text>
                  </TouchableOpacity>
                )
              })}
            </ScrollView>
          </View>
        ) : null}

        <View style={styles.content} onLayout={(e) => { seccionesOffset.current = e.nativeEvent.layout.y }}>
          {!seleccionId && promos.length > 0 && (
            <View style={styles.promosSection}>
              <View style={styles.sectionHead}>
                <Ionicons name="pricetags" size={16} color={Colors.primary} />
                <Text style={styles.sectionTitle}>Promociones</Text>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.promosRail}>
                {promos.map((p) => (
                  <TouchableOpacity
                    key={p.id}
                    style={[styles.promoCard, clayShadow]}
                    accessibilityRole="button"
                    accessibilityLabel={`${p.name}. ${p.conditionsText}`}
                    onPress={() => abrirPromo(p)}
                    activeOpacity={0.85}
                  >
                    <MerchantPhoto uri={p.bannerUrl} style={styles.promoBanner} iconName="pricetags-outline" iconSize={36} />
                    <View style={styles.promoBadge}>
                      <Ionicons name="flash" size={11} color={Colors.white} />
                      <Text style={styles.promoBadgeText}>PROMO</Text>
                    </View>
                    <View style={styles.promoBody}>
                      <Text style={styles.promoName} numberOfLines={1}>{p.name}</Text>
                      <Text style={styles.promoConditions} numberOfLines={2}>{p.conditionsText}</Text>
                      {!!textoLimites(p) && <Text style={styles.promoConditions}>{textoLimites(p)}</Text>}
                    </View>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          {seleccionId && (
            <View style={[styles.promoSelection, clayShadow]}>
              <View style={styles.sectionHead}>
                <Ionicons name="pricetag" size={16} color={Colors.primary} />
                <Text style={styles.sectionTitle}>{seleccion?.name ?? 'Promoción no disponible'}</Text>
              </View>
              <Text style={styles.promoConditions}>{seleccion?.conditionsText ?? 'Esta promoción ya no está vigente.'}</Text>
              {seleccion && !!textoLimites(seleccion) && <Text style={styles.promoConditions}>{textoLimites(seleccion)}</Text>}
              {seleccion?.minOrder != null && <Text style={styles.promoConditions}>Pedido mínimo: {formatCurrency(seleccion.minOrder)} en productos.</Text>}
              {seleccion?.scope === 'PEDIDO' && <Text style={styles.promoConditions}>Elige tus productos. El descuento se aplica automáticamente al cumplir las condiciones.</Text>}
              {seleccion && seleccion.scope !== 'PEDIDO' && secciones.length === 0 && <Text style={styles.promoConditions}>No hay productos disponibles con esta promoción en este momento.</Text>}
              <TouchableOpacity onPress={() => setSeleccionId(undefined)} accessibilityRole="button" style={styles.verCarta}>
                <Text style={styles.promoLink}>Ver toda la carta</Text>
                <Ionicons name="arrow-forward" size={14} color={Colors.primaryText} />
              </TouchableOpacity>
            </View>
          )}

          {secciones.map((sec) => (
            <View
              key={sec.id}
              style={styles.categorySection}
              onLayout={(e) => { posiciones.current[sec.id] = e.nativeEvent.layout.y }}
            >
              <View style={styles.sectionHead}>
                <Text style={styles.sectionTitle}>{sec.name}</Text>
                <Text style={styles.sectionCount}>{sec.items.length}</Text>
              </View>
              {sec.items.map((product) => {
                const descuento = product.listPrice > product.price
                return (
                  <TouchableOpacity
                    key={product.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${product.name}, ${formatCurrency(precioConComision(product.price, tarifa))}`}
                    style={[styles.productCard, clayShadow]}
                    onPress={() => abrirProducto(product.id)}
                    activeOpacity={0.8}
                  >
                    <View style={styles.productInfo}>
                      <Text style={styles.productName} numberOfLines={2}>{product.name}</Text>
                      {product.description ? (
                        <Text style={styles.productDescription} numberOfLines={2}>{product.description}</Text>
                      ) : null}
                      <View style={styles.priceRow}>
                        <Text style={styles.productPrice}>{formatCurrency(precioConComision(product.price, tarifa))}</Text>
                        {descuento && (
                          <Text style={styles.originalPrice}>{formatCurrency(precioConComision(product.listPrice, tarifa))}</Text>
                        )}
                      </View>
                    </View>
                    <View>
                      <MerchantPhoto uri={product.photoUrl} style={styles.productImage} iconName="fast-food-outline" iconSize={28} />
                      {descuento && (
                        <View style={styles.discountTag}>
                          <Text style={styles.discountText}>
                            -{Math.round((1 - product.price / product.listPrice) * 100)}%
                          </Text>
                        </View>
                      )}
                      {/* Hace lo mismo que tocar la tarjeta: para el lector de
                          pantalla sería un segundo botón idéntico. */}
                      <View style={[styles.addButton, clayShadow]} accessible={false} importantForAccessibility="no">
                        <Ionicons name="add" size={20} color={Colors.white} />
                      </View>
                    </View>
                  </TouchableOpacity>
                )
              })}
            </View>
          ))}

          {!seleccionId && (
            <View style={[styles.pickupCard, clayShadow]}>
              <View style={styles.sectionHead}>
                <Ionicons name="storefront" size={16} color={Colors.primary} />
                <Text style={styles.pickupTitle}>Punto de recojo del local</Text>
              </View>
              <Text style={styles.merchantAddress}>{merchant.address}</Text>
              <View style={styles.pickupMap}>
                <DeliveryMap storeCoords={{ latitude: merchant.latitude, longitude: merchant.longitude }} deliveryCoords={null} currentLocation={null} fitAll interactive={false} />
              </View>
              <Text style={styles.pickupHint}>El repartidor recogerá tu pedido en este punto.</Text>
            </View>
          )}
        </View>

        <View style={{ height: bottomSpace.scroll + (carritoAqui ? 84 : 0) }} />
      </ScrollView>

      <BotonVolver top={insets.top + 8} onPress={() => navigation.goBack()} />

      {/* Barra del carrito: solo con productos de este local. */}
      {carritoAqui ? (
        <View style={[styles.cartBarWrap, { bottom: bottomSpace.footer }]} pointerEvents="box-none">
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Ver carrito, ${cantidadCarrito} ${cantidadCarrito === 1 ? 'producto' : 'productos'}`}
            style={[styles.cartBar, clayShadow]}
            onPress={() => navigation.navigate('Cart')}
            activeOpacity={0.9}
          >
            <View style={styles.cartCount}>
              <Text style={styles.cartCountText}>{cantidadCarrito}</Text>
            </View>
            <Text style={styles.cartBarText}>Ver carrito</Text>
            <Ionicons name="arrow-forward" size={18} color={Colors.white} />
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  )
}

const BotonVolver = ({ top, onPress }: { top: number; onPress: () => void }) => (
  <TouchableOpacity
    accessibilityRole="button"
    accessibilityLabel="Volver"
    style={[styles.back, clayShadow, { top }]}
    onPress={onPress}
    hitSlop={8}
  >
    <Ionicons name="arrow-back" size={22} color={Colors.textPrimary} />
  </TouchableOpacity>
)

const HERO_ALTO = 240

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  flex: { flex: 1 },
  back: {
    position: 'absolute',
    left: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surfaceGlass,
  },

  // Portada
  hero: { height: HERO_ALTO, backgroundColor: Colors.chipBg },
  heroImage: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.chipBg },

  // Tarjeta del local
  infoWrap: { paddingHorizontal: spacing.margin, marginTop: -64 },
  infoCard: { backgroundColor: Colors.surface, borderRadius: radius.xl, padding: spacing.md, gap: 12 },
  infoTop: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  logo: {
    width: 64,
    height: 64,
    borderRadius: radius.md,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: Colors.surface,
  },
  merchantName: { ...typography.headline, fontSize: 22, lineHeight: 27, color: Colors.textPrimary },
  atiende: { ...typography.small, color: Colors.textSecondary, marginTop: 2 },
  addressRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  merchantAddress: { ...typography.caption, color: Colors.textSecondary, flexShrink: 1 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: Colors.chipBg,
    maxWidth: '100%',
  },
  pillText: { ...typography.small, fontFamily: 'NunitoSans_700Bold', color: Colors.textPrimary, flexShrink: 1 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  comisionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  comisionText: { ...typography.small, color: Colors.textSecondary, flexShrink: 1 },

  // Chips de categorías
  tabsBar: { backgroundColor: Colors.background, paddingVertical: 10 },
  tabs: { paddingHorizontal: spacing.margin, gap: 8 },
  tab: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: radius.full,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  tabActive: { backgroundColor: Colors.textPrimary, borderColor: Colors.textPrimary },
  tabText: { ...typography.caption, fontFamily: 'NunitoSans_700Bold', color: Colors.textSecondary },
  tabTextActive: { color: Colors.white },

  content: { paddingHorizontal: spacing.margin, paddingTop: spacing.md },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  sectionTitle: { ...typography.title, color: Colors.textPrimary, flexShrink: 1 },
  sectionCount: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.primaryText,
    backgroundColor: Colors.chipBg,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
    overflow: 'hidden',
  },

  // Promociones
  promosSection: { marginBottom: spacing.lg },
  promosRail: { gap: spacing.md, paddingBottom: spacing.sm, paddingRight: spacing.sm },
  promoCard: { width: 260, backgroundColor: Colors.surface, borderRadius: radius.lg, overflow: 'hidden' },
  promoBanner: { width: '100%', height: 130, backgroundColor: Colors.chipBg, alignItems: 'center', justifyContent: 'center' },
  promoBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: Colors.primary,
  },
  promoBadgeText: { ...typography.small, fontSize: 10, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.white, letterSpacing: 0.6 },
  promoBody: { padding: spacing.md, gap: 4 },
  promoName: { ...typography.bodyBold, color: Colors.textPrimary },
  promoConditions: { ...typography.small, color: Colors.textSecondary },
  promoSelection: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.lg, gap: 6 },
  verCarta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4, alignSelf: 'flex-start' },
  promoLink: { ...typography.bodyBold, color: Colors.primaryText },

  // Platos
  categorySection: { marginBottom: spacing.lg },
  productCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  productInfo: { flex: 1, gap: 4, paddingLeft: 4 },
  productName: { ...typography.bodyBold, color: Colors.textPrimary },
  productDescription: { ...typography.small, color: Colors.textSecondary, lineHeight: 17 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 4 },
  productPrice: { ...typography.bodyBold, fontSize: 17, color: Colors.primaryText },
  originalPrice: { ...typography.small, color: Colors.textDisabled, textDecorationLine: 'line-through' },
  productImage: {
    width: 104,
    height: 104,
    borderRadius: radius.md,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discountTag: {
    position: 'absolute',
    top: 6,
    left: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: Colors.error,
  },
  discountText: { ...typography.small, fontSize: 11, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.white },
  addButton: {
    position: 'absolute',
    right: -6,
    bottom: -6,
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    borderWidth: 3,
    borderColor: Colors.surface,
  },

  // Recojo
  pickupCard: { padding: spacing.md, gap: 10, backgroundColor: Colors.surface, borderRadius: radius.lg, marginBottom: spacing.lg },
  pickupTitle: { ...typography.bodyBold, color: Colors.textPrimary },
  pickupMap: { height: 160, borderRadius: 14, overflow: 'hidden' },
  pickupHint: { ...typography.small, color: Colors.textSecondary },

  // Barra del carrito
  cartBarWrap: { position: 'absolute', left: spacing.margin, right: spacing.margin },
  cartBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: radius.lg,
    backgroundColor: Colors.primary,
  },
  cartCount: {
    minWidth: 28,
    height: 28,
    paddingHorizontal: 6,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
  },
  cartCountText: { ...typography.bodyBold, fontSize: 14, color: Colors.primaryText },
  cartBarText: { ...typography.bodyBold, color: Colors.white, flex: 1 },
})
