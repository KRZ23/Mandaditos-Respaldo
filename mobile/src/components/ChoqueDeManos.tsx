import React, { useEffect, useRef } from 'react'
import { Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { BottomWaves } from '../screens/auth/login/BottomWaves'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
  interpolate,
  type SharedValue,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { Colors } from '../theme/colors'
import { typography } from '../theme/claymorphism'

interface ChoqueDeManosProps {
  visible: boolean
  titulo?: string
  subtitulo?: string
  /** Se llama al terminar (o al tocar la pantalla para saltarla). */
  onFin: () => void
}

const DURACION_MS = 2200
const CHISPAS = 10

/**
 * Celebración al cerrar un mandado (2026-11-09): dos manos que chocan, un
 * estallido de chispas y el título. Después, `onFin` lleva a cada uno a su
 * pantalla principal. Se salta tocando la pantalla.
 */
export const ChoqueDeManos = ({
  visible,
  titulo = '¡Mandado completado!',
  subtitulo = 'Buen trabajo. Gracias por usar Mandaditos.',
  onFin,
}: ChoqueDeManosProps) => {
  const fondo = useSharedValue(0)
  const manos = useSharedValue(0) // 0 separadas → 1 juntas
  const golpe = useSharedValue(0) // estallido
  const texto = useSharedValue(0)
  // El temporizador y el toque pueden llegar los dos: `onFin` navega, y dos
  // veces navegaría dos veces.
  const terminado = useRef(false)
  const terminar = () => {
    if (terminado.current) return
    terminado.current = true
    onFin()
  }

  useEffect(() => {
    if (!visible) return
    terminado.current = false
    const rm = ReduceMotion.System
    fondo.value = 0
    manos.value = 0
    golpe.value = 0
    texto.value = 0
    fondo.value = withTiming(1, { duration: 200, reduceMotion: rm })
    manos.value = withDelay(150, withTiming(1, { duration: 380, easing: Easing.in(Easing.quad), reduceMotion: rm }))
    golpe.value = withDelay(530, withTiming(1, { duration: 650, easing: Easing.out(Easing.cubic), reduceMotion: rm }))
    texto.value = withDelay(600, withSpring(1, { damping: 14, reduceMotion: rm }))
    const id = setTimeout(() => {
      fondo.value = withTiming(0, { duration: 220, reduceMotion: rm }, (ok) => {
        if (ok) scheduleOnRN(terminar)
      })
    }, DURACION_MS)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])

  const { width: ancho } = useWindowDimensions()
  const fondoStyle = useAnimatedStyle(() => ({ opacity: fondo.value }))
  // Al chocar, un rebote: las manos se aprietan y vuelven.
  const rebote = useAnimatedStyle(() => ({
    transform: [{ scale: interpolate(golpe.value, [0, 0.15, 0.4, 1], [1, 1.18, 0.96, 1]) }],
  }))
  const izquierda = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(manos.value, [0, 1], [-120, -30]) },
      { rotate: `${interpolate(manos.value, [0, 1], [-25, -8])}deg` },
    ],
  }))
  const derecha = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(manos.value, [0, 1], [120, 30]) },
      { rotate: `${interpolate(manos.value, [0, 1], [25, 8])}deg` },
    ],
  }))
  const anillo = useAnimatedStyle(() => ({
    opacity: interpolate(golpe.value, [0, 0.1, 1], [0, 0.9, 0]),
    transform: [{ scale: interpolate(golpe.value, [0, 1], [0.3, 2.2]) }],
  }))
  const textoStyle = useAnimatedStyle(() => ({
    opacity: texto.value,
    transform: [{ translateY: interpolate(texto.value, [0, 1], [16, 0]) }],
  }))

  if (!visible) return null

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={terminar}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.fondo, fondoStyle]}>
        {/* 2026-11-12: las olas del menú cierran la celebración. */}
        <BottomWaves width={ancho} />
        <Pressable
          style={styles.centro}
          onPress={terminar}
          accessibilityRole="button"
          accessibilityLabel={`${titulo}. Toca para continuar`}
        >
          <View style={styles.escena}>
            <Animated.View style={[styles.anillo, anillo]} />
            {Array.from({ length: CHISPAS }, (_, i) => (
              <Chispa key={i} indice={i} golpe={golpe} />
            ))}
            <Animated.View style={[styles.manos, rebote]}>
              <Animated.View style={izquierda}>
                <MaterialCommunityIcons name="hand-back-right" size={86} color={Colors.primary} />
              </Animated.View>
              <Animated.View style={[styles.manoDerecha, derecha]}>
                <MaterialCommunityIcons name="hand-back-left" size={86} color={Colors.success} />
              </Animated.View>
            </Animated.View>
          </View>
          <Animated.View style={[styles.textos, textoStyle]}>
            <Text style={styles.titulo}>{titulo}</Text>
            <Text style={styles.subtitulo}>{subtitulo}</Text>
          </Animated.View>
        </Pressable>
      </Animated.View>
    </Modal>
  )
}

const COLORES_CHISPA = [Colors.primary, Colors.success, Colors.warning]

const Chispa = ({ indice, golpe }: { indice: number; golpe: SharedValue<number> }) => {
  const angulo = (indice / CHISPAS) * Math.PI * 2
  const distancia = 90 + (indice % 3) * 18
  const estilo = useAnimatedStyle(() => ({
    opacity: interpolate(golpe.value, [0, 0.05, 0.7, 1], [0, 1, 1, 0]),
    transform: [
      { translateX: Math.cos(angulo) * distancia * golpe.value },
      { translateY: Math.sin(angulo) * distancia * golpe.value },
      { scale: interpolate(golpe.value, [0, 0.3, 1], [0.4, 1, 0.6]) },
    ],
  }))
  return (
    <Animated.View
      style={[styles.chispa, { backgroundColor: COLORES_CHISPA[indice % COLORES_CHISPA.length] }, estilo]}
    />
  )
}

const styles = StyleSheet.create({
  fondo: {
    backgroundColor: Colors.background,
  },
  centro: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 28,
  },
  escena: {
    width: 260,
    height: 200,
    alignItems: 'center',
    justifyContent: 'center',
  },
  manos: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  manoDerecha: {
    marginLeft: -20,
  },
  anillo: {
    position: 'absolute',
    width: 110,
    height: 110,
    borderRadius: 55,
    borderWidth: 6,
    borderColor: Colors.primaryBorder,
  },
  chispa: {
    position: 'absolute',
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  textos: {
    alignItems: 'center',
    gap: 6,
  },
  titulo: {
    ...typography.headline,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  subtitulo: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
})
