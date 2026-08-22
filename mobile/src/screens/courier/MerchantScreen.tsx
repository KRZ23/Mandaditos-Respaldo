import React, { useState } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, FlatList } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, useRoute } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList, 'Merchant'>

const merchantsData: Record<string, {
  name: string
  rating: number
  deliveryTime: string
  isOpen: boolean
  address: string
  categories: Array<{
    id: string
    name: string
    products: Array<{
      id: string
      name: string
      description: string
      price: number
    }>
  }>
}> = {
  '1': {
    name: 'Burger House',
    rating: 4.8,
    deliveryTime: '25-35 min',
    isOpen: true,
    address: 'Av. Principal 123, Piura',
    categories: [
      {
        id: 'burgers',
        name: 'Hamburguesas',
        products: [
          { id: 'p1', name: 'Hamburguesa Clásica', description: 'Carne, lechuga, tomate, cebolla', price: 18.00 },
          { id: 'p2', name: 'Hamburguesa Doble', description: 'Doble carne, doble queso', price: 25.00 },
          { id: 'p3', name: 'Hamburguesa Vegetariana', description: 'Falafel, aguacate, vegetales', price: 20.00 },
        ],
      },
      {
        id: 'sides',
        name: 'Acompañamientos',
        products: [
          { id: 'p4', name: 'Papas Fritas', description: 'Porción grande', price: 8.00 },
          { id: 'p5', name: 'Aros de Cebolla', description: '8 unidades', price: 10.00 },
        ],
      },
      {
        id: 'drinks',
        name: 'Bebidas',
        products: [
          { id: 'p6', name: 'Gaseosa', description: '500ml', price: 5.00 },
          { id: 'p7', name: 'Agua Mineral', description: '500ml', price: 3.00 },
        ],
      },
    ],
  },
}

export const MerchantScreen = () => {
  const navigation = useNavigation<NavigationProp>()
  const route = useRoute()
  const { id } = route.params as { id: string }
  const merchant = merchantsData[id] || merchantsData['1']

  return (
    <View style={styles.container}>
      <View style={[styles.headerCard, clayShadow]}>
        <View style={styles.merchantImage}>
          <Ionicons name="storefront-outline" size={48} color={Colors.textDisabled} />
        </View>
        <View style={styles.headerInfo}>
          <Text style={styles.merchantName}>{merchant.name}</Text>
          <View style={styles.merchantMeta}>
            <Ionicons name="star" size={14} color="#FFB020" />
            <Text style={styles.merchantRating}>{merchant.rating}</Text>
            <Text style={styles.merchantDot}>•</Text>
            <Text style={styles.merchantTime}>{merchant.deliveryTime}</Text>
          </View>
          <Text style={styles.merchantAddress}>{merchant.address}</Text>
        </View>
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        {merchant.categories.map((category) => (
          <View key={category.id} style={styles.categorySection}>
            <Text style={styles.categoryTitle}>{category.name}</Text>
            {category.products.map((product) => (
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
                  <Text style={styles.productPrice}>S/ {product.price.toFixed(2)}</Text>
                </View>
                <TouchableOpacity style={styles.addButton}>
                  <Ionicons name="add-circle" size={32} color={Colors.primary} />
                </TouchableOpacity>
              </TouchableOpacity>
            ))}
          </View>
        ))}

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
  merchantRating: {
    ...typography.small,
    color: Colors.textSecondary,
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
