import React, { useState } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, FlatList } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList>

const categories = [
  { id: 'restaurantes', name: 'Restaurantes', icon: 'restaurant-outline', color: '#FF6B40' },
  { id: 'tiendas', name: 'Tiendas', icon: 'storefront-outline', color: '#3B82F6' },
  { id: 'farmacias', name: 'Farmacias', icon: 'medkit-outline', color: '#00BFA6' },
  { id: 'licorerias', name: 'Licorerías', icon: 'wine-outline', color: '#9333EA' },
]

const featuredMerchants = [
  { id: '1', name: 'Burger House', rating: 4.8, deliveryTime: '25-35 min', isOpen: true },
  { id: '2', name: 'Pizza Palace', rating: 4.6, deliveryTime: '30-40 min', isOpen: true },
  { id: '3', name: 'Sushi Express', rating: 4.9, deliveryTime: '20-30 min', isOpen: false },
]

const nearbyMerchants = [
  { id: '4', name: 'Tacos El Güero', rating: 4.5, deliveryTime: '15-25 min', isOpen: true },
  { id: '5', name: 'Café Central', rating: 4.7, deliveryTime: '10-20 min', isOpen: true },
  { id: '6', name: 'Fresh Market', rating: 4.3, deliveryTime: '20-30 min', isOpen: true },
]

export const CourierHomeScreen = () => {
  const navigation = useNavigation<NavigationProp>()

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

  const renderMerchant = ({ item }: { item: typeof featuredMerchants[0] }) => (
    <TouchableOpacity
      style={[styles.merchantCard, clayShadow]}
      onPress={() => navigation.navigate('Merchant', { id: item.id })}
      activeOpacity={0.7}
    >
      <View style={styles.merchantImage}>
        <Ionicons name="storefront-outline" size={32} color={Colors.textDisabled} />
      </View>
      <View style={styles.merchantInfo}>
        <Text style={styles.merchantName}>{item.name}</Text>
        <View style={styles.merchantMeta}>
          <Ionicons name="star" size={14} color="#FFB020" />
          <Text style={styles.merchantRating}>{item.rating}</Text>
          <Text style={styles.merchantDot}>•</Text>
          <Text style={styles.merchantTime}>{item.deliveryTime}</Text>
        </View>
      </View>
      <View style={[styles.statusBadge, { backgroundColor: item.isOpen ? '#E8F8F5' : '#FEE2E2' }]}>
        <Text style={[styles.statusText, { color: item.isOpen ? Colors.success : Colors.error }]}>
          {item.isOpen ? 'Abierto' : 'Cerrado'}
        </Text>
      </View>
    </TouchableOpacity>
  )

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <TouchableOpacity style={styles.menuButton}>
            <Ionicons name="menu-outline" size={24} color={Colors.textPrimary} />
          </TouchableOpacity>
          <View style={styles.headerTitle}>
            <Text style={styles.greeting}>Courier</Text>
            <Text style={styles.subtitle}>¿Qué se te antoja?</Text>
          </View>
          <TouchableOpacity style={styles.cartButton}>
            <Ionicons name="cart-outline" size={24} color={Colors.primary} />
          </TouchableOpacity>
        </View>

        <TouchableOpacity style={[styles.searchBar, clayShadow]}>
          <Ionicons name="search-outline" size={20} color={Colors.textDisabled} />
          <Text style={styles.searchPlaceholder}>Buscar restaurantes o tiendas...</Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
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
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Destacados</Text>
            <TouchableOpacity>
              <Text style={styles.seeAll}>Ver todos</Text>
            </TouchableOpacity>
          </View>
          <FlatList
            data={featuredMerchants}
            renderItem={renderMerchant}
            keyExtractor={(item) => item.id}
            scrollEnabled={false}
          />
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Cerca de ti</Text>
            <TouchableOpacity>
              <Text style={styles.seeAll}>Ver todos</Text>
            </TouchableOpacity>
          </View>
          <FlatList
            data={nearbyMerchants}
            renderItem={renderMerchant}
            keyExtractor={(item) => item.id}
            scrollEnabled={false}
          />
        </View>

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
  merchantCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  merchantImage: {
    width: 64,
    height: 64,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  merchantInfo: {
    flex: 1,
  },
  merchantName: {
    ...typography.bodyBold,
    marginBottom: 4,
  },
  merchantMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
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
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  statusText: {
    ...typography.small,
    fontSize: 11,
    fontWeight: '600',
  },
  bottomSpacer: {
    height: spacing.xl,
  },
})
