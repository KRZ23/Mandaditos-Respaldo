import React, { useEffect, useRef, useState } from 'react'
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { AuthScreen, AuthField, AuthButton, AuthLink, FormMessage } from './authUi'
import { useAuthStore } from '../../store/authStore'
import type { AuthStackParamList } from '../../types/navigation'

/**
 * El código de 6 dígitos que llegó al correo (ciclo 76).
 *
 * Se llega desde el registro y desde un login con la cuenta sin verificar. Al
 * completar el sexto dígito se envía solo: nadie quiere buscar un botón
 * después de tipear un código. El código correcto abre la sesión igual que el
 * login, así que no hay un paso más.
 */

/** Mensaje genérico a propósito (plan 76 §B5): no dice por qué falló. */
const CODIGO_INVALIDO = 'Código incorrecto o vencido. Si fallaste varias veces, pide uno nuevo.'

export const VerifyEmailScreen = () => {
  const navigation = useNavigation<NativeStackNavigationProp<AuthStackParamList>>()
  const { email, retryAfter } = useRoute<RouteProp<AuthStackParamList, 'VerifyEmail'>>().params
  const verifyEmail = useAuthStore((s) => s.verifyEmail)
  const resendVerification = useAuthStore((s) => s.resendVerification)

  const [codigo, setCodigo] = useState('')
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [reenviando, setReenviando] = useState(false)
  const [espera, setEspera] = useState(Math.max(0, Math.round(retryAfter)))
  const ultimoEnviado = useRef('')

  // Cuenta regresiva para pedir otro código.
  useEffect(() => {
    if (espera <= 0) return
    const t = setTimeout(() => setEspera((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [espera])

  const verificar = async (valor: string) => {
    if (valor.length !== 6 || enviando) return
    ultimoEnviado.current = valor
    setError('')
    setAviso('')
    setEnviando(true)
    try {
      // Si sale bien, el store abre la sesión y el navegador raíz cambia de
      // pantalla solo: no hay que navegar desde acá.
      await verifyEmail(email, valor)
    } catch (err: any) {
      const status = err?.status
      if (status === 0) setError('Sin conexión a internet. Verifica tu red.')
      else if (status === 429) setError(err?.message || 'Demasiados intentos. Espera unos minutos.')
      else setError(CODIGO_INVALIDO)
      setCodigo('')
    } finally {
      setEnviando(false)
    }
  }

  const cambiarCodigo = (texto: string) => {
    const soloDigitos = texto.replace(/\D/g, '').slice(0, 6)
    setCodigo(soloDigitos)
    // Se manda al completar el sexto dígito, una sola vez por código tipeado.
    if (soloDigitos.length === 6 && soloDigitos !== ultimoEnviado.current) verificar(soloDigitos)
  }

  const reenviar = async () => {
    if (espera > 0 || reenviando) return
    setError('')
    setAviso('')
    setReenviando(true)
    try {
      const nuevaEspera = await resendVerification(email)
      setEspera(nuevaEspera)
      ultimoEnviado.current = ''
      setAviso('Te enviamos un código nuevo. El anterior ya no sirve.')
    } catch (err: any) {
      setError(err?.status === 0 ? 'Sin conexión a internet. Verifica tu red.' : 'No pudimos enviar el código. Intenta de nuevo.')
    } finally {
      setReenviando(false)
    }
  }

  const minutos = Math.floor(espera / 60)
  const segundos = String(espera % 60).padStart(2, '0')

  return (
    <AuthScreen
      title="Confirma tu correo"
      subtitle={`Te enviamos un código de 6 dígitos a ${email}. Vence en 10 minutos.`}
      showLogo={false}
      footer={
        <AuthLink back label="Cambiar correo" onPress={() => navigation.navigate('Register')} />
      }
    >
      <AuthField
        label="Código"
        value={codigo}
        onChangeText={cambiarCodigo}
        placeholder="000000"
        keyboardType="number-pad"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        maxLength={6}
        editable={!enviando}
        hint="Revisa también la carpeta de spam."
      />

      {error ? <FormMessage kind="error">{error}</FormMessage> : null}
      {aviso ? <FormMessage kind="success">{aviso}</FormMessage> : null}

      <AuthButton
        label="Confirmar"
        onPress={() => verificar(codigo)}
        loading={enviando}
        disabled={codigo.length !== 6}
      />

      <AuthLink
        label={
          reenviando
            ? 'Enviando…'
            : espera > 0
              ? `Pedir otro código en ${minutos}:${segundos}`
              : 'Pedir otro código'
        }
        onPress={reenviar}
      />
    </AuthScreen>
  )
}
