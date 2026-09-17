import React, { useState } from 'react'
import { useNavigation } from '@react-navigation/native'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import {
  AuthScreen,
  AuthField,
  AuthButton,
  AuthLink,
  FormMessage,
  MIN_PASSWORD,
} from './authUi'
import { isValidEmail, isValidPeruPhone } from '../../utils'
import { useAuthStore } from '../../store/authStore'
import type { AuthStackParamList } from '../../types/navigation'

function mapRegisterError(err: any): string {
  const status = err?.status
  const msg = err?.message || ''
  if (status === 409 || msg.includes('409') || msg.toLowerCase().includes('already registered')) {
    return 'Este email ya está registrado. Intenta con otro.'
  }
  if (status === 400 || msg.includes('400')) {
    return 'Datos inválidos. Verifica la información ingresada.'
  }
  if (status === 0 || msg.includes('Network error') || msg.includes('queued')) {
    return 'Sin conexión a internet. Verifica tu red e intenta de nuevo.'
  }
  if (msg.includes('timeout') || msg.includes('Timeout')) {
    return 'La conexión tardó demasiado. Intenta de nuevo.'
  }
  if (status === 500 || msg.includes('500')) {
    return 'Error del servidor. Intenta más tarde.'
  }
  return msg || 'Error al crear la cuenta. Intenta de nuevo.'
}

export const RegisterScreen = () => {
  const { navigate } = useNavigation<NativeStackNavigationProp<AuthStackParamList>>()
  const register = useAuthStore((s) => s.register)
  const completeRegistration = useAuthStore((s) => s.completeRegistration)

  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleRegister = async () => {
    setError('')
    setSuccess(false)
    if (!firstName.trim() || !lastName.trim()) {
      setError('Ingresa tus nombres y apellidos.')
      return
    }
    if (!isValidEmail(email.trim())) {
      setError('Ingresa un email válido.')
      return
    }
    if (!isValidPeruPhone(phone.trim())) {
      setError('Ingresa un teléfono peruano válido (9XXXXXXXX).')
      return
    }
    if (password.length < MIN_PASSWORD) {
      setError(`La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`)
      return
    }
    setIsSubmitting(true)
    try {
      const res = await register({
        email: email.trim(),
        password,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone.trim(),
        // El alta de repartidores se hace de forma interna: desde acá solo
        // se crean cuentas de cliente.
        role: 'CLIENT',
      })
      setSuccess(true)
      setTimeout(() => {
        completeRegistration(res.user, res.token, res.refreshToken)
      }, 1500)
    } catch (err: any) {
      setError(mapRegisterError(err))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <AuthScreen
      title="Crear cuenta"
      subtitle="Regístrate para empezar a pedir tus mandados"
      footer={<AuthLink back label="Volver al inicio de sesión" onPress={() => navigate('Login')} />}
    >
      <AuthField
        label="Nombres"
        value={firstName}
        onChangeText={setFirstName}
        placeholder="María"
        autoCapitalize="words"
        autoComplete="given-name"
      />
      <AuthField
        label="Apellidos"
        value={lastName}
        onChangeText={setLastName}
        placeholder="Rojas Díaz"
        autoCapitalize="words"
        autoComplete="family-name"
      />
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
        label="Teléfono"
        value={phone}
        onChangeText={setPhone}
        placeholder="987654321"
        hint="Nueve dígitos, empezando con 9."
        keyboardType="phone-pad"
        autoComplete="tel"
      />
      <AuthField
        label="Contraseña"
        value={password}
        onChangeText={setPassword}
        placeholder="Crea una contraseña"
        hint={`Mínimo ${MIN_PASSWORD} caracteres.`}
        secure
        autoComplete="new-password"
        textContentType="newPassword"
      />

      {error ? <FormMessage kind="error">{error}</FormMessage> : null}
      {success ? (
        <FormMessage kind="success">Cuenta creada. Entrando a tu cuenta…</FormMessage>
      ) : null}

      <AuthButton
        label="Crear cuenta"
        onPress={handleRegister}
        loading={isSubmitting}
        disabled={success}
      />
    </AuthScreen>
  )
}
