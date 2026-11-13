import React, { forwardRef, useEffect, useState } from 'react'
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native'
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, Path, Rect } from 'react-native-svg'
import { LOGIN_COLORS as C, LOGIN_FONTS as F } from './loginTheme'

import { Colors } from '../../../theme/colors'
// Piezas del formulario del login (SPEC §2): campo con sus cuatro estados,
// íconos del diseño, botón con spinner y aviso de error.

/** Texto del sistema hasta 130 % sin desbordar (SPEC §5). */
export const MAX_SCALE = 1.3

// ---------- Íconos (trazos del diseño, 24×24) ----------

const Icon = ({ size = 22, color, children }: { size?: number; color: string; children: React.ReactNode }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    {children}
  </Svg>
)

export const MailIcon = ({ color }: { color: string }) => (
  <Icon color={color}>
    <Rect x={3} y={5} width={18} height={14} rx={3.5} />
    <Path d="m4.5 8 7.5 5.5L19.5 8" />
  </Icon>
)

export const LockIcon = ({ color }: { color: string }) => (
  <Icon color={color}>
    <Rect x={4.5} y={10.5} width={15} height={10} rx={3} />
    <Path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    <Circle cx={12} cy={15.5} r={1.1} />
  </Icon>
)

const EyeIcon = ({ color, off }: { color: string; off: boolean }) => (
  <Icon color={color}>
    <Path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
    <Circle cx={12} cy={12} r={3} />
    {off && <Path d="M4 4l16 16" />}
  </Icon>
)

const AlertIcon = () => (
  <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={C.errorText} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
    <Circle cx={12} cy={12} r={9} />
    <Path d="M12 7.5v5.5M12 16.5v.01" />
  </Svg>
)

export const PinIcon = ({ color = C.muted }: { color?: string }) => (
  <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z" />
    <Circle cx={12} cy={9.5} r={2.5} />
  </Svg>
)

// ---------- Campo ----------

export type FieldSize = 'phone' | 'tablet'

interface FieldProps extends Omit<TextInputProps, 'style'> {
  label: string
  icon: (color: string) => React.ReactNode
  error?: boolean
  disabled?: boolean
  /** Contraseña: agrega el ojo para mostrarla u ocultarla. */
  secure?: boolean
  size: FieldSize
  /** Texto de ayuda debajo del campo (en rojo si el campo está en error). */
  hint?: string
}

export const LoginField = forwardRef<TextInput, FieldProps>(
  ({ label, icon, error = false, disabled = false, secure = false, size, hint, onFocus, onBlur, ...input }, ref) => {
    const [focused, setFocused] = useState(false)
    const [visible, setVisible] = useState(false)
    const tablet = size === 'tablet'

    const state = error ? 'error' : focused && !disabled ? 'focus' : 'normal'
    const iconColor = state === 'error' ? C.errorIcon : state === 'focus' ? C.orange : C.muted

    return (
      <View style={styles.fieldBlock}>
        <Text style={[styles.label, tablet && styles.labelTablet]} maxFontSizeMultiplier={MAX_SCALE}>
          {label}
        </Text>
        <View
          style={[
            styles.field,
            tablet && styles.fieldTablet,
            state === 'focus' && styles.fieldFocus,
            state === 'error' && styles.fieldError,
            disabled && styles.fieldDisabled,
          ]}
        >
          <View style={[styles.icon, tablet && styles.iconTablet]} pointerEvents="none">
            {icon(iconColor)}
          </View>
          <TextInput
            ref={ref}
            {...input}
            accessibilityLabel={label}
            accessibilityHint={hint}
            accessibilityState={{ disabled }}
            aria-invalid={error}
            editable={!disabled}
            secureTextEntry={secure && !visible}
            placeholderTextColor={C.placeholder}
            maxFontSizeMultiplier={MAX_SCALE}
            onFocus={(e) => {
              setFocused(true)
              onFocus?.(e)
            }}
            onBlur={(e) => {
              setFocused(false)
              onBlur?.(e)
            }}
            style={[styles.input, tablet && styles.inputTablet, secure && styles.inputWithEye]}
          />
          {secure && (
            <Pressable
              onPress={() => setVisible((v) => !v)}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              hitSlop={4}
              style={({ pressed }) => [styles.eye, pressed && styles.eyePressed]}
            >
              <EyeIcon color={C.muted} off={visible} />
            </Pressable>
          )}
        </View>
        {hint ? (
          <Text
            style={[styles.hint, error && styles.hintError]}
            maxFontSizeMultiplier={MAX_SCALE}
            importantForAccessibility="no"
          >
            {hint}
          </Text>
        ) : null}
      </View>
    )
  },
)

// ---------- Aviso de error ----------

export const LoginAlert = ({ message }: { message: string }) => (
  <View
    style={styles.alert}
    accessible
    accessibilityRole="alert"
    accessibilityLiveRegion="assertive"
    accessibilityLabel={message}
  >
    <AlertIcon />
    <Text style={styles.alertText} maxFontSizeMultiplier={MAX_SCALE}>
      {message}
    </Text>
  </View>
)

// ---------- Botón ----------

