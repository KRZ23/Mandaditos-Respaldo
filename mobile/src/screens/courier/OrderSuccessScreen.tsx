import React, { useEffect, useState } from 'react'
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, useWindowDimensions } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, {
  Easing,
  FadeInDown,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { useSonidoDePago } from '../../hooks/useSonidoDePago'
import { BottomWaves, useAlturaOlas } from '../auth/login/BottomWaves'
import { pilaDesdeInicio } from '../../navigation/courierNav'
import { orderService } from '../../services'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList>

type Props = {
  route: {
    params: {
      orderId: string
      /** Ciclo 75: solo el pedido cobrado suena. */
      pagado?: boolean
    }
  }
}

interface Paso {
  icono: keyof typeof Ionicons.glyphMap
  titulo: string
  detalle: string
}

const PASOS_PAGADO: Paso[] = [
  { icono: 'restaurant', titulo: 'El local prepara tu pedido', detalle: 'Ya está en cocina.' },
  { icono: 'notifications', titulo: 'Te avisamos cuando esté listo', detalle: 'Llega una notificación.' },
  {
    icono: 'bicycle',
    titulo: 'Eliges dirección y repartidor',
    detalle: 'Confirmas en el mapa y aceptas una oferta.',
  },
]

/**
 * Plan 93 — pedido rápido: un comercio sin cocina (farmacia, bodega…) no
 * prepara nada y el pedido queda listo al pagarse. Prometer "ya está en
 * cocina" y "te avisamos cuando esté listo" sería inventar una espera.
 */
const PASOS_PAGADO_RAPIDO: Paso[] = [
  { icono: 'bag-check', titulo: 'Tu pedido ya está listo', detalle: 'El local no tiene que prepararlo.' },
  {
    icono: 'bicycle',
    titulo: 'Eliges dirección y repartidor',
    detalle: 'Confirmas en el mapa y aceptas una oferta.',
  },
]

const PASOS_SIN_PAGAR: Paso[] = [
  { icono: 'card', titulo: 'Paga tu pedido', detalle: 'Ahora o desde "Mis pedidos".' },
  { icono: 'restaurant', titulo: 'El local lo prepara', detalle: 'Empieza apenas se confirma el pago.' },
  { icono: 'bicycle', titulo: 'Eliges repartidor', detalle: 'Cuando esté listo para recoger.' },
]

/**
 * Pedido de Courier confirmado (2026-11-12).
 *
 * Rediseño: sello animado arriba, el código del pedido en una pastilla, qué
 * sigue en tres pasos y las olas de la app al pie (las mismas del login y el
 * menú). Sin pagar no hay pedido en cocina (ciclo 81): ahí el sello es ámbar y
 * los pasos empiezan por pagar.
 */
export const OrderSuccessScreen = ({ route }: Props) => {
  const navigation = useNavigation<NavigationProp>()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const alturaOlas = useAlturaOlas(width)
  const { orderId, pagado = true } = route.params

  // Suena acá y no en el checkout: esa pantalla se desmonta en el mismo
  // instante con `navigation.replace`, y el reproductor se libera con ella —el
  // sonido se cortaba a la mitad—.
  useSonidoDePago(pagado)

  // Las tres pantallas que llegan acá no saben si el comercio tiene cocina: se
  // le pregunta al pedido. Si falla, quedan los pasos de siempre.
  const [rapido, setRapido] = useState(false)
  useEffect(() => {
    if (!pagado) return
    let vivo = true
    orderService
      .getById(orderId)
      .then((o) => { if (vivo) setRapido(!!o.quickOrder) })
      .catch(() => {})
    return () => { vivo = false }
  }, [orderId, pagado])

  const tono = pagado ? Colors.success : Colors.warning
  const pasos = !pagado ? PASOS_SIN_PAGAR : rapido ? PASOS_PAGADO_RAPIDO : PASOS_PAGADO

  // Sello: entra con un rebote y deja un halo que respira.
  const sello = useSharedValue(0)
  const halo = useSharedValue(0)
  useEffect(() => {
    const rm = ReduceMotion.System
    sello.value = withSpring(1, { damping: 11, stiffness: 140, reduceMotion: rm })
    halo.value = withDelay(
      350,
      withRepeat(withTiming(1, { duration: 1800, easing: Easing.out(Easing.quad), reduceMotion: rm }), -1, false),
    )
  }, [sello, halo])
  const selloStyle = useAnimatedStyle(() => ({ transform: [{ scale: sello.value }] }))
  const haloStyle = useAnimatedStyle(() => ({
    opacity: 0.35 * (1 - halo.value),
    transform: [{ scale: 1 + halo.value * 0.6 }],
  }))

  return (
    <View style={styles.container}>
      <BottomWaves width={width} />
      <ScrollView
        contentContainerStyle={[
          styles.contenido,
          { paddingTop: insets.top + spacing.xl, paddingBottom: alturaOlas + spacing.lg },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.selloZona}>
          <Animated.View style={[styles.halo, { backgroundColor: tono }, haloStyle]} />
          <Animated.View style={[styles.sello, { backgroundColor: tono }, selloStyle]}>
            <Ionicons name={pagado ? 'checkmark' : 'time'} size={52} color={Colors.white} />
          </Animated.View>
        </View>

        <Animated.View entering={FadeInDown.delay(150).duration(350)} style={styles.cabecera}>
          <Text style={styles.title}>{pagado ? '¡Pedido confirmado!' : 'Falta pagar tu pedido'}</Text>
          <View style={styles.codigo}>
            <Ionicons name="receipt-outline" size={14} color={Colors.primaryText} />
            <Text style={styles.codigoTexto}>Pedido #{orderId.slice(0, 8).toUpperCase()}</Text>
          </View>
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(260).duration(350)} style={[styles.tarjeta, clayShadow]}>
          <Text style={styles.queSigue}>Qué sigue</Text>
          {pasos.map((paso, i) => {
            const actual = i === 0
            return (
              <View key={paso.titulo} style={styles.paso}>
                <View style={styles.pasoRiel}>
                  <View style={[styles.pasoIcono, actual ? { backgroundColor: tono } : styles.pasoIconoEspera]}>
                    <Ionicons name={paso.icono} size={16} color={actual ? Colors.white : Colors.textSecondary} />
                  </View>
                  {i < pasos.length - 1 ? <View style={styles.pasoLinea} /> : null}
                </View>
                <View style={styles.pasoTexto}>
                  <Text style={[styles.pasoTitulo, actual && styles.pasoTituloActual]}>{paso.titulo}</Text>
                  <Text style={styles.pasoDetalle}>{paso.detalle}</Text>
                </View>
              </View>
            )
          })}

          <View style={styles.nota}>
            <Ionicons name={pagado ? 'cash-outline' : 'alert-circle-outline'} size={16} color={Colors.textSecondary} />
            <Text style={styles.notaTexto}>
              {pagado
                ? 'La tarifa del reparto se paga en la puerta, al recibir.'
                : 'Si no lo pagas en unos 35 minutos se cancela solo, sin ningún cobro.'}
            </Text>
          </View>
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(360).duration(350)} style={styles.botones}>
          {!pagado && (
            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.button, clayShadow]}
              onPress={() => pilaDesdeInicio(navigation, { name: 'CourierOrders' }, { name: 'CourierPayment', params: { orderId } })}
            >
              <Ionicons name="card" size={18} color={Colors.white} />
              <Text style={styles.buttonText}>Pagar ahora</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            accessibilityRole="button"
            style={[pagado ? styles.button : styles.secondaryButton, pagado && clayShadow]}
            onPress={() => pilaDesdeInicio(navigation, { name: 'CourierOrders' }, { name: 'CourierTracking', params: { orderId } })}
          >
            <Ionicons name="navigate" size={18} color={pagado ? Colors.white : Colors.primaryText} />
            <Text style={pagado ? styles.buttonText : styles.secondaryButtonText}>Ver mi pedido</Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            style={styles.linkButton}
            onPress={() => pilaDesdeInicio(navigation)}
          >
            <Text style={styles.linkText}>Volver al inicio</Text>
          </TouchableOpacity>
        </Animated.View>
      </ScrollView>
    </View>
  )
}

