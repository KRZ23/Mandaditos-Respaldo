import React, { useState, type ReactNode } from 'react'
import {
  View,
  Text,
  Image,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  type KeyboardTypeOptions,
  type TextInputProps,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, clayPrimaryShadow, radius, spacing } from '../../theme/claymorphism'

/**
 * Piezas compartidas de las cuatro pantallas de autenticación.
 *
 * Antes cada una repetía el mismo StyleSheet —contenedor, título, campo,
 * botón, enlace, texto de error— con diferencias que no respondían a nada:
 * el título del login usaba `display` y los otros tres `headline`, el logo
 * aparecía solo en el login, y los mensajes de error se alineaban a la
 * izquierda dentro de una columna centrada. Acá viven una sola vez.
 */

/** El backend exige 8 en registro y en restablecimiento. Una sola fuente. */
export const MIN_PASSWORD = 8

// ─── Layout ──────────────────────────────────────────────────

interface AuthScreenProps {
  title: string
  subtitle?: string
  children: ReactNode
  /** Enlace inferior de escape. Toda pantalla debe ofrecer una salida. */
  footer?: ReactNode
  /** El logo ancla la marca; se omite en las pantallas de confirmación. */
  showLogo?: boolean
}

export const AuthScreen = ({
  title,
  subtitle,
  children,
  footer,
  showLogo = true,
}: AuthScreenProps) => {
  const insets = useSafeAreaInsets()

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.xl },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {showLogo && (
          <Image source={require('../../../assets/logo-mark.png')} style={styles.logo} />
        )}

        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}

        <View style={styles.form}>{children}</View>

        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

// ─── Campo ───────────────────────────────────────────────────

interface AuthFieldProps {
  label: string
  value: string
  onChangeText: (v: string) => void
  placeholder?: string
  /** Texto fijo de apoyo: la regla se dice antes de fallar, no después. */
  hint?: string
  secure?: boolean
  keyboardType?: KeyboardTypeOptions
  autoCapitalize?: TextInputProps['autoCapitalize']
  autoComplete?: TextInputProps['autoComplete']
  textContentType?: TextInputProps['textContentType']
  editable?: boolean
  maxLength?: number
}

/**
 * Campo con etiqueta permanente.
 *
 * El marcador de posición desaparece al escribir: quien vuelve a revisar un
 * formulario a medio llenar se queda sin saber qué va en cada casilla. La
 * etiqueta se queda.
 */
export const AuthField = ({
  label,
  value,
  onChangeText,
  placeholder,
  hint,
  secure = false,
  keyboardType,
  autoCapitalize = 'none',
  autoComplete,
  textContentType,
  editable = true,
  maxLength,
}: AuthFieldProps) => {
  const [visible, setVisible] = useState(false)

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.inputRow}>
        <TextInput
          style={styles.input}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={Colors.textDisabled}
          secureTextEntry={secure && !visible}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          autoComplete={autoComplete}
          textContentType={textContentType}
          autoCorrect={false}
          editable={editable}
          maxLength={maxLength}
          accessibilityLabel={label}
        />
        {secure && (
          <TouchableOpacity
            style={styles.eye}
            onPress={() => setVisible((v) => !v)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          >
            <Ionicons
              name={visible ? 'eye-off-outline' : 'eye-outline'}
              size={20}
              color={Colors.textSecondary}
            />
          </TouchableOpacity>
        )}
      </View>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  )
}

// ─── Mensajes ────────────────────────────────────────────────

interface FormMessageProps {
  kind: 'error' | 'success'
  children: string
}

/** Aviso del formulario. El icono y el color dicen de qué se trata antes de leer. */
export const FormMessage = ({ kind, children }: FormMessageProps) => {
  const esError = kind === 'error'
  return (
    <View
      style={[styles.message, esError ? styles.messageError : styles.messageSuccess]}
      accessibilityLiveRegion="polite"
    >
      <Ionicons
        name={esError ? 'alert-circle-outline' : 'checkmark-circle-outline'}
        size={18}
        color={esError ? Colors.error : Colors.success}
      />
      <Text style={[styles.messageText, { color: esError ? Colors.error : Colors.success }]}>
        {children}
      </Text>
    </View>
  )
}

// ─── Botones ─────────────────────────────────────────────────

interface AuthButtonProps {
  label: string
  onPress: () => void
  loading?: boolean
  disabled?: boolean
}

export const AuthButton = ({ label, onPress, loading = false, disabled = false }: AuthButtonProps) => (
  <TouchableOpacity
    style={[styles.button, (loading || disabled) && styles.buttonDisabled]}
    onPress={onPress}
    disabled={loading || disabled}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ disabled: loading || disabled, busy: loading }}
  >
    {loading ? <ActivityIndicator color={Colors.white} /> : <Text style={styles.buttonText}>{label}</Text>}
  </TouchableOpacity>
)

interface AuthLinkProps {
  label: string
  onPress: () => void
  /** Antepone una flecha: se usa para volver. */
  back?: boolean
}

export const AuthLink = ({ label, onPress, back = false }: AuthLinkProps) => (
  <TouchableOpacity
    style={styles.link}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={label}
  >
    {back && <Ionicons name="arrow-back" size={16} color={Colors.primary} />}
    <Text style={styles.linkText}>{label}</Text>
  </TouchableOpacity>
)

const TOUCH_TARGET = 48

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
  },
  logo: {
    width: 140,
    height: 123,
    resizeMode: 'contain',
    marginBottom: spacing.md,
  },
  title: {
    ...typography.headline,
    textAlign: 'center',
  },
  subtitle: {
    ...typography.caption,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.xs,
    marginBottom: spacing.lg,
    paddingHorizontal: spacing.md,
  },
  form: {
    width: '100%',
    maxWidth: 420,
  },
  footer: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    marginTop: spacing.lg,
    gap: spacing.xs,
  },
  field: {
    marginBottom: spacing.md,
  },
  label: {
    ...typography.small,
    color: Colors.textSecondary,
    marginBottom: spacing.xs,
    marginLeft: spacing.xs,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: spacing.md,
    ...clayShadow,
  },
  input: {
    ...typography.body,
    flex: 1,
    paddingVertical: 14,
    color: Colors.textPrimary,
  },
  eye: {
    width: 32,
    height: TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: {
    ...typography.small,
    color: Colors.textDisabled,
    marginTop: spacing.xs,
    marginLeft: spacing.xs,
  },
  message: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    marginBottom: spacing.md,
  },
  messageError: {
    backgroundColor: Colors.errorBg,
  },
  messageSuccess: {
    backgroundColor: Colors.successBg,
  },
  messageText: {
    ...typography.small,
    flex: 1,
  },
  button: {
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    minHeight: TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xs,
    ...clayPrimaryShadow,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    justifyContent: 'center',
  },
  linkText: {
    ...typography.small,
    fontSize: 14,
    color: Colors.primaryText,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
  },
})
