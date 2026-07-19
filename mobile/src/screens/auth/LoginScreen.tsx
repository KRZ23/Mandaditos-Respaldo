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
import { clay, typography, clayShadow } from '../../theme/claymorphism'
import { useAuthStore } from '../../store/authStore'
import type { AuthStackParamList } from '../../types/navigation'

export const LoginScreen = () => {
  const { navigate } = useNavigation<NativeStackNavigationProp<AuthStackParamList>>()
  const login = useAuthStore((s) => s.login)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleLogin = async () => {
    setError('')
    if (!email.trim() || !password.trim()) {
      setError('Por favor completa todos los campos')
      return
    }
    setIsSubmitting(true)
    try {
      await login(email, password)
    } catch {
      setError('Credenciales inválidas. Intenta de nuevo.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.logoPlaceholder}>
        <Text style={styles.logoText}>🏃</Text>
      </View>

      <Text style={styles.title}>Mandaditos</Text>
      <Text style={styles.subtitle}>Tu mandado, en minutos</Text>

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

      <TextInput
        style={styles.input}
        placeholder="Contraseña"
        placeholderTextColor={Colors.textDisabled}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
      />

      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      <TouchableOpacity
        style={[styles.button, isSubmitting && styles.buttonDisabled]}
        onPress={handleLogin}
        disabled={isSubmitting}
      >
        {isSubmitting ? (
          <ActivityIndicator color="#FFF" />
        ) : (
          <Text style={styles.buttonText}>Iniciar Sesión</Text>
        )}
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.linkButton}
        onPress={() => navigate('Register')}
      >
        <Text style={styles.linkText}>¿No tienes cuenta? Regístrate</Text>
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
    padding: 20,
  },
  logoPlaceholder: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
    ...clayShadow,
  },
  logoText: {
    fontSize: 50,
  },
  title: {
    ...typography.display,
    marginBottom: 8,
  },
  subtitle: {
    ...typography.caption,
    marginBottom: 40,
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
    marginTop: 24,
    padding: 12,
  },
  linkText: {
    fontSize: 14,
    color: Colors.primary,
    fontWeight: '600',
  },
})
