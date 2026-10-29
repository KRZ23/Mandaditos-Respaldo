import React, { useState } from 'react'
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import {
  AuthScreen,
  AuthField,
  AuthButton,
  AuthLink,
  FormMessage,
  MIN_PASSWORD,
} from './authUi'
import { authService } from '../../services'
import type { AuthStackParamList } from '../../types/navigation'

/**
 * El token llega por `route.params`: el AuthStack navega acá con el código
 * puesto cuando la app se abrió con el enlace del correo. Quien no tiene el
 * enlace a mano —o abre el correo en la web— lo teclea en el campo.
 */
export const ResetPasswordScreen = () => {
  const { navigate } = useNavigation<NativeStackNavigationProp<AuthStackParamList>>()
  const route = useRoute<RouteProp<AuthStackParamList, 'ResetPassword'>>()

  const [token, setToken] = useState(route.params?.token ?? '')
  // Ciclo 85: un repartidor que llega desde su invitación no está "recuperando"
  // nada: está creando su primera contraseña. Mismo token, otras palabras.
  const bienvenida = route.params?.bienvenida === true
  // Con el token puesto por el enlace, el campo del código solo estorba.
  const tokenDelEnlace = Boolean(route.params?.token)
  const [newPassword, setNewPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleReset = async () => {
    setError('')
    if (!token.trim()) {
      setError('Ingresa el código que recibiste por correo.')
      return
    }
    // El servidor exige `MIN_PASSWORD`. Acá se pedían 6: con 6 o 7 la
    // validación local pasaba, el servidor devolvía 400 y la pantalla lo
    // traducía a "el enlace no es válido o ya expiró" —un diagnóstico falso
    // que mandaba a pedir otro enlace que tampoco iba a funcionar.
    if (newPassword.length < MIN_PASSWORD) {
      setError(`La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`)
      return
    }
    if (newPassword !== confirm) {
      setError('Las contraseñas no coinciden.')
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
      <AuthScreen
        showLogo={false}
        title={bienvenida ? 'Cuenta confirmada' : 'Contraseña actualizada'}
        subtitle={
          bienvenida
            ? 'Inicia sesión con tu correo y la contraseña que acabas de crear.'
            : 'Ya puedes iniciar sesión con tu contraseña nueva.'
        }
      >
        <AuthButton label="Iniciar sesión" onPress={() => navigate('Login')} />
      </AuthScreen>
    )
  }

  return (
    <AuthScreen
      title={bienvenida ? 'Confirma tu cuenta' : 'Nueva contraseña'}
      subtitle={
        bienvenida
          ? 'Crea la contraseña con la que vas a entrar a Mandaditos.'
          : tokenDelEnlace
            ? 'Elige tu contraseña nueva.'
            : 'Ingresa el código del correo y tu contraseña nueva.'
      }
      footer={<AuthLink back label="Volver al inicio de sesión" onPress={() => navigate('Login')} />}
    >
      {tokenDelEnlace ? null : (
        <AuthField
          label="Código de recuperación"
          value={token}
          onChangeText={setToken}
          placeholder="Pégalo desde el correo"
        />
      )}
      <AuthField
        label="Contraseña nueva"
        value={newPassword}
        onChangeText={setNewPassword}
        placeholder="Crea una contraseña"
        hint={`Mínimo ${MIN_PASSWORD} caracteres.`}
        secure
        autoComplete="new-password"
        textContentType="newPassword"
      />
      <AuthField
        label="Repite la contraseña"
        value={confirm}
        onChangeText={setConfirm}
        placeholder="Vuelve a escribirla"
        secure
        autoComplete="new-password"
      />

      {error ? <FormMessage kind="error">{error}</FormMessage> : null}

      <AuthButton
        label={bienvenida ? 'Confirmar mi cuenta' : 'Restablecer contraseña'}
        onPress={handleReset}
        loading={isSubmitting}
      />
    </AuthScreen>
  )
}
