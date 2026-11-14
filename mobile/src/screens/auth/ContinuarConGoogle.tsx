import React, { useState } from 'react'
import { ActivityIndicator, Image, Platform, Pressable, View, Text, StyleSheet } from 'react-native'
import { AuthField, AuthButton, AuthLink, FormMessage } from './authUi'
import { useAuthStore } from '../../store/authStore'
import {
  DNI_RE,
  enmascararFecha,
  errorDeCelular,
  errorDeNombre,
  leerFechaNacimiento,
  limpiarDni,
  normalizarCelular,
  normalizarNombre,
} from '../../utils/identidad'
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

type ErrorApi = {
  status?: number
  code?: string
  message?: string
  email?: string
  vinculable?: boolean
  datos?: { email?: string; vinculable?: boolean; firstName?: string; lastName?: string }
}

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
  const [registroGoogle, setRegistroGoogle] = useState<string | null>(null)
  const [dni, setDni] = useState('')
  const [fecha, setFecha] = useState('')
  const [celular, setCelular] = useState('')
  const [nombres, setNombres] = useState('')
  const [apellidos, setApellidos] = useState('')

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
        if (e.status === 409 && e.code === 'google_profile_required') {
          // Lo que dio Google, para que solo lo confirme. Puede venir vacío o
          // como "C": se corrige acá mismo.
          setNombres(e.datos?.firstName ?? '')
          setApellidos(e.datos?.lastName ?? '')
          setRegistroGoogle(idToken)
          return
        }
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

  const completarRegistro = async () => {
    if (!registroGoogle) return
    setError('')
    const errNombres = errorDeNombre(nombres, 'nombres')
    if (errNombres) return setError(errNombres)
    const errApellidos = errorDeNombre(apellidos, 'apellidos')
    if (errApellidos) return setError(errApellidos)
    if (!DNI_RE.test(dni)) return setError('El DNI tiene 8 dígitos.')
    const nacimiento = leerFechaNacimiento(fecha)
    if (nacimiento.estado === 'incompleta') return setError('Ingresa tu fecha de nacimiento (día, mes y año).')
    if (nacimiento.estado === 'error') return setError(nacimiento.mensaje)
    const errCelular = errorDeCelular(celular)
    if (errCelular) return setError(errCelular)

    setCargando(true)
    try {
      await loginWithGoogle(registroGoogle, termsVersion, {
        dni,
        birthDate: nacimiento.iso,
        phone: normalizarCelular(celular),
        firstName: normalizarNombre(nombres),
        lastName: normalizarNombre(apellidos),
      })
    } catch (err) {
      const e = (err ?? {}) as ErrorApi
      if (e.code === 'invalid_google_token') {
        setRegistroGoogle(null)
        setDni('')
        setFecha('')
        setCelular('')
        setNombres('')
        setApellidos('')
        setError('La verificación de Google venció. Vuelve a tocar “Continuar con Google”.')
      } else {
        setError(textoDeError(err, 'No pudimos crear tu cuenta. Inténtalo de nuevo.'))
      }
    } finally {
      setCargando(false)
    }
  }

  const cancelarRegistro = () => {
    setRegistroGoogle(null)
    setDni('')
    setFecha('')
    setCelular('')
    setNombres('')
    setApellidos('')
    setError('')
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
      ) : registroGoogle ? (
        <View style={styles.tarjeta}>
          <Text style={styles.titulo}>Completa tus datos</Text>
          <Text style={styles.texto}>Revisa tu nombre y completa lo que Google no comparte. Lo necesitamos para crear tu cuenta.</Text>
          <AuthField
            label="Nombres"
            value={nombres}
            onChangeText={(v) => { setNombres(v); setError('') }}
            placeholder="María Fernanda"
            autoCapitalize="words"
            autoComplete="given-name"
            textContentType="givenName"
            maxLength={60}
          />
          <AuthField
            label="Apellidos"
            value={apellidos}
            onChangeText={(v) => { setApellidos(v); setError('') }}
            placeholder="Rojas Díaz"
            autoCapitalize="words"
            autoComplete="family-name"
            textContentType="familyName"
            maxLength={60}
          />
          <AuthField
            label="DNI"
            value={dni}
            onChangeText={(v) => { setDni(limpiarDni(v)); setError('') }}
            placeholder="8 dígitos"
            keyboardType="number-pad"
            maxLength={8}
          />
          <AuthField
            label="Fecha de nacimiento"
            value={fecha}
            onChangeText={(v) => { setFecha(enmascararFecha(v)); setError('') }}
            placeholder="DD/MM/AAAA"
            hint="Debes tener 18 años o más."
            keyboardType="number-pad"
            maxLength={10}
          />
          <AuthField
            label="Celular"
            value={celular}
            onChangeText={(v) => { setCelular(v.replace(/\D/g, '').slice(0, 9)); setError('') }}
            placeholder="9 dígitos"
            keyboardType="phone-pad"
            maxLength={9}
          />
          {error ? <FormMessage kind="error">{error}</FormMessage> : null}
          <AuthButton label="Crear cuenta" onPress={completarRegistro} loading={cargando} />
          <AuthLink label="Cancelar" onPress={cancelarRegistro} />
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

/** Botón personalizado siguiendo la guía de marca de Google; la autenticación
 * sigue usando el SDK nativo en `pedirIdTokenGoogle`. */
const BotonGoogle = ({ onPress, cargando }: { onPress: () => void; cargando: boolean }) => {
  return (
    <Pressable
      onPress={onPress}
      disabled={cargando}
      style={({ pressed }) => [styles.boton, pressed && styles.botonPresionado, cargando && styles.botonDeshabilitado]}
      accessibilityRole="button"
      accessibilityLabel="Continuar con Google"
      accessibilityState={{ disabled: cargando, busy: cargando }}
    >
      <Image source={require('../../../assets/auth/google-g.png')} style={styles.googleLogo} resizeMode="contain" />
      <Text style={styles.googleTexto}>Continuar con Google</Text>
      {cargando ? <ActivityIndicator size="small" color="#1F1F1F" style={styles.googleCarga} /> : null}
    </Pressable>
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
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#747775',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    gap: 10,
  },
  botonPresionado: {
    backgroundColor: '#F2F2F2',
  },
  botonDeshabilitado: {
    opacity: 0.6,
  },
  googleLogo: {
    width: 18,
    height: 18,
  },
  googleTexto: {
    color: '#1F1F1F',
    fontFamily: Platform.OS === 'android' ? 'sans-serif-medium' : 'System',
    fontWeight: '500',
    fontSize: 14,
    lineHeight: 20,
    flexShrink: 1,
  },
  googleCarga: {
    position: 'absolute',
    right: 16,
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
