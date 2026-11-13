import React, { useEffect, useRef } from 'react'
import { Animated, StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { radius, spacing, typography } from '../theme/claymorphism'

interface OfflineBannerProps {
  isConnected: boolean
  pendingCount?: number
}

/**
 * Aviso de conexión del repartidor (Inicio y Entrega).
 *
 * 2026-11-09: tarjeta con su propio margen; antes era una franja pegada a lo de
 * arriba y a los bordes. Sin señal va en rojo (pedido del dueño: que se note);
 * enviando lo pendiente, ya con señal, en ámbar. Entra con un fundido corto
 * para no saltar encima del contenido.
 */
export const OfflineBanner = ({ isConnected, pendingCount = 0 }: OfflineBannerProps) => {
  const visible = !isConnected || pendingCount > 0
  const opacidad = useRef(new Animated.Value(0)).current

  useEffect(() => {
    if (!visible) return
    opacidad.setValue(0)
    Animated.timing(opacidad, { toValue: 1, duration: 220, useNativeDriver: true }).start()
  }, [visible, opacidad])

  if (!visible) return null

  const sincronizando = isConnected
  return (
    <Animated.View
      style={[styles.tarjeta, sincronizando ? styles.tarjetaAmbar : styles.tarjetaRoja, { opacity: opacidad }]}
      accessible
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
    >
      <View style={[styles.icono, sincronizando ? styles.iconoAmbar : styles.iconoRojo]}>
        <Ionicons
          name={sincronizando ? 'sync-outline' : 'cloud-offline-outline'}
          size={18}
          color={sincronizando ? Colors.warningText : Colors.errorText}
        />
      </View>
      <View style={styles.texto}>
        <Text style={[styles.titulo, !sincronizando && styles.tituloRojo]}>
          {sincronizando
            ? `Enviando ${pendingCount} ${pendingCount === 1 ? 'cambio' : 'cambios'}…`
            : 'Sin conexión'}
        </Text>
        <Text style={styles.detalle}>
          {sincronizando
            ? 'Ya volvió la señal. Termina en unos segundos.'
            : 'Seguimos intentando. Lo que hagas se envía solo al volver la señal.'}
        </Text>
      </View>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  tarjeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  tarjetaRoja: {
    backgroundColor: Colors.errorSurface,
    borderColor: Colors.errorBorder,
  },
  tarjetaAmbar: {
    backgroundColor: Colors.surface,
    borderColor: Colors.warningBorder,
  },
  icono: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconoRojo: { backgroundColor: Colors.surface },
  iconoAmbar: { backgroundColor: Colors.warningBg },
  texto: { flex: 1, gap: 1 },
  titulo: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    fontSize: 14,
    color: Colors.textPrimary,
  },
  tituloRojo: { color: Colors.errorText },
  detalle: {
    ...typography.small,
    color: Colors.textSecondary,
  },
})
