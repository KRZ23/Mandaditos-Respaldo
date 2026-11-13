import React, { useEffect, useState } from 'react'
import { ActivityIndicator, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  Extrapolation,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { radius, typography } from '../theme/claymorphism'

const ALTO = 60
const PERILLA = 52
const MARGEN = (ALTO - PERILLA) / 2
/** Qué tanto hay que arrastrar (fracción del recorrido) para que cuente. */
const UMBRAL = 0.85

interface SlideToConfirmProps {
  /** Lo que pasa al deslizar: "Llegué al punto de recojo". */
  label: string
  onConfirm: () => void
  /** Mientras guarda: la perilla se queda al final con un spinner. */
  busy?: boolean
  /** Bloqueado: se ve gris y no se mueve. */
  disabled?: boolean
  /** Por qué está bloqueado, debajo del riel. */
  disabledHint?: string
  icon?: keyof typeof Ionicons.glyphMap
  color?: string
}

/**
 * Riel para deslizar y confirmar (2026-11-09).
 *
 * Los pasos de la entrega iban en botones, y un toque en falso con el teléfono
 * en el bolsillo o en el soporte de la moto marcaba "llegué" sin haber llegado.
 * Deslizar casi hasta el final no pasa por accidente.
 *
 * Con lector de pantalla no se puede arrastrar: la acción "activate" confirma
 * igual, con su etiqueta.
 */
export const SlideToConfirm = ({
  label,
  onConfirm,
  busy = false,
  disabled = false,
  disabledHint,
  icon = 'chevron-forward',
  color = Colors.primary,
}: SlideToConfirmProps) => {
  const [ancho, setAncho] = useState(0)
  const recorrido = Math.max(0, ancho - PERILLA - MARGEN * 2)
  const x = useSharedValue(0)
  const inicio = useSharedValue(0)

  // Terminado de guardar (bien o mal), la perilla vuelve: si el paso avanzó,
  // la pantalla monta otro riel; si falló, se puede intentar de nuevo.
  useEffect(() => {
    if (!busy) x.value = withSpring(0, { damping: 18 })
  }, [busy, x])

  const confirmar = () => onConfirm()

  const pan = Gesture.Pan()
    .enabled(!disabled && !busy && recorrido > 0)
    .activeOffsetX([-8, 8])
    .onBegin(() => {
      inicio.value = x.value
    })
    .onUpdate((e) => {
      x.value = Math.min(recorrido, Math.max(0, inicio.value + e.translationX))
    })
    .onEnd(() => {
      if (x.value >= recorrido * UMBRAL) {
        x.value = withTiming(recorrido, { duration: 120 })
        scheduleOnRN(confirmar)
      } else {
        x.value = withSpring(0, { damping: 18 })
      }
    })

  const perillaStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }))
  const rellenoStyle = useAnimatedStyle(() => ({ width: x.value + PERILLA + MARGEN * 2 }))
  const textoStyle = useAnimatedStyle(() => ({
    opacity: interpolate(x.value, [0, Math.max(1, recorrido * 0.6)], [1, 0], Extrapolation.CLAMP),
  }))

  const onLayout = (e: LayoutChangeEvent) => setAncho(e.nativeEvent.layout.width)
  const tono = disabled ? Colors.textDisabled : color

  return (
    <View style={styles.envoltura}>
      <View
        style={[styles.riel, { backgroundColor: disabled ? Colors.border : Colors.chipBg }]}
        onLayout={onLayout}
        accessible
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={disabled ? disabledHint : 'Desliza a la derecha para confirmar'}
        accessibilityState={{ disabled: disabled || busy, busy }}
        accessibilityActions={[{ name: 'activate', label }]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'activate' && !disabled && !busy) onConfirm()
        }}
      >
        <Animated.View style={[styles.relleno, { backgroundColor: tono }, rellenoStyle]} />
        <Animated.Text style={[styles.texto, { color: disabled ? Colors.textSecondary : Colors.textPrimary }, textoStyle]} numberOfLines={1}>
          {busy ? 'Guardando…' : label}
        </Animated.Text>
        <GestureDetector gesture={pan}>
          <Animated.View style={[styles.perilla, { backgroundColor: tono }, perillaStyle]}>
            {busy ? (
              <ActivityIndicator color={Colors.white} />
            ) : (
              <Ionicons name={disabled ? 'lock-closed' : icon} size={24} color={Colors.white} />
            )}
          </Animated.View>
        </GestureDetector>
      </View>
      {disabled && disabledHint ? <Text style={styles.pista}>{disabledHint}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  envoltura: {
    gap: 6,
  },
  riel: {
    height: ALTO,
    borderRadius: radius.full,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  relleno: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: radius.full,
    opacity: 0.22,
  },
  texto: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    textAlign: 'center',
    paddingLeft: PERILLA + MARGEN * 2,
    paddingRight: 16,
  },
  perilla: {
    position: 'absolute',
    left: MARGEN,
    width: PERILLA,
    height: PERILLA,
    borderRadius: PERILLA / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pista: {
    ...typography.small,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
})
