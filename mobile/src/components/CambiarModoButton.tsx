import React, { useState } from 'react'
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useAuthStore } from '../store/authStore'
import { confirmar } from '../store/dialogoStore'
import { notify } from '../store/feedbackStore'
import { errorMessage, notifyError } from '../utils/errorMessage'
import { Colors } from '../theme/colors'
import { typography, radius, spacing, clayShadow } from '../theme/claymorphism'
import type { User } from '../types'

type Hacia = 'CLIENT' | 'DRIVER' | 'MERCHANT'

const TEXTO: Record<Hacia, {
  titulo: string
  detalle: string
  icono: keyof typeof Ionicons.glyphMap
  confirmar: { titulo: string; mensaje: string; aceptar: string }
}> = {
  CLIENT: {
    titulo: 'Pasar a modo cliente',
    detalle: 'Pide un mandado o comida con tu cuenta',
    icono: 'bag-handle-outline',
    confirmar: {
      titulo: '¿Pasar a modo cliente?',
      mensaje: 'Verás la app de cliente, para pedir un mandado o comida con tu cuenta. Puedes volver cuando quieras.',
      aceptar: 'Pasar a cliente',
    },
  },
  DRIVER: {
    titulo: 'Pasar a modo repartidor',
    detalle: 'Vuelve a recibir mandados',
    icono: 'bicycle-outline',
    confirmar: {
      titulo: '¿Pasar a modo repartidor?',
      mensaje: 'Verás la app de repartidor. Para recibir mandados tendrás que ponerte en línea.',
      aceptar: 'Pasar a repartidor',
    },
  },
  MERCHANT: {
    titulo: 'Pasar a modo comercio',
    detalle: 'Atiende los pedidos de tu local',
    icono: 'storefront-outline',
    confirmar: {
      titulo: '¿Pasar a modo comercio?',
      mensaje: 'Verás el tablero de tu local. El panel web sigue abierto, y puedes volver a modo cliente cuando quieras.',
      aceptar: 'Pasar a comercio',
    },
  },
}

/** Lo que el modo repartidor deja al salir: se avisa para que no sorprenda. */
const AL_DEJAR_REPARTIDOR = ' Te pondremos fuera de línea.'

/**
 * ¿Puede esta cuenta pasar a `hacia` desde su modo actual? Repartidor exige
 * `isDriver`; comercio, `isMerchant`; a cliente se vuelve desde cualquiera.
 */
export function puedePasarA(user: User | null, hacia: Hacia): boolean {
  if (!user || user.role === hacia || user.role === 'PLATFORM_ADMIN') return false
  if (hacia === 'DRIVER') return Boolean(user.isDriver)
  if (hacia === 'MERCHANT') return Boolean(user.isMerchant)
  return user.role === 'DRIVER' || user.role === 'MERCHANT'
}

/**
 * Confirmar y cambiar de modo. Sirve al botón del perfil y a la entrada del
 * menú del comercio. No navega: al cambiar `user.role`, el `RootNavigator` ya
 * muestra las pantallas del otro modo.
 */
export function useCambiarModo(hacia: Hacia) {
  const user = useAuthStore((s) => s.user)
  const switchRole = useAuthStore((s) => s.switchRole)
  const [cambiando, setCambiando] = useState(false)

  const cambiar = async () => {
    const { confirmar: texto } = TEXTO[hacia]
    const ok = await confirmar({
      ...texto,
      mensaje: user?.role === 'DRIVER' ? texto.mensaje + AL_DEJAR_REPARTIDOR : texto.mensaje,
    })
    if (!ok) return
    setCambiando(true)
    try {
      await switchRole(hacia)
    } catch (err) {
      // Lo que lo impide (una entrega, una oferta, un pedido abierto) es una
      // regla, no un fallo: va en ámbar y con lo que dice el servidor.
      if ((err as { status?: number } | null)?.status === 409) notify.warning(errorMessage(err))
      else notifyError(err, 'No se pudo cambiar de modo')
      setCambiando(false)
    }
    // Si salió bien, quien llamó se desmonta con la pantalla anterior.
  }

  return { cambiar, cambiando, texto: TEXTO[hacia] }
}

/**
 * Botón para cambiar de modo (ciclo 89; comercio desde 2026-11-01). No pinta
 * nada si la cuenta no puede pasar a `hacia`.
 */
export const CambiarModoButton = ({ hacia }: { hacia: Hacia }) => {
  const user = useAuthStore((s) => s.user)
  const { cambiar, cambiando, texto } = useCambiarModo(hacia)

  if (!puedePasarA(user, hacia)) return null

  return (
    <TouchableOpacity
      style={styles.boton}
      onPress={cambiar}
      disabled={cambiando}
      accessibilityRole="button"
      accessibilityLabel={texto.titulo}
      accessibilityState={{ busy: cambiando, disabled: cambiando }}
    >
      <View style={styles.icono}>
        {cambiando ? (
          <ActivityIndicator size="small" color={Colors.primary} />
        ) : (
          <Ionicons name={texto.icono} size={20} color={Colors.primary} />
        )}
      </View>
      <View style={styles.textos}>
        <Text style={styles.titulo}>{texto.titulo}</Text>
        <Text style={styles.detalle}>{texto.detalle}</Text>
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
