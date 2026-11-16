import React, { useEffect, useState, useCallback } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl } from 'react-native'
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
      <ScreenState
        loading={loading}
        error={error ?? (merchant && menu ? null : 'Comercio no encontrado')}
        onRetry={fetchData}
        skeleton={<MerchantDetailSkeleton />}
      />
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

  return (
    <View style={styles.container}>
      <View style={[styles.headerCard, clayShadow]}>
        <MerchantPhoto uri={menu.listLogoFileName ?? merchant.logoFileName} style={styles.merchantImage} iconSize={48} />
        <View style={styles.headerInfo}>
          {/* Plan 84: con carta, el nombre es el de la carta y abajo, quién la atiende. */}
          <Text style={styles.merchantName}>{menu.listName ?? merchant.name}</Text>
          {menu.listName && menu.listName !== merchant.name ? (
            <Text style={styles.atiende} numberOfLines={1}>Te atiende {merchant.name}</Text>
          ) : null}
          <View style={styles.merchantMeta}>
            <Ionicons
              name={merchant.available.abierto ? 'checkmark-circle' : 'close-circle'}
              size={14}
              color={merchant.available.abierto ? Colors.success : Colors.error}
            />
            <Text
              style={[
                styles.merchantStatus,
                { color: merchant.available.abierto ? Colors.successText : Colors.errorText },
              ]}
            >
              {merchant.available.abierto ? 'Abierto' : merchant.available.motivo}
            </Text>
            <Text style={styles.merchantDot}>•</Text>
            <Text style={styles.merchantTime}>{etiquetaPreparacion(merchant.prepMinutes)}</Text>
            {merchant.ratingAvg != null && (merchant.ratingCount ?? 0) > 0 ? (
              <>
                <Text style={styles.merchantDot}>•</Text>
                <Ionicons name="star" size={13} color={Colors.warning} />
                <Text
                  style={styles.merchantTime}
                  accessibilityLabel={`Calificación ${merchant.ratingAvg} de 5, ${merchant.ratingCount} opiniones`}
                >
                  {merchant.ratingAvg.toFixed(1)} ({merchant.ratingCount})
                </Text>
              </>
            ) : null}
          </View>
          <Text style={styles.merchantAddress}>{merchant.address}</Text>
          {/* 2026-11-15: la carta ya incluye la parte porcentual; la fija se
              anuncia acá, antes del carrito, para que no aparezca de sorpresa. */}
          {tarifa && (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`Comisión por pasarela: S/ ${comisionPorPedido(tarifa).toFixed(2)} por pedido. Ver qué es`}
              onPress={explicarComision}
              style={styles.comisionRow}
              hitSlop={8}
            >
              <Text style={styles.comisionText}>
                + Comisión por pasarela: aprox. S/ {comisionPorPedido(tarifa).toFixed(2)} por pedido
              </Text>
              <Ionicons name="information-circle-outline" size={15} color={Colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <ScrollView
        style={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refrescar} tintColor={Colors.primary} />
        }
      >
        {!seleccionId && promos.length > 0 && (
          <View style={styles.promosSection}>
            <Text style={styles.categoryTitle}>Promociones</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.promosRail}
            >
              {promos.map((p) => (
                <TouchableOpacity
                  key={p.id}
                  style={[styles.promoCard, clayShadow]}
                  accessibilityRole="button"
                  accessibilityLabel={`${p.name}. ${p.conditionsText}`}
                  onPress={() => abrirPromo(p)}
                >
                  <MerchantPhoto
                    uri={p.bannerUrl}
                    style={styles.promoBanner}
                    iconName="pricetags-outline"
                    iconSize={36}
                  />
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
        {seleccionId && <View style={styles.promoSelection}>
          <Text style={styles.categoryTitle}>{seleccion?.name ?? 'Promoción no disponible'}</Text>
          <Text style={styles.promoConditions}>{seleccion?.conditionsText ?? 'Esta promoción ya no está vigente.'}</Text>
          {seleccion && !!textoLimites(seleccion) && <Text style={styles.promoConditions}>{textoLimites(seleccion)}</Text>}
          {seleccion?.minOrder != null && <Text style={styles.promoConditions}>Pedido mínimo: S/ {seleccion.minOrder.toFixed(2)} en productos.</Text>}
          {seleccion?.scope === 'PEDIDO' && <Text style={styles.promoConditions}>Elige tus productos. El descuento se aplica automáticamente al cumplir las condiciones.</Text>}
          {seleccion && seleccion.scope !== 'PEDIDO' && categories.length === 0 && uncategorized.length === 0 && <Text style={styles.promoConditions}>No hay productos disponibles con esta promoción en este momento.</Text>}
          <TouchableOpacity onPress={() => setSeleccionId(undefined)} accessibilityRole="button"><Text style={styles.promoLink}>Ver toda la carta</Text></TouchableOpacity>
        </View>}
        {!seleccionId && <View style={styles.pickupCard}>
          <View style={styles.pickupHeading}><Ionicons name="location" size={18} color={Colors.primary}/><Text style={styles.pickupTitle}>Punto de recojo del local</Text></View>
          <Text style={styles.merchantAddress}>{merchant.address}</Text>
          <View style={styles.pickupMap}>
            <DeliveryMap storeCoords={{latitude:merchant.latitude,longitude:merchant.longitude}} deliveryCoords={null} currentLocation={null} fitAll />
          </View>
          <Text style={styles.pickupHint}>El repartidor recogerá tu pedido en este punto.</Text>
        </View>}
        {categories.map((category) => (
          <View key={category.id} style={styles.categorySection}>
            <Text style={styles.categoryTitle}>{category.name}</Text>
            {category.items.map((product) => (
              <TouchableOpacity
                key={product.id}
                accessibilityRole="button"
                style={[styles.productCard, clayShadow]}
                onPress={() => navigation.navigate('Product', { merchantId: id, productId: product.id, promotionId: seleccion?.id, listId })}
                activeOpacity={0.7}
              >
                <MerchantPhoto
                  uri={product.photoUrl}
                  style={styles.productImage}
                  iconName="fast-food-outline"
                  iconSize={24}
                />
                <View style={styles.productInfo}>
                  <Text style={styles.productName}>{product.name}</Text>
                  <Text style={styles.productDescription}>{product.description}</Text>
                  <View style={styles.priceRow}>
                    {product.listPrice > product.price && (
                      <Text style={styles.originalPrice}>S/ {precioConComision(product.listPrice, tarifa).toFixed(2)}</Text>
                    )}
                    <Text style={styles.productPrice}>S/ {precioConComision(product.price, tarifa).toFixed(2)}</Text>
                  </View>
                </View>
                <TouchableOpacity
                  // Hace lo mismo que tocar la tarjeta: para el lector de pantalla
                  // sería un segundo botón idéntico.
                  accessible={false}
                  importantForAccessibility="no"
                  style={styles.addButton}
                  onPress={() => navigation.navigate('Product', { merchantId: id, productId: product.id, promotionId: seleccion?.id, listId })}
                >
                  <Ionicons name="add-circle" size={32} color={Colors.primary} />
                </TouchableOpacity>
              </TouchableOpacity>
            ))}
          </View>
        ))}

        {uncategorized.length > 0 && (
          <View style={styles.categorySection}>
            <Text style={styles.categoryTitle}>Otros</Text>
            {uncategorized.map((product) => (
              <TouchableOpacity
                key={product.id}
                accessibilityRole="button"
                style={[styles.productCard, clayShadow]}
                onPress={() => navigation.navigate('Product', { merchantId: id, productId: product.id, promotionId: seleccion?.id, listId })}
                activeOpacity={0.7}
              >
                <MerchantPhoto
                  uri={product.photoUrl}
                  style={styles.productImage}
                  iconName="fast-food-outline"
                  iconSize={24}
                />
                <View style={styles.productInfo}>
                  <Text style={styles.productName}>{product.name}</Text>
                  <Text style={styles.productDescription}>{product.description}</Text>
                  <View style={styles.priceRow}>
                    {product.listPrice > product.price && (
                      <Text style={styles.originalPrice}>S/ {precioConComision(product.listPrice, tarifa).toFixed(2)}</Text>
                    )}
                    <Text style={styles.productPrice}>S/ {precioConComision(product.price, tarifa).toFixed(2)}</Text>
                  </View>
                </View>
                <TouchableOpacity
                  // Hace lo mismo que tocar la tarjeta: para el lector de pantalla
                  // sería un segundo botón idéntico.
                  accessible={false}
                  importantForAccessibility="no"
                  style={styles.addButton}
                  onPress={() => navigation.navigate('Product', { merchantId: id, productId: product.id, promotionId: seleccion?.id, listId })}
                >
                  <Ionicons name="add-circle" size={32} color={Colors.primary} />
                </TouchableOpacity>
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
  promoSelection: { marginHorizontal: 20, marginTop: 18, marginBottom: 8, gap: 8 },
  promoLink: { ...typography.bodyBold, color: Colors.primary },
  comisionRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6, alignSelf: 'flex-start' },
  comisionText: { ...typography.small, color: Colors.textSecondary },
  pickupCard:{padding:16,gap:10,backgroundColor:Colors.surface,borderRadius:radius.lg,marginBottom:20},
  pickupHeading:{flexDirection:'row',alignItems:'center',gap:8},pickupTitle:{...typography.bodyBold,color:Colors.textPrimary},
  pickupMap:{height:160,borderRadius:14,overflow:'hidden'},pickupHint:{...typography.small,color:Colors.textSecondary},
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  promosSection: {
    marginBottom: spacing.lg,
  },
  promosRail: {
    gap: spacing.md,
    paddingBottom: spacing.sm,
  },
  promoCard: {
    width: 260,
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  promoBanner: {
    width: '100%',
    height: 130,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promoBody: {
    padding: spacing.md,
    gap: 4,
  },
  promoName: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  promoConditions: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  headerCard: {
    backgroundColor: Colors.surface,
    margin: spacing.margin,
    borderRadius: radius.xl,
    padding: spacing.lg,
    flexDirection: 'row',
  },
  merchantImage: {
    width: 80,
    height: 80,
    borderRadius: radius.lg,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  headerInfo: {
    flex: 1,
  },
  merchantName: {
    ...typography.title,
    marginBottom: 4,
  },
  atiende: {
    ...typography.small,
    color: Colors.textSecondary,
    marginBottom: 4,
  },
  merchantMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },
  merchantStatus: {
    ...typography.small,
  },
  merchantDot: {
    ...typography.small,
    color: Colors.textDisabled,
  },
  merchantTime: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  merchantAddress: {
    ...typography.caption,
    color: Colors.textSecondary,
  },
  content: {
    flex: 1,
    paddingHorizontal: spacing.margin,
  },
  categorySection: {
    marginBottom: spacing.lg,
  },
  categoryTitle: {
    ...typography.title,
    marginBottom: spacing.md,
  },
  productCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  productImage: {
    width: 56,
    height: 56,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  productInfo: {
    flex: 1,
  },
  productName: {
    ...typography.bodyBold,
    marginBottom: 2,
  },
  productDescription: {
    ...typography.small,
    color: Colors.textSecondary,
    marginBottom: 4,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  originalPrice: {
    ...typography.small,
    color: Colors.textDisabled,
    textDecorationLine: 'line-through',
  },
  productPrice: {
    ...typography.bodyBold,
    color: Colors.primaryText,
  },
  addButton: {
    marginLeft: spacing.sm,
  },
})
