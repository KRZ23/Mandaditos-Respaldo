import React, { useRef, useState } from 'react'
import { AccessibilityInfo, Pressable, StyleSheet, Text, View, type ScrollView, type TextInput } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import Svg, { Circle, Path, Rect } from 'react-native-svg'
import { useAuthStore } from '../../store/authStore'
import { TermsModal } from '../../components/TermsModal'
import { ContinuarConGoogle } from './ContinuarConGoogle'
import { TERMS_VERSION } from '../../config/legal'
import { isValidEmail } from '../../utils'
import {
  DNI_RE,
  EDAD_MINIMA,
  enmascararFecha,
  errorDeCelular,
  errorDeNombre,
  normalizarCelular,
  leerFechaNacimiento,
  limpiarDni,
  normalizarNombre,
} from '../../utils/identidad'
import { MIN_PASSWORD } from './authUi'
import type { AuthStackParamList } from '../../types/navigation'
import { LockIcon, LoginAlert, LoginButton, LoginField, MailIcon, MAX_SCALE } from './login/LoginForm'
import { AuthFooterLink, AuthSheetLayout } from './login/AuthSheetLayout'
import { LOGIN_COLORS as C, LOGIN_FONTS as F } from './login/loginTheme'
import { Colors } from '../../theme/colors'

// ============================================================
// Crear cuenta (2026-11-09)
// ============================================================
// Mismo lenguaje que el login (docs/login_handoff), con el marco común
// `AuthSheetLayout`.
//
// Además de lo de siempre pide DNI —una cuenta por persona— y fecha de
// nacimiento —solo mayores de 18—, revisa que nombres y apellidos sean de
// verdad (no "G G") y pide repetir la contraseña. La app avisa mientras se
// escribe, pero quien decide es el servidor (`POST /auth/register`,
// `config/identidad.ts`): las reglas están copiadas en `utils/identidad.ts`.
// La lógica de antes no cambia: el registro no abre sesión, manda un código al
// correo (ciclo 76), y la casilla de términos guarda la versión aceptada (71).

type Campo =
  | 'firstName'
  | 'lastName'
  | 'dni'
  | 'birth'
  | 'email'
  | 'phone'
  | 'password'
  | 'confirm'
  | 'terms'

// ---------- Íconos (mismo trazo que los del login) ----------

const Icon = ({ color, children }: { color: string; children: React.ReactNode }) => (
  <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    {children}
  </Svg>
)
const UserIcon = ({ color }: { color: string }) => (
  <Icon color={color}>
    <Circle cx={12} cy={8} r={4} />
    <Path d="M4.5 20c1.2-3.6 4.1-5.5 7.5-5.5s6.3 1.9 7.5 5.5" />
  </Icon>
)
const IdCardIcon = ({ color }: { color: string }) => (
  <Icon color={color}>
    <Rect x={2.5} y={5} width={19} height={14} rx={3} />
    <Circle cx={8.5} cy={11} r={2.2} />
    <Path d="M5.5 16c.7-1.5 1.7-2.2 3-2.2s2.3.7 3 2.2M14 10h4.5M14 13.5h3" />
  </Icon>
)
const CalendarIcon = ({ color }: { color: string }) => (
  <Icon color={color}>
    <Rect x={3.5} y={5} width={17} height={15.5} rx={3} />
    <Path d="M3.5 10h17M8 3v4M16 3v4" />
  </Icon>
)
const PhoneIcon = ({ color }: { color: string }) => (
  <Icon color={color}>
    <Rect x={6.5} y={2.5} width={11} height={19} rx={2.5} />
    <Path d="M10.5 18h3" />
  </Icon>
)
const Check = () => (
  <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={Colors.white} strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M5 12.5l4.5 4.5L19 7.5" />
  </Svg>
)

// ---------- Errores del servidor ----------

