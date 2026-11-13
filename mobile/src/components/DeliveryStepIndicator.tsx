import React from 'react'
import { View, Text, StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { clay, radius } from '../theme/claymorphism'
import type { DeliveryStatus } from '../types'
import { DELIVERY_STEPS, DELIVERY_STATUS_INDEX } from '../config/deliveryProgress'

type Icono = keyof typeof Ionicons.glyphMap

export interface PasoHorizontal {
  label: string
  icon: Icono
}

interface PasosHorizontalesProps {
  pasos: readonly PasoHorizontal[]
  /** Índice del paso en curso. `-1`: ninguno empezó. `pasos.length`: todos hechos. */
  activo: number
  /** Sin tarjeta propia: para ir dentro de otra (la lista de pedidos). */
  plano?: boolean
  /** Más chico, para las tarjetas de la lista. */
  compacto?: boolean
  style?: StyleProp<ViewStyle>
}

/**
 * Pasos en una fila, con ícono y nombre (2026-11-12). Lo usan la cocina y el
 * reparto, en el seguimiento y en la lista, para que se lean igual: antes la
 * cocina iba vertical y el reparto horizontal, y la lista solo pintaba rayas
 * sin decir en qué paso iba.
 */
export const PasosHorizontales = ({ pasos, activo, plano = false, compacto = false, style }: PasosHorizontalesProps) => {
  const tam = compacto ? 24 : 28
  return (
    <View
      style={[styles.container, plano ? styles.plano : styles.tarjeta, style]}
      accessibilityRole="progressbar"
      accessibilityLabel={
        activo >= pasos.length
          ? 'Todos los pasos completados'
          : activo < 0
            ? 'Todavía no empieza'
            : `Paso ${activo + 1} de ${pasos.length}: ${pasos[activo].label}`
      }
    >
      {pasos.map((paso, index) => {
        const hecho = index < activo
        const actual = index === activo
        return (
          // Cada paso, una columna del mismo ancho; la raya va de su centro al
          // centro del siguiente, por detrás de los círculos.
          <View key={paso.label} style={styles.step}>
            {index < pasos.length - 1 && (
              <View style={[styles.line, { top: tam / 2 - 1 }, hecho && styles.lineHecha]} />
            )}
            <View
              style={[
                styles.circle,
                { width: tam, height: tam, borderRadius: tam / 2 },
                hecho && styles.circleHecho,
                actual && styles.circleActual,
                !hecho && !actual && styles.circleFuturo,
              ]}
            >
              <Ionicons
                name={hecho ? 'checkmark' : paso.icon}
                size={compacto ? 13 : 16}
                color={hecho || actual ? Colors.white : Colors.textDisabled}
              />
            </View>
            <Text
              numberOfLines={2}
              style={[
                styles.label,
                compacto && styles.labelCompacto,
                (hecho || actual) && styles.labelHecho,
                actual && styles.labelActual,
              ]}
            >
              {paso.label}
            </Text>
          </View>
        )
      })}
    </View>
  )
}

interface DeliveryStepIndicatorProps {
  currentStatus: DeliveryStatus
  /** El pedido ya se cerró: el último paso también va con su check. */
  terminado?: boolean
  plano?: boolean
  compacto?: boolean
  style?: StyleProp<ViewStyle>
}

/** Los pasos del reparto, iguales para Mandados y Courier. */
export const DeliveryStepIndicator = ({ currentStatus, terminado = false, ...resto }: DeliveryStepIndicatorProps) => (
  <PasosHorizontales
    pasos={DELIVERY_STEPS}
    activo={terminado ? DELIVERY_STEPS.length : DELIVERY_STATUS_INDEX[currentStatus]}
    {...resto}
  />
)

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  tarjeta: {
    paddingVertical: 20,
    paddingHorizontal: 12,
    ...clay.card,
    borderRadius: radius.lg,
  },
  plano: { paddingVertical: 4 },
  step: { flex: 1, alignItems: 'center', gap: 6 },
  circle: { alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  circleHecho: { backgroundColor: Colors.success },
  circleActual: { backgroundColor: Colors.primary },
  circleFuturo: { backgroundColor: Colors.surface, borderWidth: 2, borderColor: Colors.border },
  label: {
    paddingHorizontal: 2,
    fontSize: 11,
    lineHeight: 14,
    fontFamily: 'NunitoSans_700Bold',
    textAlign: 'center',
    color: Colors.textDisabled,
  },
  labelCompacto: { fontSize: 10, lineHeight: 13 },
  labelHecho: { color: Colors.textSecondary },
  labelActual: { color: Colors.textPrimary, fontFamily: 'NunitoSans_800ExtraBold' },
  line: { position: 'absolute', left: '50%', width: '100%', height: 2, backgroundColor: Colors.border },
  lineHecha: { backgroundColor: Colors.success },
})
