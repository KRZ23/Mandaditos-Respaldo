import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, useRoute, type RouteProp, useFocusEffect } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { ScreenState } from '../../components/ScreenState'
import { ProductDetailSkeleton } from '../../components/skeleton'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { useCartStore } from '../../store/cartStore'
import { notify } from '../../store/feedbackStore'
import { merchantService } from '../../services'
import type { MenuItem, MenuOptionGroup } from '../../services'
import { cantidadInicialPromocion, unidadesCobradas, aplicacionesDisponibles } from '../../utils/promotionNavigation'
import { ProductPromotionInfo } from '../../components/courier/ProductPromotionInfo'
import { precioConComision, precioConOpciones } from '../../utils'
import { MerchantPhoto } from '../../components/MerchantPhoto'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { formatCurrency } from '../../utils'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList, 'Product'>
type ProductRouteProp = RouteProp<CourierStackParamList, 'Product'>

const MAX_NOTE_LENGTH = 300

/** Lo que el comercio cargó en su panel, ya resuelto para esta pantalla. */
interface ProductData {
  item: MenuItem
  groups: MenuOptionGroup[]
  menuVersion: number
  merchantOpen: boolean
  closedReason: string
  /** 2026-11-15: comisión de la pasarela para mostrar el precio; `null` sin pasarela. */
  serviceFee: { rate: number; fixed: number } | null
}

