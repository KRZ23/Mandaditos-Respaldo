import React, { useState } from 'react'
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useAuthStore } from '../store/authStore'
import { confirmar } from '../store/dialogoStore'
import { notify } from '../store/feedbackStore'
import { errorMessage, notifyError } from '../utils/errorMessage'
import { Colors } from '../theme/colors'
import { typography, radius, spacing, clayShadow } from '../theme/claymorphism'

/**
 * Pasar de modo repartidor a modo cliente, o al revés (ciclo 89).
 *
 * Solo lo ve quien el admin habilitó como repartidor (`user.isDriver`). No
 * navega: al cambiar `user.role`, el `RootNavigator` ya muestra las pantallas
 * del otro modo.
 */
export const CambiarModoButton = () => {
  const user = useAuthStore((s) => s.user)
  const switchRole = useAuthStore((s) => s.switchRole)
  const [cambiando, setCambiando] = useState(false)

  if (!user?.isDriver || (user.role !== 'DRIVER' && user.role !== 'CLIENT')) return null
  const aCliente = user.role === 'DRIVER'

  const cambiar = async () => {
    const ok = await confirmar(
      aCliente
        ? {
            titulo: '¿Pasar a modo cliente?',
            mensaje:
              'Te pondremos fuera de línea y verás la app de cliente, para pedir un mandado o comida con tu cuenta. Puedes volver a repartir cuando quieras.',
            aceptar: 'Pasar a cliente',
          }
        : {
            titulo: '¿Pasar a modo repartidor?',
            mensaje: 'Verás la app de repartidor. Para recibir mandados tendrás que ponerte en línea.',
            aceptar: 'Pasar a repartidor',
          },
    )
    if (!ok) return
    setCambiando(true)
    try {
      await switchRole()
    } catch (err) {
      // Lo que lo impide (una entrega, una oferta, un pedido abierto) es una
      // regla, no un fallo: va en ámbar y con lo que dice el servidor.
      if ((err as { status?: number } | null)?.status === 409) notify.warning(errorMessage(err))
      else notifyError(err, 'No se pudo cambiar de modo')
      setCambiando(false)
    }
    // Si salió bien, este componente se desmonta con la pantalla anterior.
  }

  return (
    <TouchableOpacity
      style={styles.boton}
      onPress={cambiar}
      disabled={cambiando}
      accessibilityRole="button"
      accessibilityLabel={aCliente ? 'Pasar a modo cliente' : 'Pasar a modo repartidor'}
      accessibilityState={{ busy: cambiando, disabled: cambiando }}
    >
      <View style={styles.icono}>
        {cambiando ? (
          <ActivityIndicator size="small" color={Colors.primary} />
        ) : (
          <Ionicons name={aCliente ? 'bag-handle-outline' : 'bicycle-outline'} size={20} color={Colors.primary} />
        )}
      </View>
      <View style={styles.textos}>
        <Text style={styles.titulo}>{aCliente ? 'Pasar a modo cliente' : 'Pasar a modo repartidor'}</Text>
        <Text style={styles.detalle}>
          {aCliente ? 'Pide un mandado o comida con tu cuenta' : 'Vuelve a recibir mandados'}
        </Text>
      </View>
      <Ionicons name="swap-horizontal" size={20} color={Colors.textSecondary} />
    </TouchableOpacity>
  )
}

const styles = StyleSheet.create({
  boton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 4,
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    paddingVertical: 14,
    paddingHorizontal: spacing.md,
    ...clayShadow,
  },
  icono: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textos: {
    flex: 1,
  },
  titulo: {
    ...typography.bodyBold,
  },
  detalle: {
    ...typography.small,
    color: Colors.textSecondary,
  },
})
