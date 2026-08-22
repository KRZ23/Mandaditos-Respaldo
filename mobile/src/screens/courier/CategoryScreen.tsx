import React, { useState } from 'react'
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Image } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, useRoute } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList, 'Category'>

const categoryNames: Record<string, string> = {
  restaurantes: 'Restaurantes',
  tiendas: 'Tiendas',
  farmacias: 'Farmacias',
  licorerias: 'Licorerías',
}

const merchantsByCategory: Record<string, Array<{
  id: string
  name: string
  rating: number
  deliveryTime: string
  isOpen: boolean
  image?: string
}>> = {
  restaurantes: [
    { id: '1', name: 'Burger House', rating: 4.8, deliveryTime: '25-35 min', isOpen: true },
    { id: '2', name: 'Pizza Palace', rating: 4.6, deliveryTime: '30-40 min', isOpen: true },
    { id: '3', name: 'Sushi Express', rating: 4.9, deliveryTime: '20-30 min', isOpen: false },
    { id: '7', name: 'Tacos El Güero', rating: 4.5, deliveryTime: '15-25 min', isOpen: true },
    { id: '8', name: 'La Parrilla', rating: 4.4, deliveryTime: '25-35 min', isOpen: true },
  ],
  tiendas: [
    { id: '4', name: 'Fresh Market', rating: 4.3, deliveryTime: '20-30 min', isOpen: true },
    { id: '9', name: 'Minimarket 24h', rating: 4.2, deliveryTime: '10-15 min', isOpen: true },
    { id: '10', name: 'Super Express', rating: 4.5, deliveryTime: '15-20 min', isOpen: true },
  ],
  farmacias: [
    { id: '5', name: 'Farmacia Central', rating: 4.7, deliveryTime: '10-20 min', isOpen: true },
    { id: '11', name: 'Farmacia Salud', rating: 4.6, deliveryTime: '15-25 min', isOpen: true },
  ],
  licorerias: [
    { id: '6', name: 'Vinoteca Premium', rating: 4.8, deliveryTime: '30-45 min', isOpen: false },
    { id: '12', name: 'El Bodegón', rating: 4.4, deliveryTime: '25-35 min', isOpen: true },
  ],
}

export const CategoryScreen = () => {
  const navigation = useNavigation<NavigationProp>()
  const route = useRoute()
  const { type } = route.params as { type: string }
  const [merchants] = useState(merchantsByCategory[type] || [])

  const renderMerchant = ({ item }: { item: typeof merchants[0] }) => (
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
      <FlatList
        data={merchants}
        renderItem={renderMerchant}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Ionicons name="storefront-outline" size={64} color={Colors.textDisabled} />
            <Text style={styles.emptyTitle}>No hay comercios disponibles</Text>
            <Text style={styles.emptySubtitle}>Vuelve a intentar más tarde</Text>
          </View>
        }
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  list: {
    padding: spacing.margin,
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
    width: 72,
    height: 72,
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
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: spacing.xxl,
  },
  emptyTitle: {
    ...typography.title,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  emptySubtitle: {
    ...typography.body,
    color: Colors.textSecondary,
  },
})