export const ProductScreen = () => {
  // El botón de agregar queda por encima de la barra del sistema.
  const bottomSpace = useBottomSpace()
  const navigation = useNavigation<NavigationProp>()
  const route = useRoute<ProductRouteProp>()
  const { merchantId, productId, promotionId, listId } = route.params

  const addItem = useCartStore((s) => s.addItem)

  const [data, setData] = useState<ProductData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [quantity, setQuantity] = useState(1)
  const addingRef = useRef(false)
  const [adding, setAdding] = useState(false)
  /** Opciones elegidas por grupo. Un grupo de una sola elección guarda un id. */
  const [selection, setSelection] = useState<Record<string, string[]>>({})
  const [note, setNote] = useState('')

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      // La carta trae el producto con su precio ya promocionado; las opciones
      // van aparte porque la carta entera no las carga.
      const [menu, groups] = await Promise.all([
        merchantService.getMerchantMenu(merchantId, listId),
        // Plan 84 (C5): las opciones de ESTE local; lo agotado ahí no sale.
        merchantService.getMenuItemOptions(productId, merchantId),
      ])

      const item =
        menu.categories.flatMap((c) => c.items).find((i) => i.id === productId) ??
        menu.uncategorized.find((i) => i.id === productId)

      if (!item) {
        setError('Este producto ya no está en la carta.')
        setData(null)
        return
      }

      setQuantity(cantidadInicialPromocion(item.promo, promotionId))
      setData({
        item,
        groups,
        menuVersion: menu.menuVersion,
        merchantOpen: menu.available.abierto,
        closedReason: menu.available.motivo,
        serviceFee: menu.serviceFee ?? null,
      })
      // Preselección de los grupos obligatorios de una sola elección: es lo que
      // el comercio marcó como imprescindible y no tiene sentido pedirlo vacío.
      setSelection(
        Object.fromEntries(
          groups
            .filter((g) => g.minSelect >= 1 && g.maxSelect === 1 && g.options.length > 0)
            .map((g) => [g.id, [g.options[0].id]]),
        ),
      )
    } catch (err: any) {
      setError(err?.message || 'No pudimos cargar el producto')
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [merchantId, productId, promotionId])

  // El precio y las opciones los cambia el comercio: entrar al producto
  // relee, para no armar el pedido sobre una carta vieja.
  useFocusEffect(
    useCallback(() => {
      fetchData()
    }, [fetchData]),
  )

  const toggleOption = useCallback(
    (group: MenuOptionGroup, optionId: string) => {
      setSelection((prev) => {
        const current = prev[group.id] ?? []

        if (group.maxSelect === 1) {
          // Elección única: volver a tocar la elegida la quita, pero solo si el
          // grupo es opcional.
          if (current[0] === optionId) {
            return group.minSelect >= 1 ? prev : { ...prev, [group.id]: [] }
          }
          return { ...prev, [group.id]: [optionId] }
        }

        if (current.includes(optionId)) {
          return { ...prev, [group.id]: current.filter((id) => id !== optionId) }
        }
        if (current.length >= group.maxSelect) {
          notify.info(`"${group.name}"`, `Puedes elegir hasta ${group.maxSelect}.`)
          return prev
        }
        return { ...prev, [group.id]: [...current, optionId] }
      })
    },
    [],
  )

  /** Las opciones elegidas, con su grupo y su recargo. */
  const chosenOptions = useMemo(() => {
    if (!data) return []
    return data.groups.flatMap((group) =>
      (selection[group.id] ?? []).flatMap((optionId) => {
        const option = group.options.find((o) => o.id === optionId)
        if (!option) return []
        return [
          {
            groupId: group.id,
            groupName: group.name,
            optionId: option.id,
            optionName: option.name,
            priceDelta: option.priceDelta,
          },
        ]
      }),
    )
  }, [data, selection])

  // Mostrado con la comisión porcentual, igual que la carta y el carrito.
  const extras = chosenOptions.map(o=>o.priceDelta)
  const promo = data?.item.promo
  const beneficiadas = promo?.redemptionMode === 'APPLICATIONS' && promo.kind !== 'CANTIDAD' ? Math.min(quantity,aplicacionesDisponibles(promo)) : quantity
  const lineTotal = promo?.redemptionMode === 'APPLICATIONS' && promo.kind !== 'CANTIDAD'
    ? precioConOpciones(data?.item.price ?? 0, extras, data?.serviceFee)*beneficiadas + precioConOpciones(data?.item.listPrice ?? 0, extras, data?.serviceFee)*(quantity-beneficiadas)
    : precioConOpciones(data?.item.price ?? 0, extras, data?.serviceFee)*unidadesCobradas(quantity,promo ?? null)

  /** El primer grupo que no cumple su mínimo o máximo, o `null` si todo está bien. */
  const invalidGroup = useMemo(() => {
    if (!data) return null
    return (
      data.groups.find((g) => {
        const count = (selection[g.id] ?? []).length
        return count < g.minSelect || count > g.maxSelect
      }) ?? null
    )
  }, [data, selection])

  const handleAddToCart = useCallback(async () => {
    if (!data || addingRef.current) return

    if (!data.merchantOpen) {
      notify.warning('El comercio está cerrado', data.closedReason)
      return
    }
    if (invalidGroup) {
      const { minSelect, maxSelect, name } = invalidGroup
      notify.warning(
        `Falta elegir "${name}"`,
        minSelect === maxSelect
          ? `Elige ${minSelect}.`
          : `Elige entre ${minSelect} y ${maxSelect}.`,
      )
      return
    }

    // `price` es el unitario BASE: los deltas de opciones los suma el store al
    // calcular el subtotal. Mandar acá el precio ya sumado los cobraría dos veces.
    addingRef.current = true
    setAdding(true)
    try {
      const added = await addItem(
        {
          id: data.item.id,
          name: data.item.name,
          description: data.item.description,
          photoUrl: data.item.photoUrl,
          price: data.item.price,
          options: chosenOptions,
          merchantId,
          note: note.trim() || undefined,
          menuVersion: data.menuVersion,
          listId: listId ?? null,
        },
        quantity,
      )

      if (!added) return
      notify.success('Agregado al carrito', `${data.item.name} ×${quantity}`)
      navigation.goBack()
    } finally {
      addingRef.current = false
      setAdding(false)
    }
  }, [data, invalidGroup, chosenOptions, addItem, merchantId, note, quantity, navigation])

  if (loading || error || !data) {
    return (
      <ScreenState
        loading={loading}
        error={error ?? (data ? null : 'Producto no encontrado')}
        onRetry={fetchData}
        skeleton={<ProductDetailSkeleton />}
      />
    )
  }

  const { item, groups } = data
  const hasDiscount = item.listPrice > item.price

  return (
    <View style={styles.container}>
      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        <MerchantPhoto
          uri={item.photoUrl}
          style={[styles.productImage, clayShadow]}
          iconName="fast-food-outline"
          iconSize={64}
        />

        <View style={styles.productInfo}>
          <Text style={styles.productName}>{item.name}</Text>
          {!!item.description && <Text style={styles.productDescription}>{item.description}</Text>}
          <View style={styles.priceRow}>
            <Text style={styles.productPrice}>{formatCurrency(precioConComision(item.price, data.serviceFee))}</Text>
            {hasDiscount && <Text style={styles.listPrice}>{formatCurrency(precioConComision(item.listPrice, data.serviceFee))}</Text>}
          </View>

          {item.requiresAgeCheck && (
            <Text style={styles.ageWarning}>
              Producto restringido: te pedirán documento al recibirlo.
            </Text>
          )}
        </View>

        {promotionId && item.promo?.id !== promotionId && (
          <View style={[styles.closedBanner, clayShadow]}>
            <Text style={styles.productDescription}>La promoción seleccionada ya no está disponible para este producto. Revisa el precio y las ofertas vigentes antes de agregarlo.</Text>
          </View>
        )}
        <ProductPromotionInfo item={item} serviceFee={data.serviceFee}/>

        {!data.merchantOpen && (
          <View style={[styles.closedBanner, clayShadow]}>
            <Ionicons name="time-outline" size={18} color={Colors.warning} />
            <Text style={styles.closedText}>{data.closedReason || 'El comercio está cerrado'}</Text>
          </View>
        )}

        {groups.map((group) => {
          const chosen = selection[group.id] ?? []
          return (
            <View key={group.id} style={[styles.optionSection, clayShadow]}>
              <Text style={styles.optionTitle}>
                {group.name}
                {group.minSelect >= 1 && <Text style={styles.required}> *</Text>}
              </Text>
              <Text style={styles.optionRule}>
                {group.maxSelect === 1
                  ? group.minSelect >= 1
                    ? 'Elige una'
                    : 'Elige una (opcional)'
                  : `Elige ${group.minSelect === 0 ? 'hasta' : `entre ${group.minSelect} y`} ${group.maxSelect}`}
              </Text>

              {group.options.map((option) => {
                const selected = chosen.includes(option.id)
                return (
                  <TouchableOpacity accessibilityRole="button"
                    key={option.id}
                    style={[styles.optionChoice, selected && styles.optionSelected]}
                    onPress={() => toggleOption(group, option.id)}
                  >
                    <View style={[styles.optionRadio, selected && styles.optionRadioSelected]}>
                      {selected && <Ionicons name="checkmark" size={16} color={Colors.white} />}
                    </View>
                    <Text style={styles.optionName}>{option.name}</Text>
                    {option.priceDelta !== 0 && (
                      <Text style={styles.optionPrice}>{option.priceDelta > 0 ? '+' : '−'} {formatCurrency(Math.abs(precioConComision(option.priceDelta, data.serviceFee)))}</Text>
                    )}
                  </TouchableOpacity>
                )
              })}
            </View>
          )
        })}

        <View style={[styles.notesSection, clayShadow]}>
          <Text style={styles.notesTitle}>Notas especiales</Text>
          <TextInput
            style={styles.notesInput}
            placeholder="Ej: Sin cebolla, poco cocida..."
            placeholderTextColor={Colors.textDisabled}
            value={note}
            onChangeText={setNote}
            multiline
            numberOfLines={3}
            maxLength={MAX_NOTE_LENGTH}
          />
        </View>

        <View style={styles.bottomSpacer} />
      </ScrollView>

      <View style={[styles.bottomBar, clayShadow, { paddingBottom: bottomSpace.footer }]}>
        <View style={styles.quantityContainer}>
          <TouchableOpacity accessibilityLabel="Una menos" accessibilityRole="button"
            style={styles.quantityButton}
            onPress={() => setQuantity(Math.max(1, quantity - 1))}
          >
            <Ionicons name="remove-circle" size={32} color={Colors.primary} />
          </TouchableOpacity>
          <Text style={styles.quantityText}>{quantity}</Text>
          <TouchableOpacity accessibilityLabel="Una más" accessibilityRole="button" style={styles.quantityButton} onPress={() => setQuantity(quantity + 1)}>
            <Ionicons name="add-circle" size={32} color={Colors.primary} />
          </TouchableOpacity>
        </View>

        <TouchableOpacity accessibilityRole="button"
          style={[styles.addButton, clayShadow, (!data.merchantOpen || adding) && styles.addButtonDisabled]}
          onPress={handleAddToCart}
          disabled={!data.merchantOpen || adding}
        >
          <Text style={styles.addButtonText}>Agregar {formatCurrency(lineTotal)}</Text>
        </TouchableOpacity>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    flex: 1,
    padding: spacing.margin,
  },
  productImage: {
    height: 200,
    borderRadius: radius.xl,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  productInfo: {
    marginBottom: spacing.lg,
  },
  productName: {
    ...typography.headline,
    marginBottom: spacing.sm,
  },
  productDescription: {
    ...typography.body,
    color: Colors.textSecondary,
    marginBottom: spacing.sm,
    lineHeight: 24,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.sm,
  },
  productPrice: {
    ...typography.title,
    color: Colors.primaryText,
  },
  listPrice: {
    ...typography.body,
    color: Colors.textDisabled,
    textDecorationLine: 'line-through',
  },
  promoTag: {
    ...typography.small,
    color: Colors.successText,
    marginTop: 4,
  },
  ageWarning: {
    ...typography.small,
    color: Colors.warningText,
    marginTop: 4,
  },
  closedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  closedText: {
    ...typography.small,
    color: Colors.textSecondary,
    flex: 1,
  },
  optionSection: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  optionTitle: {
    ...typography.bodyBold,
    marginBottom: 2,
  },
  optionRule: {
    ...typography.small,
    color: Colors.textSecondary,
    marginBottom: spacing.md,
  },
  required: {
    color: Colors.errorText,
  },
  optionChoice: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    marginBottom: spacing.xs,
  },
  optionSelected: {
    backgroundColor: Colors.chipBg,
  },
  optionRadio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  optionRadioSelected: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  optionName: {
    ...typography.body,
    flex: 1,
  },
  optionPrice: {
    ...typography.body,
    color: Colors.textSecondary,
  },
  notesSection: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  notesTitle: {
    ...typography.bodyBold,
    marginBottom: spacing.sm,
  },
  notesInput: {
    ...typography.body,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: radius.md,
    padding: spacing.sm,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  bottomBar: {
    backgroundColor: Colors.surface,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  quantityContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  quantityButton: {
    padding: 4,
  },
  quantityText: {
    ...typography.title,
    minWidth: 32,
    textAlign: 'center',
  },
  addButton: {
    flex: 1,
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  addButtonDisabled: {
    opacity: 0.5,
  },
  addButtonText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
  bottomSpacer: {
    height: spacing.xxl,
  },
})
