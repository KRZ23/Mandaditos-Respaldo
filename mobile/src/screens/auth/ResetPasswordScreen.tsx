import React, { useRef, useState } from 'react'
import { AccessibilityInfo, StyleSheet, View, type TextInput } from 'react-native'
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import Svg, { Circle, Path } from 'react-native-svg'
import { authService } from '../../services'
import { MIN_PASSWORD } from './authUi'
import type { AuthStackParamList } from '../../types/navigation'
import { LockIcon, LoginAlert, LoginButton, LoginField } from './login/LoginForm'
import { AuthFooterLink, AuthSheetLayout } from './login/AuthSheetLayout'
import { LOGIN_COLORS as C } from './login/loginTheme'

// Contraseña nueva (2026-11-09: diseño del login, misma lógica).
//
// El token llega por `route.params`: el AuthStack navega acá con el código
// puesto cuando la app se abrió con el enlace del correo. Quien no tiene el
// enlace a mano —o abre el correo en la web— lo pega en el campo.
// Ciclo 85: un repartidor que llega desde su invitación no está "recuperando"
// nada: está creando su primera contraseña. Mismo token, otras palabras.

type Campo = 'token' | 'password' | 'confirm'

const KeyIcon = ({ color }: { color: string }) => (
  <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <Circle cx={8} cy={15} r={4} />
    <Path d="M11 12l8-8M16 7l2.5 2.5M14 9l2 2" />
  </Svg>
)

const Listo = () => (
  <View style={styles.badge} accessible={false}>
    <Svg width={34} height={34} viewBox="0 0 24 24" fill="none" stroke={C.orange} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M5 12.5l4.5 4.5L19 7.5" />
    </Svg>
  </View>
)

