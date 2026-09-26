import React, { useState } from 'react'
import { useNavigation } from '@react-navigation/native'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { AuthScreen, AuthField, AuthButton, AuthLink, FormMessage } from './authUi'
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
      setError('Ingresa un email válido.')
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
      <AuthScreen
        showLogo={false}
        title="Revisa tu correo"
        subtitle={`Si existe una cuenta con ${email.trim()}, te enviamos un enlace para recuperar tu contraseña. Vence en 30 minutos.`}
        footer={<AuthLink back label="Volver al inicio de sesión" onPress={() => navigate('Login')} />}
      >
        <AuthButton label="Ya tengo el código" onPress={() => navigate('ResetPassword')} />
      </AuthScreen>
    )
  }

  return (
    <AuthScreen
      title="Recuperar contraseña"
      subtitle="Ingresa el correo de tu cuenta y te enviaremos un enlace para restablecerla."
      footer={<AuthLink back label="Volver al inicio de sesión" onPress={() => navigate('Login')} />}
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

      {error ? <FormMessage kind="error">{error}</FormMessage> : null}

      <AuthButton label="Enviar enlace" onPress={handleSend} loading={isSubmitting} />
    </AuthScreen>
  )
}
