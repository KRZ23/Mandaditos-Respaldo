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
import { etiquetaPreparacion } from '../../utils'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList, 'Merchant'>
type MerchantRouteProp = RouteProp<CourierStackParamList, 'Merchant'>

export const MerchantScreen = () => {
  const bottomSpace = useBottomSpace()
  const navigation = useNavigation<NavigationProp>()
  const route = useRoute<MerchantRouteProp>()
  const { id } = route.params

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
        fetchMenu(id, forzar),
      ])
      setMerchant(merchantData)
      setMenu(menuData)
    } catch (err: any) {
      setError(err?.message || 'No pudimos cargar el comercio')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [id, fetchMerchantDetail, fetchMenu])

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

  const categories = menu.categories.filter((c) => c.items.length > 0 || menu.uncategorized.length > 0)
  // 2026-11-15: las promos con su imagen. Un backend anterior solo manda las
  // de pedido completo, y entonces se muestran esas.
  const promos = menu.promotions ?? menu.orderPromos.map((p) => ({ ...p, scope: 'PEDIDO' as const }))

  return (
    <View style={styles.container}>
      <View style={[styles.headerCard, clayShadow]}>
        <MerchantPhoto uri={merchant.logoFileName} style={styles.merchantImage} iconSize={48} />
        <View style={styles.headerInfo}>
          <Text style={styles.merchantName}>{merchant.name}</Text>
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
          </View>
          <Text style={styles.merchantAddress}>{merchant.address}</Text>
        </View>
      </View>

      <ScrollView
        style={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refrescar} tintColor={Colors.primary} />
        }
      >
        {promos.length > 0 && (
          <View style={styles.promosSection}>
            <Text style={styles.categoryTitle}>Promociones</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.promosRail}
            >
              {promos.map((p) => (
                <View
                  key={p.id}
                  style={[styles.promoCard, clayShadow]}
                  accessible
                  accessibilityLabel={`${p.name}. ${p.conditionsText}`}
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
                  </View>
                </View>
              ))}
            </ScrollView>
          </View>
        )}
        <View style={styles.pickupCard}>
          <View style={styles.pickupHeading}><Ionicons name="location" size={18} color={Colors.primary}/><Text style={styles.pickupTitle}>Punto de recojo del local</Text></View>
          <Text style={styles.merchantAddress}>{merchant.address}</Text>
          <View style={styles.pickupMap}>
            <DeliveryMap storeCoords={{latitude:merchant.latitude,longitude:merchant.longitude}} deliveryCoords={null} currentLocation={null} fitAll />
          </View>
          <Text style={styles.pickupHint}>El repartidor recogerá tu pedido en este punto.</Text>
        </View>
        {categories.map((category) => (
          <View key={category.id} style={styles.categorySection}>
            <Text style={styles.categoryTitle}>{category.name}</Text>
            {category.items.map((product) => (
              <TouchableOpacity
                key={product.id}
                accessibilityRole="button"
                style={[styles.productCard, clayShadow]}
                onPress={() => navigation.navigate('Product', { merchantId: id, productId: product.id })}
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
                      <Text style={styles.originalPrice}>S/ {product.listPrice.toFixed(2)}</Text>
                    )}
                    <Text style={styles.productPrice}>S/ {product.price.toFixed(2)}</Text>
                  </View>
                </View>
                <TouchableOpacity
                  // Hace lo mismo que tocar la tarjeta: para el lector de pantalla
                  // sería un segundo botón idéntico.
                  accessible={false}
                  importantForAccessibility="no"
                  style={styles.addButton}
                  onPress={() => navigation.navigate('Product', { merchantId: id, productId: product.id })}
                >
                  <Ionicons name="add-circle" size={32} color={Colors.primary} />
                </TouchableOpacity>
              </TouchableOpacity>
            ))}
          </View>
        ))}

        {menu.uncategorized.length > 0 && (
          <View style={styles.categorySection}>
            <Text style={styles.categoryTitle}>Otros</Text>
            {menu.uncategorized.map((product) => (
              <TouchableOpacity
                key={product.id}
                accessibilityRole="button"
                style={[styles.productCard, clayShadow]}
                onPress={() => navigation.navigate('Product', { merchantId: id, productId: product.id })}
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
                      <Text style={styles.originalPrice}>S/ {product.listPrice.toFixed(2)}</Text>
                    )}
                    <Text style={styles.productPrice}>S/ {product.price.toFixed(2)}</Text>
                  </View>
                </View>
                <TouchableOpacity
                  // Hace lo mismo que tocar la tarjeta: para el lector de pantalla
                  // sería un segundo botón idéntico.
                  accessible={false}
                  importantForAccessibility="no"
                  style={styles.addButton}
                  onPress={() => navigation.navigate('Product', { merchantId: id, productId: product.id })}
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