export const ResetPasswordScreen = () => {
  const { navigate } = useNavigation<NativeStackNavigationProp<AuthStackParamList>>()
  const route = useRoute<RouteProp<AuthStackParamList, 'ResetPassword'>>()

  const [token, setToken] = useState(route.params?.token ?? '')
  const bienvenida = route.params?.bienvenida === true
  // Con el token puesto por el enlace, el campo del código solo estorba.
  const tokenDelEnlace = Boolean(route.params?.token)
  const [newPassword, setNewPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [campoError, setCampoError] = useState<Campo | null>(null)
  const [done, setDone] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const refs = {
    token: useRef<TextInput>(null),
    password: useRef<TextInput>(null),
    confirm: useRef<TextInput>(null),
  }

  const confirmEstado: 'vacio' | 'escribiendo' | 'coincide' | 'distinta' = !confirm
    ? 'vacio'
    : confirm === newPassword
      ? 'coincide'
      : confirm.length < newPassword.length && newPassword.startsWith(confirm)
        ? 'escribiendo'
        : 'distinta'

  const marcar = (mensaje: string, campo?: Campo) => {
    setError(mensaje)
    setCampoError(campo ?? null)
    AccessibilityInfo.announceForAccessibility(mensaje)
    if (campo) refs[campo].current?.focus()
  }

  const editar = (set: (v: string) => void) => (v: string) => {
    set(v)
    if (error) setError('')
    if (campoError) setCampoError(null)
  }

  const handleReset = async () => {
    if (isSubmitting) return
    setError('')
    setCampoError(null)
    if (!token.trim()) return marcar('Pega el código que recibiste por correo.', 'token')
    // El servidor exige `MIN_PASSWORD`. Con menos, la validación local pasaba,
    // el servidor devolvía 400 y la pantalla lo traducía a "el enlace no es
    // válido o ya expiró" —un diagnóstico falso.
    if (newPassword.length < MIN_PASSWORD) {
      return marcar(`La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`, 'password')
    }
    if (newPassword !== confirm) return marcar('Las contraseñas no coinciden. Vuelve a escribirla.', 'confirm')
    setIsSubmitting(true)
    try {
      await authService.resetPassword(token.trim(), newPassword)
      setDone(true)
    } catch (err: any) {
      const status = err?.status
      if (status === 429) {
        marcar(err?.message || 'Demasiados intentos. Espera unos minutos.')
      } else if (status === 400) {
        const msg: string = err?.message || 'El enlace no es válido o ya expiró.'
        // Una contraseña demasiado fácil también es 400: ahí el problema es la
        // contraseña, no el enlace.
        marcar(msg, msg.toLowerCase().includes('contraseña') ? 'password' : tokenDelEnlace ? undefined : 'token')
      } else if (status === 0) {
        marcar('Sin conexión a internet. Verifica tu red.')
      } else {
        marcar('No pudimos cambiar la contraseña. Inténtalo de nuevo.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  if (done) {
    return (
      <AuthSheetLayout
        title={bienvenida ? 'Cuenta confirmada' : 'Contraseña actualizada'}
        subtitle={
          bienvenida
            ? 'Inicia sesión con tu correo y la contraseña que acabas de crear.'
            : 'Ya puedes iniciar sesión con tu contraseña nueva.'
        }
      >
        <Listo />
        <LoginButton loading={false} onPress={() => navigate('Login')} size="phone" label="Iniciar sesión" />
      </AuthSheetLayout>
    )
  }

  const off = isSubmitting
  const confirmHint =
    confirmEstado === 'distinta'
      ? 'No coincide con la contraseña.'
      : confirmEstado === 'coincide' && newPassword.length >= MIN_PASSWORD
        ? 'Las contraseñas coinciden.'
        : 'Escríbela otra vez, para evitar errores.'

  return (
    <AuthSheetLayout
      title={bienvenida ? 'Confirma tu cuenta' : 'Crea tu contraseña nueva'}
      subtitle={
        bienvenida
          ? 'Crea la contraseña con la que vas a entrar a Mandaditos.'
          : tokenDelEnlace
            ? 'Elige una contraseña que no hayas usado antes.'
            : 'Pega el código del correo y elige tu contraseña nueva.'
      }
      onBack={() => navigate('Login')}
      backLabel="Volver al inicio de sesión"
    >
      <View style={styles.fields}>
        {tokenDelEnlace ? null : (
          <LoginField
            ref={refs.token}
            size="phone"
            label="Código del correo"
            icon={(c) => <KeyIcon color={c} />}
            value={token}
            onChangeText={editar(setToken)}
            placeholder="Pégalo desde el correo"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => refs.password.current?.focus()}
            error={campoError === 'token'}
            disabled={off}
          />
        )}
        <LoginField
          ref={refs.password}
          size="phone"
          label="Contraseña nueva"
          icon={(c) => <LockIcon color={c} />}
          value={newPassword}
          onChangeText={editar(setNewPassword)}
          placeholder="Crea una contraseña"
          secure
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => refs.confirm.current?.focus()}
          hint={`Mínimo ${MIN_PASSWORD} caracteres.`}
          error={campoError === 'password'}
          disabled={off}
        />
        <LoginField
          ref={refs.confirm}
          size="phone"
          label="Repite la contraseña"
          icon={(c) => <LockIcon color={c} />}
          value={confirm}
          onChangeText={editar(setConfirm)}
          placeholder="Vuelve a escribirla"
          secure
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="done"
          onSubmitEditing={handleReset}
          hint={confirmHint}
          error={campoError === 'confirm' || confirmEstado === 'distinta'}
          disabled={off}
        />
      </View>

      {error ? <LoginAlert message={error} /> : null}

      <LoginButton
        loading={isSubmitting}
        onPress={handleReset}
        size="phone"
        label={bienvenida ? 'Confirmar mi cuenta' : 'Guardar contraseña'}
        loadingLabel="Guardando…"
      />

      {bienvenida ? null : (
        <AuthFooterLink text="¿El código venció?" link="Pide uno nuevo" onPress={() => navigate('ForgotPassword')} />
      )}
    </AuthSheetLayout>
  )
}

const styles = StyleSheet.create({
  fields: { gap: 14 },
  badge: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: C.cream,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginVertical: 4,
  },
})