/** Qué decir y qué campo marcar. En los 4xx manda el texto del servidor (ciclo 29). */
function errorDelServidor(err: any): { mensaje: string; campo?: Campo } {
  const status = err?.status
  const msg: string = err?.message || ''
  if (status === 409 && err?.code === 'dni_en_uso') return { mensaje: msg, campo: 'dni' }
  if (status === 0 || msg.includes('Network error') || msg.includes('queued')) {
    return { mensaje: 'Sin conexión a internet. Verifica tu red e intenta de nuevo.' }
  }
  if (status === 400 && msg) {
    // El servidor valida lo mismo que la app; si algo pasó igual, se ubica el campo por el texto.
    const t = msg.toLowerCase()
    const campo: Campo | undefined = t.includes('dni')
      ? 'dni'
      : t.includes('nacimiento') || t.includes('años')
        ? 'birth'
        : t.includes('tus nombres')
          ? 'firstName'
          : t.includes('tus apellidos')
            ? 'lastName'
            : t.includes('contraseña')
              ? 'password'
              : t.includes('correo') || t.includes('email')
                ? 'email'
                : undefined
    return { mensaje: msg, campo }
  }
  if (status === 429) return { mensaje: msg || 'Demasiados intentos. Espera unos minutos.' }
  if (status && status < 500 && msg) return { mensaje: msg }
  return { mensaje: 'No pudimos crear tu cuenta. Inténtalo de nuevo en un momento.' }
}

