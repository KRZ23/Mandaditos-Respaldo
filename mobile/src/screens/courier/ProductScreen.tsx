import React, { useState } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, useRoute } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList, 'Product'>

const productsData: Record<string, {
  name: string
  description: string
  price: number
  options: Array<{
    id: string
    name: string
    type: 'single' | 'multiple'
    required: boolean
    choices: Array<{ id: string; name: string; price: number }>
  }>
}> = {
  'p1': {
    name: 'Hamburguesa Clásica',
    description: 'Deliciosa hamburguesa con carne 100% vacuno, lechuga fresca, tomate, cebolla y nuestra salsa especial.',
    price: 18.00,
    options: [
      {
        id: 'size',
        name: 'Tamaño',
        type: 'single',
        required: true,
        choices: [
          { id: 's', name: 'Pequeña', price: 0 },
          { id: 'm', name: 'Mediana', price: 3.00 },
          { id: 'l', name: 'Grande', price: 6.00 },
        ],
      },
      {
        id: 'extras',
        name: 'Extras',
        type: 'multiple',
        required: false,
        choices: [
          { id: 'cheese', name: 'Queso adicional', price: 2.00 },
          { id: 'bacon', name: 'Tocino', price: 3.00 },
          { id: 'avocado', name: 'Aguacate', price: 4.00 },
        ],
      },
    ],
  },
}

export const ProductScreen = () => {
  const navigation = useNavigation<NavigationProp>()
  const route = useRoute()
  const { merchantId, productId } = route.params as { merchantId: string; productId: string }
  const product = productsData[productId] || productsData['p1']

  const [quantity, setQuantity] = useState(1)
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({})
  const [selectedExtras, setSelectedExtras] = useState<string[]>([])
  const [notes, setNotes] = useState('')

  const calculateTotal = () => {
    let total = product.price
    Object.values(selectedOptions).forEach((choiceId) => {
      const option = product.options.find((o) => o.type === 'single')
      const choice = option?.choices.find((c) => c.id === choiceId)
      if (choice) total += choice.price
    })
    selectedExtras.forEach((extraId) => {
      const option = product.options.find((o) => o.type === 'multiple')
      const choice = option?.choices.find((c) => c.id === extraId)
      if (choice) total += choice.price
    })
    return total * quantity
  }

  const handleOptionSelect = (optionId: string, choiceId: string) => {
    setSelectedOptions((prev) => ({ ...prev, [optionId]: choiceId }))
  }

  const handleExtraToggle = (choiceId: string) => {
    setSelectedExtras((prev) =>
      prev.includes(choiceId) ? prev.filter((id) => id !== choiceId) : [...prev, choiceId]
    )
  }

  const handleAddToCart = () => {
    // TODO: Add to cart store
    navigation.goBack()
  }

  return (
    <View style={styles.container}>
      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        <View style={[styles.productImage, clayShadow]}>
          <Ionicons name="fast-food-outline" size={64} color={Colors.textDisabled} />
        </View>

        <View style={styles.productInfo}>
          <Text style={styles.productName}>{product.name}</Text>
          <Text style={styles.productDescription}>{product.description}</Text>
          <Text style={styles.productPrice}>S/ {product.price.toFixed(2)}</Text>
        </View>

        {product.options.map((option) => (
          <View key={option.id} style={[styles.optionSection, clayShadow]}>
            <Text style={styles.optionTitle}>
              {option.name}
              {option.required && <Text style={styles.required}> *</Text>}
            </Text>
            {option.choices.map((choice) => (
              <TouchableOpacity
                key={choice.id}
                style={[
                  styles.optionChoice,
                  option.type === 'single' && selectedOptions[option.id] === choice.id && styles.optionSelected,
                  option.type === 'multiple' && selectedExtras.includes(choice.id) && styles.optionSelected,
                ]}
                onPress={() =>
                  option.type === 'single'
                    ? handleOptionSelect(option.id, choice.id)
                    : handleExtraToggle(choice.id)
                }
              >
                <View style={[
                  styles.optionRadio,
                  option.type === 'single' && selectedOptions[option.id] === choice.id && styles.optionRadioSelected,
                  option.type === 'multiple' && selectedExtras.includes(choice.id) && styles.optionRadioSelected,
                ]}>
                  {option.type === 'single' && selectedOptions[option.id] === choice.id && (
                    <Ionicons name="checkmark" size={16} color="#FFFFFF" />
                  )}
                  {option.type === 'multiple' && selectedExtras.includes(choice.id) && (
                    <Ionicons name="checkmark" size={16} color="#FFFFFF" />
                  )}
                </View>
                <Text style={styles.optionName}>{choice.name}</Text>
                {choice.price > 0 && (
                  <Text style={styles.optionPrice}>+ S/ {choice.price.toFixed(2)}</Text>
                )}
              </TouchableOpacity>
            ))}
          </View>
        ))}

        <View style={[styles.notesSection, clayShadow]}>
          <Text style={styles.notesTitle}>Notas especiales</Text>
          <TextInput
            style={styles.notesInput}
            placeholder="Ej: Sin cebolla, poco cocida..."
            placeholderTextColor={Colors.textDisabled}
            value={notes}
            onChangeText={setNotes}
            multiline
            numberOfLines={3}
          />
        </View>

        <View style={styles.bottomSpacer} />
      </ScrollView>

      <View style={[styles.bottomBar, clayShadow]}>
        <View style={styles.quantityContainer}>
          <TouchableOpacity
            style={styles.quantityButton}
            onPress={() => setQuantity(Math.max(1, quantity - 1))}
          >
            <Ionicons name="remove-circle" size={32} color={Colors.primary} />
          </TouchableOpacity>
          <Text style={styles.quantityText}>{quantity}</Text>
          <TouchableOpacity
            style={styles.quantityButton}
            onPress={() => setQuantity(quantity + 1)}
          >
            <Ionicons name="add-circle" size={32} color={Colors.primary} />
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={[styles.addButton, clayShadow]}
          onPress={handleAddToCart}
        >
          <Text style={styles.addButtonText}>Agregar S/ {calculateTotal().toFixed(2)}</Text>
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
  productPrice: {
    ...typography.title,
    color: Colors.primary,
  },
  optionSection: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  optionTitle: {
    ...typography.bodyBold,
    marginBottom: spacing.md,
  },
  required: {
    color: Colors.error,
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
    backgroundColor: '#FFF1ED',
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
  addButtonText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
  bottomSpacer: {
    height: spacing.xxl,
  },
})
