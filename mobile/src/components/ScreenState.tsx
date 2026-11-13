import React, { type ReactNode } from 'react'
import { View, Text, StyleSheet, ActivityIndicator, TouchableOpacity } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { EmptyState } from './EmptyState'
import { Colors } from '../theme/colors'
import { typography, clayPrimaryShadow, radius, spacing } from '../theme/claymorphism'

interface EmptyConfig {
  icon: keyof typeof Ionicons.glyphMap
  title: string
  subtitle?: string
  buttonLabel?: string
  onButtonPress?: () => void
}

interface ScreenStateProps {
  loading?: boolean
  /** Mensaje de error, o `null` si no hubo. */
  error?: string | null
  /** Si se pasa, el estado de error ofrece reintentar. */
  onRetry?: () => void
  /** El fetch terminó bien pero no hay nada que mostrar. */
  isEmpty?: boolean
  empty?: EmptyConfig
  /** `screen` ocupa el alto disponible; `inline` va dentro de un scroll. */
  variant?: 'screen' | 'inline'
  /**
   * La forma de lo que va a llegar (ver `components/skeleton`). Si se pasa,
   * reemplaza al spinner mientras carga.
   */
  skeleton?: ReactNode
  children?: ReactNode
}

/**
 * Carga, error y vacío con una sola forma en toda la app.
 *
 * Estaba repetido a mano en 21 pantallas el spinner, en 10 el estado vacío y
 * en 8 el botón de reintentar, cada uno con su copy, su tamaño y su color. El
 * usuario veía tres lenguajes distintos para la misma situación y un fallo de
 * red no siempre ofrecía salida.
 *
 * Orden de precedencia: carga, error, vacío, contenido. Un error nunca queda
 * tapado por un estado vacío.
 */
export const ScreenState = ({
  loading = false,
  error = null,
  onRetry,
  isEmpty = false,
  empty,
  variant = 'screen',
  skeleton,
  children,
}: ScreenStateProps) => {
  const box = variant === 'screen' ? styles.screenBox : styles.inlineBox

  if (loading && skeleton) {
    return <>{skeleton}</>
  }

  if (loading) {
    return (
      <View style={box}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    )
  }

  if (error) {
    return (
      <View style={box}>
        <Ionicons name="cloud-offline-outline" size={48} color={Colors.textDisabled} />
        <Text style={styles.errorText}>{error}</Text>
        {onRetry && (
          <TouchableOpacity
            style={styles.retryButton}
            onPress={onRetry}
            accessibilityRole="button"
            accessibilityLabel="Reintentar"
          >
            <Text style={styles.retryText}>Reintentar</Text>
          </TouchableOpacity>
        )}
      </View>
    )
  }

  if (isEmpty && empty) {
    return (
      <View style={box}>
        <EmptyState {...empty} />
      </View>
    )
  }

  return <>{children}</>
}

const styles = StyleSheet.create({
  screenBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.sm,
  },
  inlineBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xl,
    gap: spacing.sm,
  },
  errorText: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.sm,
  },
  retryButton: {
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm + 4,
    marginTop: spacing.md,
    ...clayPrimaryShadow,
  },
  retryText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
})
