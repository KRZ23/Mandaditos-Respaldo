import React, { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native'
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { Colors } from '../../theme/colors'
import { radius as R } from '../../theme/claymorphism'

// ============================================================
// Skeletons de carga
// ============================================================
// Un skeleton dibuja la FORMA de lo que va a llegar —tarjetas, filas, fotos—
// en vez de un spinner en el medio. La pantalla no salta cuando llegan los
// datos y el usuario ya sabe qué tipo de cosa espera.
//
// Reglas:
// - Solo para la PRIMERA carga, cuando no hay nada que mostrar. Si ya hay
//   datos, se muestran y el refresco va por el RefreshControl de siempre.
// - Solo para leer. Una acción (pagar, enviar, aceptar) sigue con su spinner
//   en el botón: ahí lo que se espera es una respuesta, no un contenido.
// - Aparece tras `delay` ms: en una carga rápida no hay parpadeo de huesos.
// - Un solo pulso por grupo: todos los huesos leen el mismo valor animado,
//   laten a la vez y cuesta una sola animación en el hilo de UI. Late el
//   hueso, no la tarjeta: la tarjeta blanca queda firme.
// - Con "reducir movimiento" los huesos quedan quietos.
// - Para el lector de pantalla es un único "Cargando…", no 30 cajas vacías.

const PULSE_MS = 900
const MIN_OPACITY = 0.4

/** El pulso compartido del grupo. Fuera de un `Skeleton`, el hueso queda quieto. */
const PulseContext = createContext<SharedValue<number> | null>(null)

interface SkeletonProps {
  children: ReactNode
  /** Qué se está cargando, para el lector de pantalla. */
  label?: string
  /** Milisegundos antes de mostrarse. */
  delay?: number
  style?: StyleProp<ViewStyle>
}

/** Contenedor de un skeleton: pulsa a todos sus huesos a la vez. */
export const Skeleton = ({ children, label = 'Cargando', delay = 150, style }: SkeletonProps) => {
  const reduceMotion = useReducedMotion()
  const [visible, setVisible] = useState(delay <= 0)
  const opacity = useSharedValue(1)

  useEffect(() => {
    if (visible) return
    const id = setTimeout(() => setVisible(true), delay)
    return () => clearTimeout(id)
  }, [delay, visible])

  useEffect(() => {
    if (!visible || reduceMotion) return
    opacity.value = withRepeat(
      withTiming(MIN_OPACITY, { duration: PULSE_MS, easing: Easing.inOut(Easing.quad) }),
      -1,
      true,
    )
    return () => cancelAnimation(opacity)
  }, [visible, reduceMotion, opacity])

  // Durante el retraso no se pinta nada: un hueco vacío por 150 ms no se nota,
  // un destello de huesos sí.
  if (!visible) return <View style={style} />

  return (
    <View
      style={style}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`${label}…`}
      accessibilityState={{ busy: true }}
      importantForAccessibility="yes"
    >
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <PulseContext.Provider value={opacity}>{children}</PulseContext.Provider>
      </View>
    </View>
  )
}

interface BoneProps {
  width?: DimensionValue
  height?: number
  radius?: number
  style?: StyleProp<ViewStyle>
}

/** Una pieza gris del skeleton. Por defecto, una línea de texto. */
export const Bone = ({ width = '100%', height = 12, radius = 6, style }: BoneProps) => {
  const pulse = useContext(PulseContext)
  const animated = useAnimatedStyle(() => ({ opacity: pulse ? pulse.value : 1 }))
  return <Animated.View style={[styles.bone, { width, height, borderRadius: radius }, style, animated]} />
}

/** Un círculo: avatares, íconos. */
export const BoneCircle = ({ size = 40, style }: { size?: number; style?: StyleProp<ViewStyle> }) => (
  <Bone width={size} height={size} radius={size / 2} style={style} />
)

/** Una píldora: badges, chips. */
export const BonePill = ({ width = 64, height = 22 }: { width?: number; height?: number }) => (
  <Bone width={width} height={height} radius={R.sm} />
)

const styles = StyleSheet.create({
  bone: {
    backgroundColor: Colors.skeleton,
  },
})
