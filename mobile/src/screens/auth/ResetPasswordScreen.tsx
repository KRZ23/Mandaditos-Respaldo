import React, { useEffect, useState } from 'react'
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native'
import { Linking } from 'react-native'
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { clay, typography } from '../../theme/claymorphism'
import { authService } from '../../services'
import type { AuthStackParamList } from '../../types/navigation'

/**
 * Saca el token del enlace de recuperación (mandaditos://reset?token=…).
 *
 * La vía base es teclearlo a mano; el deep link solo evita el tecleo cuando el
 * correo se abre desde el teléfono que tiene la app instalada.
 */
function extractToken(url: string | null): string | undefined {
  if (!url) return undefined
  try {
    const { searchParams } = new URL(url)
    const token = searchParams.get('token')
    return token && token.length > 0 ? token : undefined
  } catch {
    return undefined
  }
}

export const ResetPasswordScreen = () => {
  const { navigate } = useNavigation<NativeStackNavigationProp<AuthStackParamList>>()
  const route = useRoute<RouteProp<AuthStackParamList, 'ResetPassword'>>()

  const [token, setToken] = useState(route.params?.token ?? '')
  const [newPassword, setNewPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    Linking.getInitialURL().then((url) => {
      const t = extractToken(url)
      if (t) setToken(t)
    })
    const sub = Linking.addEventListener('url', (e) => {
      const t = extractToken(e.url)
      if (t) setToken(t)
    })
    return () => sub.remove()
  }, [])

  const handleReset = async () => {
    setError('')
    if (!token.trim()) {
      setError('Ingresa el código que recibiste por correo')
      return
    }
    if (newPassword.length < 6) {
      setError('La contraseña debe tener al menos 6 caracteres')
      return
    }
    if (newPassword !== confirm) {
      setError('Las contraseñas no coinciden')
      return
    }
    setIsSubmitting(true)
    try {
      await authService.resetPassword(token.trim(), newPassword)
      setDone(true)
    } catch (err: any) {
      const status = err?.status
      if (status === 429) {
        setError(err?.message || 'Demasiados intentos. Espera unos minutos.')
      } else if (status === 400) {
        setError(err?.message || 'El enlace no es válido o ya expiró.')
      } else if (status === 0) {
        setError('Sin conexión a internet. Verifica tu red.')
      } else {
        setError('No pudimos restablecer la contraseña. Inténtalo de nuevo.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  if (done) {
    return (
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Text style={styles.title}>Contraseña actualizada</Text>
        <Text style={styles.description}>
          Ya puedes iniciar sesión con tu contraseña nueva.
        </Text>
        <TouchableOpacity style={styles.button} onPress={() => navigate('Login')}>
          <Text style={styles.buttonText}>Iniciar sesión</Text>
        </TouchableOpacity>
      </KeyboardAvoidingView>
    )
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Text style={styles.title}>Nueva contraseña</Text>
      <Text style={styles.description}>
        Ingresa el código del correo y tu contraseña nueva.
      </Text>

      <TextInput
        style={styles.input}
        placeholder="Código de recuperación"
        placeholderTextColor={Colors.textDisabled}
        value={token}
        onChangeText={setToken}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <TextInput
        style={styles.input}
        placeholder="Contraseña nueva (mín. 6 caracteres)"
        placeholderTextColor={Colors.textDisabled}
        value={newPassword}
        onChangeText={setNewPassword}
        secureTextEntry
      />
      <TextInput
        style={styles.input}
        placeholder="Repite la contraseña"
        placeholderTextColor={Colors.textDisabled}
        value={confirm}
        onChangeText={setConfirm}
        secureTextEntry
      />

      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      <TouchableOpacity
        style={[styles.button, isSubmitting && styles.buttonDisabled]}
        onPress={handleReset}
        disabled={isSubmitting}
      >
        {isSubmitting ? (
          <ActivityIndicator color="#FFF" />
        ) : (
          <Text style={styles.buttonText}>Restablecer contraseña</Text>
        )}
      </TouchableOpacity>

      <TouchableOpacity style={styles.linkButton} onPress={() => navigate('Login')}>
        <Text style={styles.linkText}>Volver al inicio de sesión</Text>
      </TouchableOpacity>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  title: {
    ...typography.headline,
    marginBottom: 8,
    textAlign: 'center',
  },
  description: {
    ...typography.caption,
    marginBottom: 24,
    textAlign: 'center',
    color: Colors.textSecondary,
  },
  input: {
    ...clay.input,
    width: '100%',
    marginBottom: 12,
  },
  button: {
    ...clay.buttonPrimary,
    width: '100%',
    marginTop: 8,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
  errorText: {
    fontSize: 14,
    color: Colors.error,
    marginBottom: 8,
    alignSelf: 'flex-start',
  },
  linkButton: {
    marginTop: 20,
    padding: 12,
  },
  linkText: {
    fontSize: 14,
    color: Colors.primary,
    fontWeight: '600',
  },
})
