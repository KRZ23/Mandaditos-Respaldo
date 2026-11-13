import React, { forwardRef, type ReactNode } from 'react'
import { useCampoVisible, useTecladoAndroid } from '../../../hooks/useTecladoAndroid'
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path, SvgXml } from 'react-native-svg'
import { MAP_PHONE_XML } from './mapXml'
import { BottomWaves, useAlturaOlas } from './BottomWaves'
import { useBottomSpace } from '../../../hooks/useBottomSpace'
import { MAX_SCALE } from './LoginForm'
import { LOGIN_COLORS as C, LOGIN_FONTS as F } from './loginTheme'
import { Colors } from '../../../theme/colors'

// ============================================================
// Marco de las pantallas de cuenta (2026-11-09)
// ============================================================
// Crear cuenta y recuperar contraseña comparten el lenguaje del login
// (docs/login_handoff): el mismo mapa arriba —quieto y más bajo—, una hoja
// blanca con el título, y las olas al pie. Una sola copia para las tres.

const PHONE_MAX = 480
/** Alto del mapa de cabecera, en el lienzo del mapa (402 × 330). */
const HEADER_H = 150

interface Props {
  title: string
  subtitle?: string
  /** Botón redondo arriba a la izquierda. Sin él, no se muestra. */
  onBack?: () => void
  backLabel?: string
  children: ReactNode
}

export const AuthSheetLayout = forwardRef<ScrollView, Props>(
  ({ title, subtitle, onBack, backLabel = 'Volver', children }, ref) => {
    const { width, height } = useWindowDimensions()
    const insets = useSafeAreaInsets()
    const cw = Math.min(width, PHONE_MAX)
    const s = cw / 402
    const olasH = useAlturaOlas(cw)
    const { scroll } = useBottomSpace()
    // Android de borde a borde: el teclado no achica la ventana (ver el hook).
    const teclado = useTecladoAndroid()
    const campo = useCampoVisible()

    return (
      <View style={[styles.root, width > PHONE_MAX && styles.wideRoot]}>
        <KeyboardAvoidingView style={[styles.flex, { paddingBottom: teclado }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            ref={(n) => {
              campo.ref.current = n
              if (typeof ref === 'function') ref(n)
              else if (ref) ref.current = n
            }}
            onScroll={campo.onScroll}
            scrollEventThrottle={16}
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            bounces={false}
            showsVerticalScrollIndicator={false}
          >
            <View style={[styles.column, { width: cw, minHeight: height }]}>
              <View
                style={{ height: HEADER_H * s, overflow: 'hidden' }}
                importantForAccessibility="no-hide-descendants"
                accessibilityElementsHidden
              >
                <SvgXml xml={MAP_PHONE_XML} width={cw} height={330 * s} />
              </View>
              {onBack && (
                <Pressable
                  onPress={onBack}
                  accessibilityRole="button"
                  accessibilityLabel={backLabel}
                  style={({ pressed }) => [styles.back, { top: insets.top + 8 }, pressed && styles.backPressed]}
                >
                  <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={C.ink} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
                    <Path d="M15 5l-7 7 7 7" />
                  </Svg>
                </Pressable>
              )}

              {/* Lo último que se lee queda sobre las olas y sobre la barra del
                  sistema (con los tres botones de Android mide 48 dp). */}
              <View style={[styles.sheet, { marginTop: -30 * s, paddingBottom: Math.max(olasH + 16, scroll) }]}>
                <View style={styles.body}>
                  <View style={styles.heading}>
                    <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={MAX_SCALE}>
                      {title}
                    </Text>
                    {subtitle ? (
                      <Text style={styles.subtitle} maxFontSizeMultiplier={MAX_SCALE}>
                        {subtitle}
                      </Text>
                    ) : null}
                  </View>
                  {children}
                </View>

                <BottomWaves width={cw} />
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    )
  },
)

/** "¿Ya tienes cuenta? Inicia sesión" y parecidos: texto gris + enlace naranja. */
export const AuthFooterLink = ({ text, link, onPress }: { text?: string; link: string; onPress: () => void }) => (
  <View style={styles.footerRow}>
    {text ? (
      <Text style={styles.muted} maxFontSizeMultiplier={MAX_SCALE}>
        {text}
      </Text>
    ) : null}
    <Pressable onPress={onPress} accessibilityRole="link" style={styles.linkTouch}>
      <Text style={styles.link} maxFontSizeMultiplier={MAX_SCALE}>
        {link}
      </Text>
    </Pressable>
  </View>
)

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1, backgroundColor: C.white },
  wideRoot: { backgroundColor: C.cream },
  scroll: { flexGrow: 1, alignItems: 'center' },
  column: { backgroundColor: C.white },
  back: {
    position: 'absolute',
    left: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: C.white,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: `0 4px 12px ${Colors.textPrimary}1F`,
  },
  backPressed: { transform: [{ scale: 0.96 }] },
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
  body: { gap: 14 },
  heading: { gap: 2 },
  title: { fontFamily: F.title, fontSize: 30, lineHeight: 34, color: C.ink },
  subtitle: { fontFamily: F.semibold, fontSize: 15, lineHeight: 20, color: C.muted },
  footerRow: { minHeight: 44, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap', gap: 4 },
  linkTouch: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 },
  link: { fontFamily: F.extrabold, fontSize: 15, color: C.link },
  muted: { fontFamily: F.semibold, fontSize: 15, color: C.muted },
})
