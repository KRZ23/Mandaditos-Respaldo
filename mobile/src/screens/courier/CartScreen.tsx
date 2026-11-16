import React, { useCallback } from 'react'
import { View, Text, StyleSheet, FlatList, TouchableOpacity } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { useCartStore, cartItemKey } from '../../store/cartStore'
import type { CartItem } from '../../store/cartStore'
import { merchantService } from '../../services'
import { MerchantPhoto } from '../../components/MerchantPhoto'
import { SingleMerchantNotice } from '../../components/courier/SingleMerchantNotice'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { useCheckoutPreview } from '../../hooks/useCheckoutPreview'
import { aplicaciones } from '../../utils/promotionNavigation'
import { ComisionLabel } from '../../components/courier/ComisionInfo'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList, 'Cart'>

export const CartScreen = () => {
  // El resumen y su botón quedan por encima de la barra del sistema.
  const bottomSpace = useBottomSpace()
  const navigation = useNavigation<NavigationProp>()
  const cartItems = useCartStore((s) => s.items)
  const updateQuantity = useCartStore((s) => s.updateQuantity)
  const removeItem = useCartStore((s) => s.removeItem)
  const clearCart = useCartStore((s) => s.clearCart)
  const merchantId = useCartStore((s) => s.merchantId)
  const menuVersion = useCartStore((s) => s.menuVersion)
  const syncItemPhotos = useCartStore((s) => s.syncItemPhotos)
  const listId = useCartStore((s) => s.listId)
  const { preview: cargo, error: previewError, reload } = useCheckoutPreview(merchantId, menuVersion, cartItems)

  useFocusEffect(useCallback(() => {
    if (!merchantId) return
    let cancelled = false
    merchantService.getMerchantMenu(merchantId, listId).then(menu => {
      if (cancelled) return
      const products = [...menu.categories.flatMap(c => c.items), ...menu.uncategorized]
      syncItemPhotos(merchantId, Object.fromEntries(products.map(p => [p.id, p.photoUrl])))
    }).catch(() => {
      // Si no hay red, se conservan el carrito y las fotos que ya tenía.
    })
    return () => { cancelled = true }
  }, [merchantId, listId, syncItemPhotos]))

  const renderItem = ({ item, index }: { item: CartItem; index: number }) => {
    // La clave —y no el `id`— identifica la línea: el mismo producto con otras
    // opciones es otra línea del carrito, y borrar por `id` se llevaría las dos.
    const key = cartItemKey(item)
    const optionsLabel = [item.options.map((o) => o.optionName).join(', '), item.note]
      .filter(Boolean)
      .join(' · ')

    return (
      <View style={[styles.cartItem, clayShadow]}>
        <MerchantPhoto uri={item.photoUrl} style={styles.itemImage} iconName="fast-food-outline" iconSize={24}/>
        <View style={styles.itemInfo}>
          <Text style={styles.itemName}>{item.name}</Text>
          <Text style={styles.itemDescription} numberOfLines={2}>
            {optionsLabel || item.description}
          </Text>
          <Text style={styles.itemPrice}>{cargo ? `S/ ${cargo.lineTotals[index].toFixed(2)}` : '—'}</Text>
        </View>
        <View style={styles.itemActions}>
          <TouchableOpacity accessibilityLabel={`Quitar ${item.name}`} accessibilityRole="button" onPress={() => removeItem(key)} hitSlop={12}>
            <Ionicons name="trash-outline" size={20} color={Colors.error} />
          </TouchableOpacity>
          <View style={styles.quantityContainer}>
            <TouchableOpacity accessibilityLabel={`Una menos de ${item.name}`} accessibilityRole="button" onPress={() => updateQuantity(key, item.quantity - 1)} hitSlop={12}>
              <Ionicons name="remove-circle-outline" size={24} color={Colors.primary} />
            </TouchableOpacity>
            <Text style={styles.quantityText}>{item.quantity}</Text>
            <TouchableOpacity accessibilityLabel={`Una más de ${item.name}`} accessibilityRole="button" onPress={() => updateQuantity(key, item.quantity + 1)} hitSlop={12}>
              <Ionicons name="add-circle-outline" size={24} color={Colors.primary} />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    )
  }

  if (cartItems.length === 0) {
    return (
      <View style={styles.emptyContainer}>
        <Ionicons name="cart-outline" size={64} color={Colors.textDisabled} />
        <Text style={styles.emptyTitle}>Tu carrito está vacío</Text>
        <Text style={styles.emptySubtitle}>Agrega productos de un mismo comercio para continuar</Text>
        <TouchableOpacity accessibilityRole="button"
          style={[styles.shopButton, clayShadow]}
          onPress={() => navigation.goBack()}
        >
          <Text style={styles.shopButtonText}>Ir a comprar</Text>
        </TouchableOpacity>
      </View>
    )
  }

  return (
    <View style={styles.container}>
      <FlatList
        data={cartItems}
        renderItem={renderItem}
        keyExtractor={cartItemKey}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.cartHeader}>
          <SingleMerchantNotice/>
          <TouchableOpacity accessibilityRole="button" style={styles.clearRow} onPress={clearCart} hitSlop={12}>
            <Ionicons name="close-circle-outline" size={16} color={Colors.textSecondary} />
            <Text style={styles.clearText}>Vaciar carrito</Text>
          </TouchableOpacity>
          </View>
        }
      />

      <View style={[styles.summaryCard, clayShadow, { marginBottom: bottomSpace.footer }]}>
        <View style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>Comida</Text>
          <Text style={styles.summaryValue}>{cargo ? `S/ ${cargo.comida.toFixed(2)}` : '—'}</Text>
        </View>
        {cargo && cargo.descuento > 0 && (
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Promociones</Text>
            <Text style={styles.summaryValue}>− S/ {cargo.descuento.toFixed(2)}</Text>
          </View>
        )}
        {cargo && cargo.comision !== 0 && (
          <View style={styles.summaryRow}>
            {cargo.comision > 0 ? <ComisionLabel style={styles.summaryLabel} /> : <Text style={styles.summaryLabel}>Ajuste por redondeo</Text>}
            <Text style={styles.summaryValue}>S/ {cargo.comision.toFixed(2)}</Text>
          </View>
        )}
        {cargo?.promotionApplications?.map(p=><Text key={p.name} style={styles.summaryLabel}>
            {p.name}: {aplicaciones(p.uses)}. Por pedido: {p.maxPerOrder ?? 'sin límite'}; por cliente: {p.maxPerCustomer ?? 'sin límite'} durante la promoción.
          </Text>)}
          <View style={styles.divider} />
        <View style={styles.summaryRow}>
          <Text style={styles.totalLabel}>Pagas ahora</Text>
          <Text style={styles.totalValue}>{cargo ? `S/ ${cargo.total.toFixed(2)}` : '—'}</Text>
        </View>
        {/* El pago va partido en dos: la comida se prepaga y el reparto se paga
            en la puerta. El importe lo calcula el servidor por comercio, así que
            acá —donde todavía se está armando el pedido— solo se anuncia que va
            aparte; la cifra se muestra en el checkout. */}
        <View style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>Reparto, al recibir</Text>
          <Text style={styles.summaryValue}>Aparte</Text>
        </View>

        {previewError && <TouchableOpacity onPress={reload} accessibilityRole="button"><Text style={styles.summaryLabel}>{previewError} Toca para reintentar.</Text></TouchableOpacity>}
        <TouchableOpacity accessibilityRole="button"
          disabled={!cargo}
          style={[styles.checkoutButton, clayShadow, !cargo && { opacity: 0.5 }]}
          onPress={() => navigation.navigate('Checkout')}
        >
          <Text style={styles.checkoutButtonText}>Proceder al pago</Text>
          <Ionicons name="arrow-forward" size={20} color={Colors.white} />
        </TouchableOpacity>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  cartHeader:{gap:12,marginBottom:12},
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  list: {
    padding: spacing.margin,
    paddingBottom: spacing.xxl,
  },
  clearRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    gap: 4,
    marginBottom: spacing.sm,
  },
  clearText: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  cartItem: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    flexDirection: 'row',
    marginBottom: spacing.md,
  },
  itemImage: {
    width: 56,
    height: 56,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  itemInfo: {
    flex: 1,
  },
  itemName: {
    ...typography.bodyBold,
    marginBottom: 2,
  },
  itemDescription: {
    ...typography.small,
    color: Colors.textSecondary,
    marginBottom: 4,
  },
  itemPrice: {
    ...typography.bodyBold,
    color: Colors.primaryText,
  },
  itemActions: {
    alignItems: 'flex-end',
    gap: spacing.sm,
  },
  quantityContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  quantityText: {
    ...typography.bodyBold,
    minWidth: 24,
    textAlign: 'center',
  },
  summaryCard: {
    backgroundColor: Colors.surface,
    margin: spacing.margin,
    borderRadius: radius.xl,
    padding: spacing.lg,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  summaryLabel: {
    ...typography.body,
    color: Colors.textSecondary,
  },
  summaryValue: {
    ...typography.body,
    color: Colors.textPrimary,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: spacing.sm,
  },
  totalLabel: {
    ...typography.bodyBold,
  },
  totalValue: {
    ...typography.title,
    color: Colors.primaryText,
  },
  checkoutButton: {
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  checkoutButtonText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
  emptyContainer: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  emptyTitle: {
    ...typography.title,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  emptySubtitle: {
    ...typography.body,
    color: Colors.textSecondary,
    marginBottom: spacing.lg,
  },
  shopButton: {
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
  },
  shopButtonText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
})
