import React, { Component, ReactNode } from 'react'
import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { radius, clayPrimaryShadow, clayShadow, typography } from '../theme/claymorphism'

interface Props {
  children: ReactNode
}

interface State {
  hasError: boolean
  error: Error | null
  /** Cambia en cada reintento para remontar el árbol de abajo. */
  resetKey: number
  intentos: number
}

/**
 * La red de seguridad de último recurso.
 *
 * Solo ve los errores que ocurren **durante el render de React**. Todo lo demás
 * —una petición fallida, un callback de socket, una promesa suelta— lo recogen
 * `notifyError` y el handler global; esto es para cuando la interfaz ya no se
 * puede pintar.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null, resetKey: 0, intentos: 0 }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('[ErrorBoundary]', error, errorInfo.componentStack)
  }

  /**
   * Reintentar de verdad.
   *
   * Antes solo hacía `setState({ hasError: false })`: se volvía a montar el
   * MISMO árbol con el mismo estado, así que un error determinista reventaba
   * otra vez al instante y el botón parecía no hacer nada. Cambiar la `key`
   * fuerza a React a tirar el subárbol entero y construirlo de cero.
   */
  private handleRetry = () => {
    this.setState((prev) => ({
      hasError: false,
      error: null,
      resetKey: prev.resetKey + 1,
      intentos: prev.intentos + 1,
    }))
  }

  render() {
    if (this.state.hasError) {
      // A partir del segundo intento fallido, insistir con el mismo botón es
      // hacerle perder el tiempo: lo que toca es reiniciar la app.
      const insistiendo = this.state.intentos >= 2

      return (
        <View style={styles.container}>
          <Ionicons name="alert-circle-outline" size={64} color={Colors.error} />
          <Text style={styles.title}>La app se quedó a medias</Text>
          <Text style={styles.message}>
            {insistiendo
              ? 'Sigue fallando. Cierra la aplicación por completo y vuelve a abrirla.'
              : 'Algo se rompió al dibujar esta pantalla. Puedes intentar volver.'}
          </Text>

          {/* El mensaje técnico va aparte y en pequeño: sirve para reportar el
              fallo, no para que el usuario lo entienda. */}
          {this.state.error?.message ? (
            <ScrollView style={styles.detailBox} contentContainerStyle={styles.detailContent}>
              <Text style={styles.detailText}>{this.state.error.message}</Text>
            </ScrollView>
          ) : null}

          {!insistiendo && (
            <TouchableOpacity accessibilityRole="button" style={styles.button} onPress={this.handleRetry}>
              <Ionicons name="refresh" size={18} color={Colors.white} />
              <Text style={styles.buttonText}>Volver a intentar</Text>
            </TouchableOpacity>
          )}
        </View>
      )
    }

    return <React.Fragment key={this.state.resetKey}>{this.props.children}</React.Fragment>
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  title: {
    ...typography.headline,
    marginTop: 16,
    marginBottom: 8,
    textAlign: 'center',
  },
  message: {
    ...typography.caption,
    textAlign: 'center',
    marginBottom: 20,
  },
  detailBox: {
    maxHeight: 120,
    alignSelf: 'stretch',
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    marginBottom: 24,
    ...clayShadow,
  },
  detailContent: {
    padding: 12,
  },
  detailText: {
    ...typography.small,
    color: Colors.textDisabled,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.primary,
    paddingHorizontal: 32,
    paddingVertical: 12,
    borderRadius: radius.md,
    ...clayPrimaryShadow,
  },
  buttonText: {
    color: Colors.white,
    fontSize: 16,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
  },
})
