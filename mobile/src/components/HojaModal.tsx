import React, { useEffect, useState } from 'react'
import { Modal, StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { Colors } from '../theme/colors'
import { useTecladoAndroid } from '../hooks/useTecladoAndroid'

interface HojaModalProps {
  visible: boolean
  onRequestClose: () => void
  statusBarTranslucent?: boolean
  children: React.ReactNode
}

const ENTRA_MS = 280
const SALE_MS = 220

/**
 * Modal de hoja inferior con el fondo y la hoja animados por separado
 * (2026-11-09).
 *
 * `<Modal transparent animationType="slide">` desliza TODO junto: el fondo
 * oscuro subía y bajaba pegado a la hoja, como una cortina, en vez de
 * aparecer y desvanecerse. Acá el Modal no anima nada (`none`); el fondo hace
 * fundido y la hoja se desliza. Al cerrar, el Modal sigue montado hasta que
 * termina la salida: si no, la sombra desaparecía de golpe.
 *
 * El hijo pinta la hoja (y su zona de "tocar fuera para cerrar") SIN color de
 * fondo propio: el fondo lo pone este componente.
 */
export const HojaModal = ({ visible, onRequestClose, statusBarTranslucent, children }: HojaModalProps) => {
  const { height } = useWindowDimensions()
  const teclado = useTecladoAndroid()
  const [montado, setMontado] = useState(visible)
  const fondo = useSharedValue(0)
  const y = useSharedValue(height)

  useEffect(() => {
    if (visible) {
      setMontado(true)
      return
    }
    if (!montado) return
    const cfg = { duration: SALE_MS, easing: Easing.in(Easing.cubic), reduceMotion: ReduceMotion.System }
    fondo.value = withTiming(0, cfg)
    y.value = withTiming(height, cfg, (fin) => {
      if (fin) scheduleOnRN(setMontado, false)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])

  useEffect(() => {
    if (!montado || !visible) return
    y.value = height
    fondo.value = 0
    const cfg = { duration: ENTRA_MS, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }
    fondo.value = withTiming(1, cfg)
    y.value = withTiming(0, cfg)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [montado, visible])

  const fondoStyle = useAnimatedStyle(() => ({ opacity: fondo.value }))
  const hojaStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }))

  return (
    <Modal
      visible={montado}
      transparent
      animationType="none"
      onRequestClose={onRequestClose}
      statusBarTranslucent={statusBarTranslucent}
    >
      {/* El teclado: en Android, dentro de un Modal, nadie más lo compensa. */}
      <View style={[styles.flex, { paddingBottom: teclado }]}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.fondo, fondoStyle]} />
        <Animated.View style={[styles.flex, hojaStyle]}>{children}</Animated.View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  fondo: { backgroundColor: Colors.overlay },
})
