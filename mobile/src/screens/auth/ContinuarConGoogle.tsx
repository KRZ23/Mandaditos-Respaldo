import React, { useState } from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { AuthField, AuthButton, AuthLink, FormMessage } from './authUi'
import { useAuthStore } from '../../store/authStore'
import { googleDisponible, pedirIdTokenGoogle, GoogleSignInFallo } from '../../services/googleSignIn'
import { Colors } from '../../theme/colors'
import { typography, radius, spacing } from '../../theme/claymorphism'

interface Props {
  /** Registro: la versión de términos que aceptó con la casilla. En el login no va. */
  termsVersion?: string
  /** Si hay algo que hacer antes (la casilla de términos), el texto que se muestra. */
  bloqueo?: string | null
  /** "¿Olvidaste tu contraseña?" dentro de la vinculación. */
  onOlvide: () => void
}

/**
 * "Continuar con Google" (plan 90), para login y registro.
 *
 * Si el correo ya tiene cuenta y no se enlaza sola, no hay callejón sin
 * salida: pide la contraseña de esa cuenta y la vincula con Google
 * (`/auth/google/link`). Una persona, una cuenta.
 *
 * Sin el client ID en la build, o en la web, no se pinta nada.
 */
export const ContinuarConGoogle = (props: Props) => (googleDisponible() ? <Bloque {...props} /> : null)

type ErrorApi = { status?: number; code?: string; message?: string; datos?: { email?: string; vinculable?: boolean } }

function textoDeError(err: unknown, porDefecto: string): string {
  const e = (err ?? {}) as ErrorApi
  const msg = e.message ?? ''
  if (e.status === 0 || msg.includes('Network error') || msg.includes('queued')) {
    return 'Sin conexión a internet. Verifica tu red.'
  }
  // 4xx: el servidor sabe qué pasó (suspendida, demasiados intentos, ya
  // vinculada). Los 5xx no se muestran nunca (ciclo 29).
  if (e.status && e.status >= 400 && e.status < 500 && msg) return msg
  return porDefecto
}

const Bloque = ({ termsVersion, bloqueo, onOlvide }: Props) => {
  const loginWithGoogle = useAuthStore((s) => s.loginWithGoogle)
  const linkGoogle = useAuthStore((s) => s.linkGoogle)

  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState('')
  /** La cuenta ya existía: falta su contraseña para vincularla. */
  const [vinculo, setVinculo] = useState<{ email: string; idToken: string } | null>(null)
  const [password, setPassword] = useState('')

  const continuar = async () => {
    setError('')
    if (bloqueo) {
      setError(bloqueo)
      return
    }
    setCargando(true)
    try {
      const idToken = await pedirIdTokenGoogle()
      if (!idToken) return // Cerró el selector: no es un error.
      try {
        await loginWithGoogle(idToken, termsVersion)
        // Si salió bien, esta pantalla se desmonta: el navegador ya muestra la app.
      } catch (err) {
        const e = (err ?? {}) as ErrorApi
        if (e.status === 409 && e.datos?.vinculable && e.datos.email) {
          setVinculo({ email: e.datos.email, idToken })
          return
        }
        setError(textoDeError(err, 'No pudimos entrar con Google. Inténtalo de nuevo.'))
      }
    } catch (err) {
      setError(err instanceof GoogleSignInFallo ? err.message : 'No se pudo abrir Google. Inténtalo de nuevo.')
    } finally {
      setCargando(false)
    }
  }

  const vincular = async () => {
    if (!vinculo) return
    setError('')
    if (!password) {
      setError('Escribe la contraseña de tu cuenta.')
      return
    }
    setCargando(true)
    try {
      await linkGoogle(vinculo.idToken, password)
    } catch (err) {
      const e = (err ?? {}) as ErrorApi
      if (e.code === 'invalid_google_token') {
        // El idToken de Google dura poco: si tardó, se vuelve a elegir la cuenta.
        setVinculo(null)
        setPassword('')
        setError('Pasó demasiado tiempo. Vuelve a tocar “Continuar con Google”.')
      } else if (e.status === 401) {
        setError('Contraseña incorrecta.')
      } else {
        setError(textoDeError(err, 'No pudimos vincular tu cuenta. Inténtalo de nuevo.'))
      }
    } finally {
      setCargando(false)
    }
  }

  const cancelar = () => {
    setVinculo(null)
    setPassword('')
    setError('')
  }

  return (
    <View style={styles.contenedor}>
      <View style={styles.separador} accessible={false}>
        <View style={styles.linea} />
        <Text style={styles.o}>o</Text>
        <View style={styles.linea} />
      </View>

      {vinculo ? (
        <View style={styles.tarjeta}>
          <Text style={styles.titulo}>Ya tienes una cuenta con {vinculo.email}</Text>
          <Text style={styles.texto}>
            Escribe su contraseña para vincularla con Google. Desde ahora podrás entrar de las dos formas, a la
            misma cuenta.
          </Text>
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
          <AuthButton label="Vincular y entrar" onPress={vincular} loading={cargando} />
          <AuthLink label="¿Olvidaste tu contraseña?" onPress={onOlvide} />
          <AuthLink label="Cancelar" onPress={cancelar} />
        </View>
      ) : (
        <>
          <BotonGoogle onPress={continuar} cargando={cargando} />
          {error ? <FormMessage kind="error">{error}</FormMessage> : null}
        </>
      )}
    </View>
  )
}

/**
 * El botón oficial del SDK (marca, logo y texto de Google). Un botón dibujado a
 * mano es motivo de rechazo en la revisión. Se carga con `require` porque es
 * una vista nativa que no existe en la web ni en Expo Go.
 */
const BotonGoogle = ({ onPress, cargando }: { onPress: () => void; cargando: boolean }) => {
  const { GoogleSignInButton } = require('react-native-nitro-google-signin') as typeof import('react-native-nitro-google-signin')
  return (
    <GoogleSignInButton
      size="wide"
      colorScheme="light"
      contentAlignment="center"
      signInBehavior="none"
      onPress={onPress}
      disabled={cargando}
      loading={cargando}
      style={styles.boton}
      accessibilityLabel="Continuar con Google"
    />
  )
}

const styles = StyleSheet.create({
  contenedor: {
    gap: spacing.sm + 4,
  },
  separador: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  linea: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.border,
  },
  o: {
    ...typography.caption,
    color: Colors.textSecondary,
  },
  boton: {
    width: '100%',
    height: 48,
  },
  tarjeta: {
    gap: spacing.sm + 4,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: Colors.surface,
  },
  titulo: {
    ...typography.bodyBold,
  },
  texto: {
    ...typography.caption,
    color: Colors.textSecondary,
  },
})