const SELLO = 96

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  contenido: {
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    gap: spacing.lg,
  },
  selloZona: {
    width: SELLO * 1.7,
    height: SELLO * 1.7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  halo: {
    position: 'absolute',
    width: SELLO,
    height: SELLO,
    borderRadius: SELLO / 2,
  },
  sello: {
    width: SELLO,
    height: SELLO,
    borderRadius: SELLO / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 6,
    borderColor: Colors.white,
    ...clayShadow,
  },
  cabecera: {
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: -spacing.md,
  },
  title: {
    ...typography.headline,
    fontFamily: 'NunitoSans_800ExtraBold',
    fontSize: 26,
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  codigo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: Colors.chipBg,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
  },
  codigoTexto: {
    ...typography.caption,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.primaryText,
    letterSpacing: 0.5,
  },
  tarjeta: {
    width: '100%',
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.lg,
    gap: 4,
  },
  queSigue: {
    ...typography.small,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: spacing.sm,
  },
  paso: {
    flexDirection: 'row',
    gap: 12,
  },
  pasoRiel: {
    alignItems: 'center',
  },
  pasoIcono: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pasoIconoEspera: {
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  pasoLinea: {
    width: 2,
    flex: 1,
    minHeight: 14,
    backgroundColor: Colors.border,
    marginVertical: 2,
  },
  pasoTexto: {
    flex: 1,
    paddingBottom: spacing.md,
    paddingTop: 6,
  },
  pasoTitulo: {
    ...typography.bodyBold,
    color: Colors.textSecondary,
  },
  pasoTituloActual: {
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textPrimary,
  },
  pasoDetalle: {
    ...typography.small,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  nota: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
  },
  notaTexto: {
    ...typography.small,
    color: Colors.textSecondary,
    flex: 1,
  },
  botones: {
    width: '100%',
    gap: spacing.sm + 2,
  },
  button: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: Colors.primary,
    borderRadius: radius.full,
    minHeight: 54,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.white,
  },
  secondaryButton: {
    flexDirection: 'row',
    gap: 8,
    borderWidth: 1.5,
    borderColor: Colors.primary,
    backgroundColor: Colors.surface,
    borderRadius: radius.full,
    minHeight: 54,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.primaryText,
  },
  linkButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkText: {
    ...typography.bodyBold,
    color: Colors.textSecondary,
  },
})