/** Spinner blanco de 26 dp: arco que gira en 0.9 s (2.4 s con movimiento reducido). */
const Spinner = () => {
  const reduceMotion = useReducedMotion()
  const rot = useSharedValue(0)
  useEffect(() => {
    rot.value = withRepeat(withTiming(360, { duration: reduceMotion ? 2400 : 900, easing: Easing.linear }), -1, false)
    return () => cancelAnimation(rot)
  }, [reduceMotion, rot])
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${rot.value}deg` }] }))
  return (
    <Animated.View style={[{ width: 26, height: 26 }, style]}>
      <Svg width={26} height={26} viewBox="0 0 26 26">
        <Circle cx={13} cy={13} r={10.5} stroke={Colors.white} strokeOpacity={0.35} strokeWidth={3.5} fill="none" />
        <Path d="M13 2.5a10.5 10.5 0 0 1 10.5 10.5" stroke={Colors.white} strokeWidth={3.5} strokeLinecap="round" fill="none" />
      </Svg>
    </Animated.View>
  )
}

export const LoginButton = ({
  loading,
  onPress,
  size,
  label = 'Iniciar sesión',
  loadingLabel = 'Ingresando…',
}: {
  loading: boolean
  onPress: () => void
  size: FieldSize
  /** Por defecto, los del login. */
  label?: string
  loadingLabel?: string
}) => {
  const tablet = size === 'tablet'
  return (
    <Pressable
      onPress={onPress}
      disabled={loading}
      accessibilityRole="button"
      accessibilityLabel={loading ? loadingLabel.replace('…', '') : label}
      accessibilityState={{ disabled: loading, busy: loading }}
      style={({ pressed }) => [
        styles.button,
        tablet && styles.buttonTablet,
        loading && (tablet ? styles.buttonLoadingTablet : styles.buttonLoading),
        pressed && !loading && styles.buttonPressed,
      ]}
    >
      {loading && <Spinner />}
      <Text style={styles.buttonText} maxFontSizeMultiplier={1.15} numberOfLines={1}>
        {loading ? loadingLabel : label}
      </Text>
    </Pressable>
  )
}

// ---------- Estilos ----------

const styles = StyleSheet.create({
  fieldBlock: { gap: 6 },
  label: { fontFamily: F.extrabold, fontSize: 13, lineHeight: 18, color: C.ink },
  labelTablet: { fontSize: 14, lineHeight: 20 },
  hint: { fontFamily: F.semibold, fontSize: 12.5, lineHeight: 17, color: C.muted, marginTop: -1 },
  hintError: { color: C.errorText },
  field: {
    minHeight: 54,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: C.fieldBorder,
    backgroundColor: C.fieldBg,
    flexDirection: 'row',
    alignItems: 'center',
  },
  fieldTablet: { minHeight: 58, borderRadius: 20 },
  fieldFocus: {
    borderColor: C.orange,
    backgroundColor: C.white,
    // Halo de 4 dp del diseño.
    boxShadow: `0 0 0 4px ${Colors.primary}29`,
  },
  fieldError: { borderColor: C.errorBorder, backgroundColor: C.errorFieldBg },
  fieldDisabled: { opacity: 0.6 },
  icon: { position: 'absolute', left: 16 },
  iconTablet: { left: 18 },
  input: {
    flex: 1,
    alignSelf: 'stretch',
    paddingLeft: 48,
    paddingRight: 14,
    paddingVertical: 12,
    fontFamily: F.bold,
    fontSize: 16,
    color: C.ink,
  },
  inputTablet: { paddingLeft: 52, fontSize: 17 },
  inputWithEye: { paddingRight: 52 },
  eye: {
    position: 'absolute',
    right: 4,
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyePressed: { backgroundColor: Colors.primary + '14' },
  alert: {
    minHeight: 38,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1.5,
    borderColor: C.alertBorder,
    borderRadius: 14,
    backgroundColor: C.alertBg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  alertText: { flex: 1, fontFamily: F.extrabold, fontSize: 13.5, lineHeight: 18, color: C.errorText },
  button: {
    height: 58,
    borderRadius: 999,
    backgroundColor: C.orange,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingBottom: 4,
    boxShadow: `0 10px 22px ${Colors.primary}47, inset 0 -5px 0 ${C.orangePressedShadow}`,
  },
  buttonTablet: {
    height: 62,
    paddingBottom: 5,
    boxShadow: `0 12px 24px ${Colors.primary}47, inset 0 -6px 0 ${C.orangePressedShadow}`,
  },
  buttonLoading: { boxShadow: `0 6px 14px ${Colors.primary}38, inset 0 -5px 0 ${C.orangePressedShadow}` },
  buttonLoadingTablet: { boxShadow: `0 6px 14px ${Colors.primary}38, inset 0 -6px 0 ${C.orangePressedShadow}` },
  buttonPressed: { transform: [{ translateY: 2 }] },
  // Blanco sobre naranja solo a 24 sp en negrita (contraste 3.4:1).
  buttonText: { fontFamily: F.extrabold, fontSize: 24, lineHeight: 28, color: C.white },
})
