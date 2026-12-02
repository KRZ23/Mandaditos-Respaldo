import React, { useCallback, useEffect, useState } from 'react'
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
import { useCourierStore } from '../../store/courierStore'
import { formatCurrency } from '../../utils'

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

  // Cabecera del carrito: de qué local es el pedido.
  const fetchMerchantDetail = useCourierStore((st) => st.fetchMerchantDetail)
  const [local, setLocal] = useState<{ name: string; logo: string | null } | null>(null)
  useEffect(() => {
    if (!merchantId) { setLocal(null); return }
    let cancelled = false
    fetchMerchantDetail(merchantId, false)
      .then((m) => { if (!cancelled) setLocal({ name: m.name, logo: m.logoFileName ?? null }) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [merchantId, fetchMerchantDetail])
  const unidades = cartItems.reduce((n, i) => n + i.quantity, 0)

  const renderItem = ({ item, index }: { item: CartItem; index: number }) => {
    // La clave —y no el `id`— identifica la línea: el mismo producto con otras
    // opciones es otra línea del carrito, y borrar por `id` se llevaría las dos.
    const key = cartItemKey(item)
    const optionsLabel = [item.options.map((o) => o.optionName).join(', '), item.note]
      .filter(Boolean)
      .join(' · ')

    return (
      <View style={[styles.cartItem, clayShadow]}>
        <MerchantPhoto uri={item.photoUrl} style={styles.itemImage} iconName="fast-food-outline" iconSize={26} />
        <View style={styles.itemInfo}>
          <View style={styles.itemTop}>
            <Text style={styles.itemName} numberOfLines={2}>{item.name}</Text>
            <TouchableOpacity
              accessibilityLabel={`Quitar ${item.name}`}
              accessibilityRole="button"
              onPress={() => removeItem(key)}
              hitSlop={12}
              style={styles.trash}
            >
              <Ionicons name="trash-outline" size={17} color={Colors.errorText} />
            </TouchableOpacity>
          </View>
          {optionsLabel || item.description ? (
            <Text style={styles.itemDescription} numberOfLines={2}>{optionsLabel || item.description}</Text>
          ) : null}
          <View style={styles.itemBottom}>
            <Text style={styles.itemPrice}>{cargo ? `${formatCurrency(cargo.lineTotals[index])}` : '—'}</Text>
            <View style={styles.stepper}>
              <TouchableOpacity
                accessibilityLabel={`Una menos de ${item.name}`}
                accessibilityRole="button"
                onPress={() => updateQuantity(key, item.quantity - 1)}
                hitSlop={8}
                style={styles.stepBtn}
              >
                <Ionicons name={item.quantity === 1 ? 'trash-outline' : 'remove'} size={16} color={Colors.primaryText} />
              </TouchableOpacity>
              <Text style={styles.quantityText}>{item.quantity}</Text>
              <TouchableOpacity
                accessibilityLabel={`Una más de ${item.name}`}
                accessibilityRole="button"
                onPress={() => updateQuantity(key, item.quantity + 1)}
                hitSlop={8}
                style={[styles.stepBtn, styles.stepBtnPlus]}
              >
                <Ionicons name="add" size={16} color={Colors.white} />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    )
  }

  if (cartItems.length === 0) {
    return (
      <View style={styles.emptyContainer}>
        <View style={styles.emptyIcon}>
          <Ionicons name="bag-handle-outline" size={44} color={Colors.primary} />
        </View>
        <Text style={styles.emptyTitle}>Tu carrito está vacío</Text>
        <Text style={styles.emptySubtitle}>Agrega productos de un mismo comercio para continuar.</Text>
        <TouchableOpacity accessibilityRole="button" style={[styles.shopButton, clayShadow]} onPress={() => navigation.goBack()}>
          <Ionicons name="restaurant-outline" size={18} color={Colors.white} />
          <Text style={styles.shopButtonText}>Explorar locales</Text>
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
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View style={styles.cartHeader}>
            <Text style={styles.screenTitle}>Tu pedido</Text>
            <View style={[styles.localCard, clayShadow]}>
              <MerchantPhoto uri={local?.logo} style={styles.localLogo} iconSize={22} />
              <View style={styles.flex}>
                <Text style={styles.localName} numberOfLines={1}>{local?.name ?? 'Tu comercio'}</Text>
                <Text style={styles.localMeta}>{unidades} {unidades === 1 ? 'producto' : 'productos'}</Text>
              </View>
              <TouchableOpacity accessibilityRole="button" style={styles.clearRow} onPress={clearCart} hitSlop={12}>
                <Text style={styles.clearText}>Vaciar</Text>
              </TouchableOpacity>
            </View>
            <SingleMerchantNotice />
          </View>
        }
        ListFooterComponent={
          merchantId ? (
            <TouchableOpacity
              accessibilityRole="button"
              style={styles.addMore}
              onPress={() => navigation.navigate('Merchant', { id: merchantId, listId: listId ?? undefined })}
            >
              <Ionicons name="add-circle-outline" size={18} color={Colors.primaryText} />
              <Text style={styles.addMoreText}>Agregar más productos</Text>
            </TouchableOpacity>
          ) : null
        }
      />

      <View style={[styles.summaryCard, clayShadow, { paddingBottom: spacing.md + bottomSpace.footer }]}>
        <View style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>Comida</Text>
          <Text style={styles.summaryValue}>{cargo ? `${formatCurrency(cargo.comida)}` : '—'}</Text>
        </View>
        {cargo && cargo.descuento > 0 && (
          <View style={styles.summaryRow}>
            <Text style={[styles.summaryLabel, styles.ahorro]}>Promociones</Text>
            <Text style={[styles.summaryValue, styles.ahorro]}>− {formatCurrency(cargo.descuento)}</Text>
          </View>
        )}
        {cargo && cargo.comision !== 0 && (
          <View style={styles.summaryRow}>
            {cargo.comision > 0 ? <ComisionLabel style={styles.summaryLabel} /> : <Text style={styles.summaryLabel}>Ajuste por redondeo</Text>}
            <Text style={styles.summaryValue}>{formatCurrency(cargo.comision)}</Text>
          </View>
        )}
        {cargo?.promotionApplications?.map(p => (
          <Text key={p.name} style={styles.promoNote}>
            {p.name}: {aplicaciones(p.uses)}. Por pedido: {p.maxPerOrder ?? 'sin límite'}; por cliente: {p.maxPerCustomer ?? 'sin límite'} durante la promoción.
          </Text>
        ))}
        {/* El pago va partido en dos: la comida se prepaga y el reparto se paga
            en la puerta. El importe lo calcula el servidor por comercio, así que
            acá —donde todavía se está armando el pedido— solo se anuncia que va
            aparte; la cifra se muestra en el checkout. */}
        <View style={styles.repartoNote}>
          <Ionicons name="bicycle-outline" size={15} color={Colors.textSecondary} />
          <Text style={styles.repartoText}>El reparto se acuerda con el repartidor y se paga al recibir.</Text>
        </View>

        {previewError && (
          <TouchableOpacity onPress={reload} accessibilityRole="button">
            <Text style={styles.promoNote}>{previewError} Toca para reintentar.</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={cargo ? `Ir a pagar ${formatCurrency(cargo.total)}` : 'Ir a pagar'}
          disabled={!cargo}
          style={[styles.checkoutButton, clayShadow, !cargo && { opacity: 0.5 }]}
          onPress={() => navigation.navigate('Checkout')}
        >
          <View>
            <Text style={styles.checkoutCaption}>Pagas ahora</Text>
            <Text style={styles.checkoutTotal}>{cargo ? `${formatCurrency(cargo.total)}` : '—'}</Text>
          </View>
          <View style={styles.checkoutRight}>
            <Text style={styles.checkoutButtonText}>Ir a pagar</Text>
            <Ionicons name="arrow-forward" size={18} color={Colors.white} />
          </View>
        </TouchableOpacity>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  flex: { flex: 1 },
  list: { padding: spacing.margin, paddingBottom: spacing.lg },
  cartHeader: { gap: 12, marginBottom: 16 },
  screenTitle: { ...typography.headline, color: Colors.textPrimary },
  localCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.surface,
  },
  localLogo: { width: 44, height: 44, borderRadius: radius.sm, backgroundColor: Colors.chipBg, alignItems: 'center', justifyContent: 'center' },
  localName: { ...typography.bodyBold, color: Colors.textPrimary },
  localMeta: { ...typography.small, color: Colors.textSecondary },
  clearRow: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.full, backgroundColor: Colors.errorSurface },
  clearText: { ...typography.small, fontFamily: 'NunitoSans_700Bold', color: Colors.errorText },

  cartItem: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 12,
    flexDirection: 'row',
    gap: 12,
    marginBottom: 12,
  },
  itemImage: { width: 84, height: 84, borderRadius: radius.md, backgroundColor: Colors.chipBg, alignItems: 'center', justifyContent: 'center' },
  itemInfo: { flex: 1, gap: 4 },
  itemTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  itemName: { ...typography.bodyBold, color: Colors.textPrimary, flex: 1 },
  trash: { padding: 2 },
  itemDescription: { ...typography.small, color: Colors.textSecondary },
  itemBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto' },
  itemPrice: { ...typography.bodyBold, fontSize: 17, color: Colors.primaryText },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 3,
    borderRadius: radius.full,
    backgroundColor: Colors.chipBg,
  },
  stepBtn: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.surface },
  stepBtnPlus: { backgroundColor: Colors.primary },
  quantityText: { ...typography.bodyBold, minWidth: 20, textAlign: 'center', color: Colors.textPrimary },
  addMore: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: Colors.primaryBorder,
  },
  addMoreText: { ...typography.bodyBold, fontSize: 15, color: Colors.primaryText },

  summaryCard: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.margin,
    paddingTop: spacing.md + 4,
    gap: 8,
  },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  summaryLabel: { ...typography.body, fontSize: 15, color: Colors.textSecondary },
  summaryValue: { ...typography.bodyBold, fontSize: 15, color: Colors.textPrimary },
  ahorro: { color: Colors.successText },
  promoNote: { ...typography.small, color: Colors.textSecondary },
  repartoNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: radius.sm,
    backgroundColor: Colors.background,
  },
  repartoText: { ...typography.small, color: Colors.textSecondary, flex: 1 },
  checkoutButton: {
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingVertical: 12,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  checkoutCaption: { ...typography.small, color: Colors.onPrimaryMuted },
  checkoutTotal: { ...typography.title, color: Colors.white },
  checkoutRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  checkoutButtonText: { ...typography.bodyBold, color: Colors.white },

  emptyContainer: { flex: 1, backgroundColor: Colors.background, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  emptyIcon: { width: 96, height: 96, borderRadius: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.chipBg },
  emptyTitle: { ...typography.title, marginTop: spacing.md, marginBottom: spacing.sm, color: Colors.textPrimary },
  emptySubtitle: { ...typography.body, color: Colors.textSecondary, marginBottom: spacing.lg, textAlign: 'center' },
  shopButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
  },
  shopButtonText: { ...typography.bodyBold, color: Colors.white },
})
