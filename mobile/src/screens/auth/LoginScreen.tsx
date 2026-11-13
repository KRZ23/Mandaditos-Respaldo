import React, { useEffect, useRef, useState } from 'react'
import { useCampoVisible, useTecladoAndroid } from '../../hooks/useTecladoAndroid'
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type TextInput,
} from 'react-native'
import { useNavigation } from '@react-navigation/native'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useSharedValue, withTiming } from 'react-native-reanimated'
import { SvgXml } from 'react-native-svg'
import { ContinuarConGoogle } from './ContinuarConGoogle'
import { isValidEmail } from '../../utils'
import { useAuthStore } from '../../store/authStore'
import type { AuthStackParamList } from '../../types/navigation'
import { LoginBanner } from './login/LoginBanner'
import { PHONE_BANNER, TABLET_BANNER } from './login/bannerGeometry'
import { MAP_PHONE_XML, MAP_TABLET_XML, WAVES_TABLET_XML } from './login/mapXml'
import { BottomWaves, useAlturaOlas } from './login/BottomWaves'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import {
  LockIcon,
  LoginAlert,
  LoginButton,
  LoginField,
  MailIcon,
  MAX_SCALE,
  PinIcon,
  type FieldSize,
} from './login/LoginForm'
import { LOGIN_COLORS as C, LOGIN_FONTS as F } from './login/loginTheme'
import { Colors } from '../../theme/colors'

// ============================================================
// Login (diseño en docs/login_handoff)
// ============================================================
// Solo cambió la interfaz: la lógica (validación, mensajes por código de
// error, verificación de correo, recuperar contraseña, registro y Google) es la
// de antes. "Recordarme" no está a propósito: la sesión ya se recuerda sola
// (refresh token de 30 días) y la casilla no hacía nada.
//
// Tamaños (SPEC §5):
// - < 600 dp: teléfono. El banner se escala con el ancho; la hoja no.
// - 600–839 dp: el mismo layout, a 480 de ancho centrado sobre crema.
// - ≥ 840 dp: tablet horizontal, mapa a la izquierda y formulario a la derecha.

const PHONE_MAX = 480
const TABLET_MIN = 840
/** Velocidad del repartidor mientras se ingresa (SPEC §3). */
const LOADING_SPEED = 2.2

type FieldError = { email: boolean; password: boolean }

