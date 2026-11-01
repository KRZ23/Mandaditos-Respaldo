import React, { useState } from 'react'
import { useNavigation } from '@react-navigation/native'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { AuthScreen, AuthField, AuthButton, AuthLink, FormMessage } from './authUi'
import { ContinuarConGoogle } from './ContinuarConGoogle'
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
      setError('Completa tu email y tu contraseña.')
      return
    }
    setIsSubmitting(true)
    try {
      await login(email, password)
    } catch (err: any) {
      const status = err?.status
      const msg = err?.message || ''
      if (status === 403 && err?.code === 'email_not_verified') {
        // Ciclo 76: contraseña correcta pero el correo sin confirmar. El
        // servidor ya mandó un código (si el reenvío lo permitía).
        navigate('VerifyEmail', { email: email.trim().toLowerCase(), retryAfter: err?.retryAfter ?? 120 })
      } else if (msg.includes('Network error') || msg.includes('queued') || status === 0) {
        setError('Sin conexión a internet. Verifica tu red.')
      } else if (status === 429) {
        // El servidor explica cuánto esperar; repetirle "credenciales
        // inválidas" lo empuja a reintentar y a alargar su propio bloqueo.
        setError(msg || 'Demasiados intentos. Espera unos minutos.')
      } else if (status === 401) {
        setError('Credenciales inválidas. Verifica tu email y contraseña.')
      } else {
        setError('No pudimos iniciar sesión. Inténtalo de nuevo en un momento.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <AuthScreen
      title="Mandaditos"
      subtitle="Tu mandado, en minutos"
      footer={
        <>
          <AuthLink label="¿Olvidaste tu contraseña?" onPress={() => navigate('ForgotPassword')} />
          <AuthLink label="¿No tienes cuenta? Regístrate" onPress={() => navigate('Register')} />
        </>
      }
    >
      <AuthField
        label="Email"
        value={email}
        onChangeText={setEmail}
        placeholder="tucorreo@ejemplo.com"
        keyboardType="email-address"
        autoComplete="email"
        textContentType="emailAddress"
      />
      <AuthField
        label="Contraseña"
        value={password}
        onChangeText={setPassword}
        placeholder="Tu contraseña"
        secure
        autoComplete="current-password"
        textContentType="password"
      />

      {error ? <FormMessage kind="error">{error}</FormMessage> : null}

      <AuthButton label="Iniciar sesión" onPress={handleLogin} loading={isSubmitting} />

      {/* Plan 90. Sin términos: si la cuenta es nueva, la compuerta los pide al entrar. */}
      <ContinuarConGoogle onOlvide={() => navigate('ForgotPassword')} />
    </AuthScreen>
  )
}