export const RegisterScreen = () => {
  const { navigate } = useNavigation<NativeStackNavigationProp<AuthStackParamList>>()
  const register = useAuthStore((s) => s.register)

  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [dni, setDni] = useState('')
  const [birth, setBirth] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  // Los nombres se revisan al salir del campo: avisar con la primera letra
  // ("M" no es un nombre… todavía) solo molesta.
  const [tocado, setTocado] = useState({ firstName: false, lastName: false })
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [showTermsModal, setShowTermsModal] = useState(false)
  const [modalInitialTab, setModalInitialTab] = useState<'terms' | 'privacy'>('terms')
  const [error, setError] = useState('')
  const [campoError, setCampoError] = useState<Campo | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const refs = {
    firstName: useRef<TextInput>(null),
    lastName: useRef<TextInput>(null),
    dni: useRef<TextInput>(null),
    birth: useRef<TextInput>(null),
    email: useRef<TextInput>(null),
    phone: useRef<TextInput>(null),
    password: useRef<TextInput>(null),
    confirm: useRef<TextInput>(null),
  }
  const scrollRef = useRef<ScrollView>(null)

  const fecha = leerFechaNacimiento(birth)
  const errNombre = errorDeNombre(firstName, 'nombres')
  const errApellido = errorDeNombre(lastName, 'apellidos')
  // "No coincide" recién cuando ya escribió tanto como la contraseña: antes
  // es solo que todavía no termina.
  const confirmEstado: 'vacio' | 'escribiendo' | 'coincide' | 'distinta' =
    !confirm
      ? 'vacio'
      : confirm === password
        ? 'coincide'
        : confirm.length < password.length && password.startsWith(confirm)
          ? 'escribiendo'
          : 'distinta'

  const marcar = (mensaje: string, campo?: Campo) => {
    setError(mensaje)
    setCampoError(campo ?? null)
    AccessibilityInfo.announceForAccessibility(mensaje)
    if (campo && campo !== 'terms') refs[campo].current?.focus()
  }

  /** Corregir algo limpia el aviso de abajo. */
  const editar = (set: (v: string) => void) => (v: string) => {
    set(v)
    if (error) setError('')
    if (campoError) setCampoError(null)
  }

  const openTerms = (tab: 'terms' | 'privacy') => {
    setModalInitialTab(tab)
    setShowTermsModal(true)
  }

  const handleRegister = async () => {
    if (isSubmitting) return
    setError('')
    setCampoError(null)
    setTocado({ firstName: true, lastName: true })
    if (errNombre) return marcar(errNombre, 'firstName')
    if (errApellido) return marcar(errApellido, 'lastName')
    if (!DNI_RE.test(dni)) return marcar('El DNI tiene 8 dígitos.', 'dni')
    if (fecha.estado === 'incompleta') return marcar('Ingresa tu fecha de nacimiento (día, mes y año).', 'birth')
    if (fecha.estado === 'error') return marcar(fecha.mensaje, 'birth')
    if (!isValidEmail(email.trim())) return marcar('Ingresa un email válido.', 'email')
    const errCelular = errorDeCelular(phone)
    if (errCelular) return marcar(errCelular, 'phone')
    if (password.length < MIN_PASSWORD) return marcar(`La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`, 'password')
    if (!confirm) return marcar('Repite tu contraseña para confirmarla.', 'confirm')
    if (confirm !== password) return marcar('Las contraseñas no coinciden. Vuelve a escribirla.', 'confirm')
    if (!acceptedTerms) {
      scrollRef.current?.scrollToEnd({ animated: true })
      return marcar('Acepta los Términos y Condiciones para crear tu cuenta.', 'terms')
    }

    setIsSubmitting(true)
    try {
      const res = await register({
        email: email.trim(),
        password,
        firstName: normalizarNombre(firstName),
        lastName: normalizarNombre(lastName),
        phone: normalizarCelular(phone),
        // El alta de repartidores se hace de forma interna: desde acá solo
        // se crean cuentas de cliente.
        role: 'CLIENT',
        // Ciclo 71: se manda lo que esta versión de la app le mostró, y el
        // servidor lo guarda con la fecha.
        termsVersion: TERMS_VERSION,
        dni,
        birthDate: fecha.iso,
      })
      // Ciclo 76: el registro no abre sesión. Llega un código al correo.
      navigate('VerifyEmail', { email: res.email, retryAfter: res.retryAfter })
    } catch (err) {
      const { mensaje, campo } = errorDelServidor(err)
      marcar(mensaje, campo)
    } finally {
      setIsSubmitting(false)
    }
  }

  const off = isSubmitting
  const err = (c: Campo) => campoError === c

  const birthHint =
    fecha.estado === 'ok'
      ? `Tienes ${fecha.edad} años.`
      : fecha.estado === 'error'
        ? fecha.mensaje
        : `Día, mes y año. Solo mayores de ${EDAD_MINIMA}.`

  const nombreHint = tocado.firstName && errNombre ? errNombre : undefined
  const apellidoHint = tocado.lastName && errApellido ? errApellido : undefined
  const confirmHint =
    confirmEstado === 'distinta'
      ? 'No coincide con la contraseña.'
      : confirmEstado === 'coincide' && password.length >= MIN_PASSWORD
        ? 'Las contraseñas coinciden.'
        : 'Escríbela otra vez, para evitar errores.'

  return (
    <>
      <AuthSheetLayout
        ref={scrollRef}
        title="Crea tu cuenta"
        subtitle="Te toma un minuto. Pide lo que necesites, te lo llevamos."
        onBack={() => navigate('Login')}
        backLabel="Volver al inicio de sesión"
      >
        <View style={styles.fields}>
          <LoginField
            ref={refs.firstName}
            size="phone"
            label="Nombres"
            icon={(c) => <UserIcon color={c} />}
            value={firstName}
            onChangeText={editar(setFirstName)}
            onBlur={() => setTocado((t) => ({ ...t, firstName: true }))}
            placeholder="María Fernanda"
            autoCapitalize="words"
            autoComplete="given-name"
            textContentType="givenName"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => refs.lastName.current?.focus()}
            hint={nombreHint}
            error={err('firstName') || Boolean(nombreHint)}
            disabled={off}
          />
          <LoginField
            ref={refs.lastName}
            size="phone"
            label="Apellidos"
            icon={(c) => <UserIcon color={c} />}
            value={lastName}
            onChangeText={editar(setLastName)}
            onBlur={() => setTocado((t) => ({ ...t, lastName: true }))}
            placeholder="Rojas Díaz"
            autoCapitalize="words"
            autoComplete="family-name"
            textContentType="familyName"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => refs.dni.current?.focus()}
            hint={apellidoHint}
            error={err('lastName') || Boolean(apellidoHint)}
            disabled={off}
          />
          <LoginField
            ref={refs.dni}
            size="phone"
            label="DNI"
            icon={(c) => <IdCardIcon color={c} />}
            value={dni}
            onChangeText={editar((v) => setDni(limpiarDni(v)))}
            placeholder="12345678"
            keyboardType="number-pad"
            maxLength={8}
            autoComplete="off"
            hint="8 dígitos. Una cuenta por persona."
            error={err('dni')}
            disabled={off}
          />
          <LoginField
            ref={refs.birth}
            size="phone"
            label="Fecha de nacimiento"
            icon={(c) => <CalendarIcon color={c} />}
            value={birth}
            onChangeText={editar((v) => setBirth(enmascararFecha(v)))}
            placeholder="DD/MM/AAAA"
            keyboardType="number-pad"
            maxLength={10}
            autoComplete="birthdate-full"
            hint={birthHint}
            error={err('birth') || fecha.estado === 'error'}
            disabled={off}
          />
          <LoginField
            ref={refs.email}
            size="phone"
            label="Email"
            icon={(c) => <MailIcon color={c} />}
            value={email}
            onChangeText={editar(setEmail)}
            placeholder="tucorreo@gmail.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => refs.phone.current?.focus()}
            error={err('email')}
            disabled={off}
          />
          <LoginField
            ref={refs.phone}
            size="phone"
            label="Celular"
            icon={(c) => <PhoneIcon color={c} />}
            value={phone}
            onChangeText={editar((v) => setPhone(v.replace(/\D/g, '').slice(0, 9)))}
            placeholder="987654321"
            keyboardType="phone-pad"
            maxLength={9}
            autoComplete="tel"
            textContentType="telephoneNumber"
            hint="9 dígitos, empieza con 9."
            error={err('phone')}
            disabled={off}
          />
          <LoginField
            ref={refs.password}
            size="phone"
            label="Contraseña"
            icon={(c) => <LockIcon color={c} />}
            value={password}
            onChangeText={editar(setPassword)}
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
            error={err('password')}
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
            onSubmitEditing={handleRegister}
            hint={confirmHint}
            error={err('confirm') || confirmEstado === 'distinta'}
            disabled={off}
          />
        </View>

        <View style={styles.termsRow}>
          <Pressable
            onPress={() => {
              setAcceptedTerms((v) => !v)
              if (campoError === 'terms') {
                setCampoError(null)
                setError('')
              }
            }}
            disabled={off}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: acceptedTerms, disabled: off }}
            accessibilityLabel="Acepto los Términos y Condiciones y la Política de Privacidad"
            hitSlop={12}
            style={[styles.checkbox, acceptedTerms && styles.checkboxOn, err('terms') && styles.checkboxError]}
          >
            {acceptedTerms && <Check />}
          </Pressable>
          <Text style={styles.termsText} maxFontSizeMultiplier={MAX_SCALE}>
            Acepto los{' '}
            <Text style={styles.termsLink} onPress={() => openTerms('terms')} accessibilityRole="link">
              Términos y Condiciones
            </Text>{' '}
            y la{' '}
            <Text style={styles.termsLink} onPress={() => openTerms('privacy')} accessibilityRole="link">
              Política de Privacidad
            </Text>
            .
          </Text>
        </View>

        {error ? <LoginAlert message={error} /> : null}

        <LoginButton
          loading={isSubmitting}
          onPress={handleRegister}
          size="phone"
          label="Crear cuenta"
          loadingLabel="Creando cuenta…"
        />

        {/* Plan 90. La casilla vale también para Google: sin marcarla no se
            abre el selector. */}
        <ContinuarConGoogle
          termsVersion={acceptedTerms ? TERMS_VERSION : undefined}
          bloqueo={acceptedTerms ? null : 'Marca la casilla de Términos y Condiciones para continuar con Google.'}
          onOlvide={() => navigate('ForgotPassword')}
        />

        <AuthFooterLink text="¿Ya tienes cuenta?" link="Inicia sesión" onPress={() => navigate('Login')} />
      </AuthSheetLayout>

      <TermsModal
        visible={showTermsModal}
        initialTab={modalInitialTab}
        onClose={() => setShowTermsModal(false)}
        onAccept={() => {
          setAcceptedTerms(true)
          setShowTermsModal(false)
          if (campoError === 'terms') {
            setCampoError(null)
            setError('')
          }
        }}
      />
    </>
  )
}

const styles = StyleSheet.create({
  fields: { gap: 14 },
  termsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 4 },
  checkbox: {
    width: 22,
    height: 22,
    marginTop: 1,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: C.fieldBorder,
    backgroundColor: C.fieldBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: C.orange, borderColor: C.orange },
  checkboxError: { borderColor: C.errorBorder },
  termsText: { flex: 1, fontFamily: F.semibold, fontSize: 14, lineHeight: 21, color: C.muted },
  termsLink: { fontFamily: F.extrabold, color: C.link },
})
