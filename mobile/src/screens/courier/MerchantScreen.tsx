import React, { useEffect, useState, useCallback } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { useCourierStore } from '../../store/courierStore'
import type { Merchant, MerchantMenu } from '../../services'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList, 'Merchant'>
type MerchantRouteProp = RouteProp<CourierStackParamList, 'Merchant'>

export const MerchantScreen = () => {
  const navigation = useNavigation<NavigationProp>()
  const route = useRoute<MerchantRouteProp>()
  const { id } = route.params

  const fetchMerchantDetail = useCourierStore((s) => s.fetchMerchantDetail)
  const fetchMenu = useCourierStore((s) => s.fetchMenu)
  const [merchant, setMerchant] = useState<Merchant | null>(null)
  const [menu, setMenu] = useState<MerchantMenu | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [merchantData, menuData] = await Promise.all([
        fetchMerchantDetail(id),
        fetchMenu(id),
      ])
      setMerchant(merchantData)
      setMenu(menuData)
    } catch (err: any) {
      setError(err?.message || 'No pudimos cargar el comercio')
    } finally {
      setLoading(false)
    }
  }, [id, fetchMerchantDetail, fetchMenu])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    )
  }

  if (error || !merchant || !menu) {
    return (
      <View style={styles.centered}>
        <Ionicons name="cloud-offline-outline" size={48} color={Colors.textDisabled} />
        <Text style={styles.errorText}>{error || 'Comercio no encontrado'}</Text>
        <TouchableOpacity style={[styles.retryButton, clayShadow]} onPress={fetchData}>
          <Text style={styles.retryText}>Reintentar</Text>
        </TouchableOpacity>
      </View>
    )
  }

  const categories = menu.categories.filter((c) => c.items.length > 0 || menu.uncategorized.length > 0)

  return (
    <View style={styles.container}>
      <View style={[styles.headerCard, clayShadow]}>
        <View style={styles.merchantImage}>
          <Ionicons name="storefront-outline" size={48} color={Colors.textDisabled} />
        </View>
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
                { color: merchant.available.abierto ? Colors.success : Colors.error },
              ]}
            >
              {merchant.available.abierto ? 'Abierto' : merchant.available.motivo}
            </Text>
            <Text style={styles.merchantDot}>•</Text>
            <Text style={styles.merchantTime}>{merchant.prepMinutes} min</Text>
          </View>
          <Text style={styles.merchantAddress}>{merchant.address}</Text>
        </View>
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        {categories.map((category) => (
          <View key={category.id} style={styles.categorySection}>
            <Text style={styles.categoryTitle}>{category.name}</Text>
            {category.items.map((product) => (
              <TouchableOpacity
                key={product.id}
                style={[styles.productCard, clayShadow]}
                onPress={() => navigation.navigate('Product', { merchantId: id, productId: product.id })}
                activeOpacity={0.7}
              >
                <View style={styles.productImage}>
                  <Ionicons name="fast-food-outline" size={24} color={Colors.textDisabled} />
                </View>
                <View style={styles.productInfo}>
                  <Text style={styles.productName}>{product.name}</Text>
                  <Text style={styles.productDescription}>{product.description}</Text>
                  <View style={styles.priceRow}>
                    {product.promo && (
                      <Text style={styles.originalPrice}>S/ {product.listPrice.toFixed(2)}</Text>
                    )}
                    <Text style={styles.productPrice}>S/ {product.price.toFixed(2)}</Text>
                  </View>
                </View>
                <TouchableOpacity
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
                style={[styles.productCard, clayShadow]}
                onPress={() => navigation.navigate('Product', { merchantId: id, productId: product.id })}
                activeOpacity={0.7}
              >
                <View style={styles.productImage}>
                  <Ionicons name="fast-food-outline" size={24} color={Colors.textDisabled} />
                </View>
                <View style={styles.productInfo}>
                  <Text style={styles.productName}>{product.name}</Text>
                  <Text style={styles.productDescription}>{product.description}</Text>
                  <View style={styles.priceRow}>
                    {product.promo && (
                      <Text style={styles.originalPrice}>S/ {product.listPrice.toFixed(2)}</Text>
                    )}
                    <Text style={styles.productPrice}>S/ {product.price.toFixed(2)}</Text>
                  </View>
                </View>
                <TouchableOpacity
                  style={styles.addButton}
                  onPress={() => navigation.navigate('Product', { merchantId: id, productId: product.id })}
                >
                  <Ionicons name="add-circle" size={32} color={Colors.primary} />
                </TouchableOpacity>
              </TouchableOpacity>
            ))}
          </View>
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
  centered: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  errorText: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.md,
    marginBottom: spacing.lg,
  },
  retryButton: {
    backgroundColor: Colors.primary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.xl,
  },
  retryText: {
    ...typography.bodyBold,
    color: Colors.surface,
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
    color: Colors.primary,
  },
  addButton: {
    marginLeft: spacing.sm,
  },
  bottomSpacer: {
    height: spacing.xl,
  },
})
