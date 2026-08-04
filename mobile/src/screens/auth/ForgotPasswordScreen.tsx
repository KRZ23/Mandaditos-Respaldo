import React, { useState } from 'react'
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
import { useNavigation } from '@react-navigation/native'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { clay, typography } from '../../theme/claymorphism'
import { authService } from '../../services'
import { isValidEmail } from '../../utils'
import type { AuthStackParamList } from '../../types/navigation'

export const ForgotPasswordScreen = () => {
  const { navigate } = useNavigation<NativeStackNavigationProp<AuthStackParamList>>()

  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSend = async () => {
    setError('')
    if (!isValidEmail(email.trim())) {
      setError('Ingresa un email válido')
      return
    }
    setIsSubmitting(true)
    try {
      await authService.forgotPassword(email.trim())
      // El servidor responde lo mismo exista o no el correo: la pantalla no
      // tiene cómo (ni debe) distinguirlo.
      setSent(true)
    } catch (err: any) {
      const status = err?.status
      if (status === 429) {
        setError(err?.message || 'Demasiadas solicitudes. Espera unos minutos.')
      } else if (status === 0) {
        setError('Sin conexión a internet. Verifica tu red.')
      } else {
        setError('No pudimos procesar la solicitud. Inténtalo de nuevo.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  if (sent) {
    return (
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Text style={styles.title}>Revisa tu correo</Text>
        <Text style={styles.description}>
          Si existe una cuenta con {email.trim()}, te enviamos un enlace para
          recuperar tu contraseña. Vence en 30 minutos.
        </Text>
        <TouchableOpacity
          style={styles.button}
          onPress={() => navigate('ResetPassword')}
        >
          <Text style={styles.buttonText}>Ya tengo el código</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.linkButton}
          onPress={() => navigate('Login')}
        >
          <Text style={styles.linkText}>Volver al inicio de sesión</Text>
        </TouchableOpacity>
      </KeyboardAvoidingView>
    )
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Text style={styles.title}>Recuperar contraseña</Text>
      <Text style={styles.description}>
        Ingresa el correo de tu cuenta y te enviaremos un enlace para
        restablecerla.
      </Text>

      <TextInput
        style={styles.input}
        placeholder="Email"
        placeholderTextColor={Colors.textDisabled}
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
      />

      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      <TouchableOpacity
        style={[styles.button, isSubmitting && styles.buttonDisabled]}
        onPress={handleSend}
        disabled={isSubmitting}
      >
        {isSubmitting ? (
          <ActivityIndicator color="#FFF" />
        ) : (
          <Text style={styles.buttonText}>Enviar enlace</Text>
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
