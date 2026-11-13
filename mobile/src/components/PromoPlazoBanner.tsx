import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors, tint } from '../theme/colors'
import { typography, radius } from '../theme/claymorphism'

/**
 * Plan 92: "Paga en los próximos 9:41 para mantener la promoción". Solo se
 * muestra con un plazo vivo; al llegar a cero dice que se está actualizando el
 * precio mientras el servidor confirma el monto nuevo.
 */
export function PromoPlazoBanner({ segundos }: { segundos: number }) {
  const min = Math.floor(segundos / 60)
  const seg = String(segundos % 60).padStart(2, '0')
  const vencida = segundos <= 0
  return (
    <View style={styles.banner} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Ionicons name={vencida ? 'hourglass-outline' : 'pricetag-outline'} size={20} color={Colors.warningText} />
      <Text style={styles.texto}>
        {vencida ? (
          'La promoción venció. Estamos actualizando el precio…'
        ) : (
          <>
            Paga en los próximos <Text style={styles.reloj}>{min}:{seg}</Text> para mantener la promoción.
          </>
        )}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: tint(Colors.warning, 0.12, Colors.background),
    borderWidth: 1,
    borderColor: Colors.warningBorder,
  },
  texto: {
    ...typography.caption,
    fontFamily: 'NunitoSans_600SemiBold',
    color: Colors.textPrimary,
    flex: 1,
  },
  reloj: {
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.warningText,
  },
})
