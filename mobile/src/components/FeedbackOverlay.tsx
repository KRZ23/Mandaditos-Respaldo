import React, { useEffect, useRef } from 'react'
import { View, Text, Animated, Pressable, StyleSheet, AccessibilityInfo } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { useShallow } from 'zustand/react/shallow'
import { useFeedbackStore, type FeedbackItem, type FeedbackKind } from '../store/feedbackStore'
import { Colors } from '../theme/colors'
import { typography, radius, clayShadow } from '../theme/claymorphism'

/**
 * Los avisos de la app, en una franja arriba (ciclo 29).
 *
 * Se monta una sola vez, en la raíz y por encima del navegador, así que
 * funciona igual con una hoja inferior abierta o un mapa a pantalla completa.
 * Nada de `Alert` del sistema: eso se ve como una caja de Android en medio de
 * una app que en todo lo demás es claymorphism.
 */

const ESTILO_POR_TIPO: Record<FeedbackKind, { color: string; icon: keyof typeof Ionicons.glyphMap }> = {
  error: { color: Colors.error, icon: 'alert-circle' },
  warning: { color: Colors.warning, icon: 'warning' },
  success: { color: Colors.success, icon: 'checkmark-circle' },
  info: { color: Colors.info, icon: 'information-circle' },
}

const Toast = ({ item, onDismiss }: { item: FeedbackItem; onDismiss: () => void }) => {
  // `useNativeDriver` para que la animación corra en el hilo nativo: estos
  // avisos aparecen justo cuando algo falló, que suele ser cuando el hilo de JS
  // está más ocupado.
  const anim = useRef(new Animated.Value(0)).current
  const { color, icon } = ESTILO_POR_TIPO[item.kind]

  useEffect(() => {
    Animated.spring(anim, {
      toValue: 1,
      useNativeDriver: true,
      damping: 18,
      stiffness: 180,
    }).start()

    // Quien usa lector de pantalla no ve la franja: se la anunciamos.
    AccessibilityInfo.announceForAccessibility?.(item.message)

    if (item.duration === null) return
    const timer = setTimeout(() => {
      Animated.timing(anim, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }).start(onDismiss)
    }, item.duration)
    return () => clearTimeout(timer)
  }, [item.duration, item.message])

  return (
    <Animated.View
      style={[
        styles.toast,
        {
          borderLeftColor: color,
          opacity: anim,
          transform: [
            { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] }) },
          ],
        },
      ]}
    >
      <Pressable style={styles.toastInner} onPress={onDismiss} accessibilityRole="alert">
        <Ionicons name={icon} size={22} color={color} />
        <View style={styles.texts}>
          <Text style={styles.message}>{item.message}</Text>
          {item.detail ? <Text style={styles.detail}>{item.detail}</Text> : null}
        </View>
        <Ionicons name="close" size={16} color={Colors.textDisabled} />
      </Pressable>
    </Animated.View>
  )
}

export const FeedbackOverlay = () => {
  const insets = useSafeAreaInsets()
  // `useShallow`: el array se recrea en cada cambio del store.
  const items = useFeedbackStore(useShallow((s) => s.items))
  const dismiss = useFeedbackStore((s) => s.dismiss)

  if (items.length === 0) return null

  return (
    // `box-none` deja pasar los toques al contenido de abajo; solo las franjas
    // reciben los suyos. Sin esto, el overlay bloquearía toda la pantalla.
    <View style={[styles.container, { top: insets.top + 8 }]} pointerEvents="box-none">
      {items.map((item) => (
        <Toast key={item.id} item={item} onDismiss={() => dismiss(item.id)} />
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    right: 0,
    paddingHorizontal: 12,
    gap: 8,
    // Por encima de la hoja inferior, que es lo más alto que hay en las
    // pantallas del cliente.
    zIndex: 9999,
    elevation: 24,
  },
  toast: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    borderLeftWidth: 4,
    ...clayShadow,
  },
  toastInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  texts: {
    flex: 1,
  },
  message: {
    ...typography.body,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  detail: {
    ...typography.small,
    color: Colors.textSecondary,
    marginTop: 2,
  },
})
