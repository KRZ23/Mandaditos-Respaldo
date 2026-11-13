import React, { useRef, useState } from 'react'
import { AccessibilityInfo, StyleSheet, Text, View, type TextInput } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import Svg, { Path, Rect } from 'react-native-svg'
import { authService } from '../../services'
import { isValidEmail } from '../../utils'
import type { AuthStackParamList } from '../../types/navigation'
import { LoginAlert, LoginButton, LoginField, MailIcon, MAX_SCALE } from './login/LoginForm'
import { AuthFooterLink, AuthSheetLayout } from './login/AuthSheetLayout'
import { LOGIN_COLORS as C, LOGIN_FONTS as F } from './login/loginTheme'

// Recuperar contraseña (2026-11-09: diseño del login, misma lógica).
// El servidor responde lo mismo exista o no el correo, así que la pantalla no
// tiene cómo (ni debe) distinguirlo: siempre dice "si existe una cuenta…".

/** Sobre grande del estado "revisa tu correo". */
const SobreEnviado = () => (
  <View style={styles.badge} accessible={false}>
    <Svg width={34} height={34} viewBox="0 0 24 24" fill="none" stroke={C.orange} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Rect x={3} y={5} width={18} height={14} rx={3.5} />
      <Path d="m4.5 8 7.5 5.5L19.5 8" />
    </Svg>
  </View>
)

export const ForgotPasswordScreen = () => {
  const { navigate } = useNavigation<NativeStackNavigationProp<AuthStackParamList>>()

  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [campoError, setCampoError] = useState(false)
  const [sent, setSent] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const emailRef = useRef<TextInput>(null)

  const avisar = (mensaje: string, enCampo = false) => {
    setError(mensaje)
    setCampoError(enCampo)
    AccessibilityInfo.announceForAccessibility(mensaje)
    if (enCampo) emailRef.current?.focus()
  }

  const handleSend = async () => {
    if (isSubmitting) return
    setError('')
    setCampoError(false)
    if (!isValidEmail(email.trim())) return avisar('Ingresa un email válido.', true)
    setIsSubmitting(true)
    try {
      await authService.forgotPassword(email.trim())
      setSent(true)
    } catch (err: any) {
      const status = err?.status
      if (status === 429) {
        avisar(err?.message || 'Demasiadas solicitudes. Espera unos minutos.')
      } else if (status === 0) {
        avisar('Sin conexión a internet. Verifica tu red.')
      } else {
        avisar('No pudimos procesar la solicitud. Inténtalo de nuevo.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  if (sent) {
    return (
      <AuthSheetLayout
        title="Revisa tu correo"
        subtitle={`Si existe una cuenta con ${email.trim()}, te enviamos un enlace para crear una contraseña nueva. Vence en 30 minutos.`}
        onBack={() => navigate('Login')}
        backLabel="Volver al inicio de sesión"
      >
        <SobreEnviado />
        <Text style={styles.nota} maxFontSizeMultiplier={MAX_SCALE}>
          Abre el enlace desde este teléfono y la app se abre sola. Si lo abriste en otro lado, copia el código del
          correo y pégalo en el paso siguiente.
        </Text>
        {error ? <LoginAlert message={error} /> : null}
        <LoginButton loading={false} onPress={() => navigate('ResetPassword')} size="phone" label="Ya tengo el código" />
        <AuthFooterLink
          text="¿No te llegó? Revisa en spam o"
          link={isSubmitting ? 'Enviando…' : 'envíalo de nuevo'}
          onPress={handleSend}
        />
      </AuthSheetLayout>
    )
  }

  return (
    <AuthSheetLayout
      title="Recupera tu contraseña"
      subtitle="Escribe el correo de tu cuenta y te enviamos un enlace para crear una nueva."
      onBack={() => navigate('Login')}
      backLabel="Volver al inicio de sesión"
    >
      <LoginField
        ref={emailRef}
        size="phone"
        label="Email"
        icon={(c) => <MailIcon color={c} />}
        value={email}
        onChangeText={(v) => {
          setEmail(v)
          if (error) setError('')
          if (campoError) setCampoError(false)
        }}
        placeholder="tucorreo@gmail.com"
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="send"
        onSubmitEditing={handleSend}
        error={campoError}
        disabled={isSubmitting}
      />

      {error ? <LoginAlert message={error} /> : null}

      <LoginButton loading={isSubmitting} onPress={handleSend} size="phone" label="Enviar enlace" loadingLabel="Enviando…" />

      <AuthFooterLink text="¿Te acordaste?" link="Inicia sesión" onPress={() => navigate('Login')} />
    </AuthSheetLayout>
  )
}

const styles = StyleSheet.create({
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
  nota: { fontFamily: F.semibold, fontSize: 14, lineHeight: 20, color: C.muted, textAlign: 'center' },
})