export const LoginScreen = () => {
  // Android de borde a borde: el teclado no achica la ventana (ver el hook).
  const teclado = useTecladoAndroid()
  const campo = useCampoVisible()
  const { navigate } = useNavigation<NativeStackNavigationProp<AuthStackParamList>>()
  const login = useAuthStore((s) => s.login)
  const { width, height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  // Olas al pie y barra del sistema (ver `BottomWaves`). Antes del retorno de tablet: son hooks.
  const olasH = useAlturaOlas(Math.min(width, PHONE_MAX))
  const { scroll: scrollBottom } = useBottomSpace()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [fieldError, setFieldError] = useState<FieldError>({ email: false, password: false })
  const [isSubmitting, setIsSubmitting] = useState(false)

  const emailRef = useRef<TextInput>(null)
  const passwordRef = useRef<TextInput>(null)

  // El repartidor acelera mientras se ingresa, con un cambio suave de ~400 ms.
  const speed = useSharedValue(1)
  useEffect(() => {
    speed.value = withTiming(isSubmitting ? LOADING_SPEED : 1, { duration: 400 })
  }, [isSubmitting, speed])

  const showError = (message: string, fields: FieldError = { email: false, password: false }) => {
    setError(message)
    setFieldError(fields)
    AccessibilityInfo.announceForAccessibility(message)
    // Foco al primer campo con error (SPEC §6).
    if (fields.email) emailRef.current?.focus()
    else if (fields.password) passwordRef.current?.focus()
  }

  /** El aviso se limpia apenas el usuario corrige algo. */
  const clearError = () => {
    if (error) setError('')
    if (fieldError.email || fieldError.password) setFieldError({ email: false, password: false })
  }

  const handleLogin = async () => {
    if (isSubmitting) return
    clearError()
    if (!email.trim() || !password.trim()) {
      showError('Completa tu email y tu contraseña.', { email: !email.trim(), password: !password.trim() })
      return
    }
    // Un correo mal escrito no llega ni al servidor: se ahorra un intento del
    // límite de 10 cada 15 min y el aviso dice qué corregir.
    if (!isValidEmail(email.trim())) {
      showError('Revisa tu email: parece que está mal escrito.', { email: true, password: false })
      return
    }
    setIsSubmitting(true)
    try {
      await login(email, password)
      // Éxito: el navegador raíz cambia de pila y esta pantalla —con su
      // banner— se desmonta sola.
    } catch (err: any) {
      const status = err?.status
      const msg = err?.message || ''
      if (status === 403 && err?.code === 'email_not_verified') {
        // Ciclo 76: contraseña correcta pero el correo sin confirmar. El
        // servidor ya mandó un código (si el reenvío lo permitía).
        navigate('VerifyEmail', { email: email.trim().toLowerCase(), retryAfter: err?.retryAfter ?? 120 })
      } else if (msg.includes('Network error') || msg.includes('queued') || status === 0) {
        showError('Sin conexión a internet. Verifica tu red.')
      } else if (status === 429) {
        // El servidor explica cuánto esperar; repetirle "credenciales
        // inválidas" lo empuja a reintentar y a alargar su propio bloqueo.
        showError(msg || 'Demasiados intentos. Espera unos minutos.')
      } else if (status === 401) {
        showError('Email o contraseña incorrectos', { email: true, password: true })
      } else {
        showError('No pudimos iniciar sesión. Inténtalo de nuevo en un momento.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const tablet = width >= TABLET_MIN
  const size: FieldSize = tablet ? 'tablet' : 'phone'

  const form = (
    <LoginFormBody
      size={size}
      email={email}
      password={password}
      error={error}
      fieldError={fieldError}
      loading={isSubmitting}
      emailRef={emailRef}
      passwordRef={passwordRef}
      onEmail={(v) => {
        setEmail(v)
        clearError()
      }}
      onPassword={(v) => {
        setPassword(v)
        clearError()
      }}
      onSubmit={handleLogin}
      onForgot={() => navigate('ForgotPassword')}
      onRegister={() => navigate('Register')}
    />
  )

  // ---------- Tablet horizontal ----------
  if (tablet) {
    const panelW = Math.round(width * 0.53)
    return (
      <View style={[styles.root, styles.tabletRoot]}>
        <View style={[styles.tabletPanel, { width: panelW }]}>
          <LoginBanner
            geo={TABLET_BANNER}
            mapXml={MAP_TABLET_XML}
            wavesXml={WAVES_TABLET_XML}
            width={panelW}
            height={height}
            fit="slice"
            speed={speed}
          />
        </View>
        <KeyboardAvoidingView style={[styles.flex, { paddingBottom: teclado }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            ref={campo.ref}
            onScroll={campo.onScroll}
            scrollEventThrottle={16}
            contentContainerStyle={[styles.tabletScroll, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            <View style={styles.tabletColumn}>{form}</View>
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    )
  }

  // ---------- Teléfono (y tablet vertical, a 480 centrado) ----------
  const cw = Math.min(width, PHONE_MAX)
  const s = cw / PHONE_BANNER.w
  const bannerH = PHONE_BANNER.h * s

  return (
    <View style={[styles.root, width > PHONE_MAX && styles.wideRoot]}>
      <KeyboardAvoidingView style={[styles.flex, { paddingBottom: teclado }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          ref={campo.ref}
          onScroll={campo.onScroll}
          scrollEventThrottle={16}
          contentContainerStyle={styles.phoneScroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          bounces={false}
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.phoneColumn, { width: cw, minHeight: height }]}>
            <LoginBanner
              geo={PHONE_BANNER}
              mapXml={MAP_PHONE_XML}
              width={cw}
              height={bannerH}
              fit="meet"
              speed={speed}
            />
            {/* La hoja tapa los últimos 30 del banner (empieza en y = 300). Las
                olas van pegadas al borde, también bajo el indicador de inicio:
                son decorado. Lo que se lee termina antes. */}
            <View style={[styles.sheet, { marginTop: -30 * s, paddingBottom: Math.max(olasH + 12, scrollBottom) }]}>
              {form}
              <BottomWaves width={cw} />
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  )
}

// ---------- Cuerpo del formulario (igual en teléfono y tablet) ----------

interface BodyProps {
  size: FieldSize
  email: string
  password: string
  error: string
  fieldError: FieldError
  loading: boolean
  emailRef: React.RefObject<TextInput | null>
  passwordRef: React.RefObject<TextInput | null>
  onEmail: (v: string) => void
  onPassword: (v: string) => void
  onSubmit: () => void
  onForgot: () => void
  onRegister: () => void
}

const LoginFormBody = ({
  size,
  email,
  password,
  error,
  fieldError,
  loading,
  emailRef,
  passwordRef,
  onEmail,
  onPassword,
  onSubmit,
  onForgot,
  onRegister,
}: BodyProps) => {
  const tablet = size === 'tablet'
  return (
    <View style={styles.body}>
      <View style={[styles.heading, tablet && styles.headingTablet]}>
        <Text style={[styles.title, tablet && styles.titleTablet]} accessibilityRole="header" maxFontSizeMultiplier={MAX_SCALE}>
          Hola de nuevo
        </Text>
        {/* El aviso de error ocupa el lugar del subtítulo (SPEC §2, estado 3). */}
        {error ? (
          <LoginAlert message={error} />
        ) : (
          <Text style={[styles.subtitle, tablet && styles.subtitleTablet]} maxFontSizeMultiplier={MAX_SCALE}>
            Entra para pedir o seguir tu mandado.
          </Text>
        )}
      </View>

      <View style={[styles.fields, tablet && styles.fieldsTablet]}>
        <LoginField
          ref={emailRef}
          size={size}
          label="Email"
          icon={(c) => <MailIcon color={c} />}
          value={email}
          onChangeText={onEmail}
          placeholder="tucorreo@gmail.com"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordRef.current?.focus()}
          error={fieldError.email}
          disabled={loading}
        />
        <LoginField
          ref={passwordRef}
          size={size}
          label="Contraseña"
          icon={(c) => <LockIcon color={c} />}
          value={password}
          onChangeText={onPassword}
          placeholder="Tu contraseña"
          secure
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="done"
          onSubmitEditing={onSubmit}
          error={fieldError.password}
          disabled={loading}
        />
      </View>

      {/* Sin "Recordarme": el enlace queda solo, alineado a la derecha. */}
      <View style={styles.forgotRow}>
        <Pressable onPress={onForgot} accessibilityRole="link" hitSlop={{ top: 6, bottom: 6 }} style={styles.linkTouch}>
          <Text style={[styles.link, styles.forgot, tablet && styles.forgotTablet]} maxFontSizeMultiplier={MAX_SCALE}>
            ¿Olvidaste tu contraseña?
          </Text>
        </Pressable>
      </View>

      <LoginButton loading={loading} onPress={onSubmit} size={size} />

      {/* Plan 90. Sin términos: si la cuenta es nueva, la compuerta los pide al
          entrar. No se muestra si Google no está configurado. */}
      <ContinuarConGoogle onOlvide={onForgot} />

      <View style={styles.registerRow}>
        <Text style={[styles.muted, tablet && styles.mutedTablet]} maxFontSizeMultiplier={MAX_SCALE}>
          ¿No tienes cuenta?
        </Text>
        <Pressable onPress={onRegister} accessibilityRole="link" style={[styles.linkTouch, styles.registerTouch]}>
          <Text style={[styles.link, styles.registerLink, tablet && styles.mutedTablet]} maxFontSizeMultiplier={MAX_SCALE}>
            Regístrate
          </Text>
        </Pressable>
      </View>

      <View style={styles.place}>
        <PinIcon />
        <Text style={styles.placeText} maxFontSizeMultiplier={MAX_SCALE}>
          Paita, Piura
        </Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1, backgroundColor: C.white },
  wideRoot: { backgroundColor: C.cream },
  tabletRoot: { flexDirection: 'row' },
  tabletPanel: {
    height: '100%',
    overflow: 'hidden',
    borderTopRightRadius: 44,
    borderBottomRightRadius: 44,
  },
  tabletScroll: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  tabletColumn: { width: 400, maxWidth: '100%' },
  phoneScroll: { flexGrow: 1, alignItems: 'center' },
  phoneColumn: { backgroundColor: C.white },
  sheet: {
    flexGrow: 1,
    backgroundColor: C.white,
    borderTopLeftRadius: 34,
    borderTopRightRadius: 34,
    paddingTop: 28,
    paddingHorizontal: 24,
    boxShadow: `0 -10px 28px ${Colors.textPrimary}14`,
    overflow: 'hidden',
  },
  waves: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  body: { gap: 14 },
  heading: { gap: 2 },
  headingTablet: { gap: 4, marginBottom: 10 },
  title: { fontFamily: F.title, fontSize: 30, lineHeight: 34, color: C.ink },
  titleTablet: { fontSize: 36, lineHeight: 40 },
  subtitle: { fontFamily: F.semibold, fontSize: 15, lineHeight: 20, color: C.muted },
  subtitleTablet: { fontSize: 16, lineHeight: 22 },
  fields: { gap: 14 },
  fieldsTablet: { gap: 16 },
  forgotRow: { minHeight: 44, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center' },
  linkTouch: { minHeight: 44, justifyContent: 'center' },
  link: { color: C.link, fontFamily: F.extrabold },
  forgot: { fontSize: 14 },
  forgotTablet: { fontSize: 15 },
  registerRow: { minHeight: 44, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap', gap: 4 },
  registerTouch: { paddingHorizontal: 6 },
  muted: { fontFamily: F.semibold, fontSize: 15, color: C.muted },
  mutedTablet: { fontSize: 16 },
  registerLink: { fontSize: 15 },
  place: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 },
  placeText: { fontFamily: F.bold, fontSize: 13, lineHeight: 20, color: C.muted },
})
