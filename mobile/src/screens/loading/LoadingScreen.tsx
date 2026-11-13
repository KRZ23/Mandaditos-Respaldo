// Pantalla de carga de Mandaditos (docs/carga_handoff/SPEC.md): una calle que
// baja sin parar mientras el repartidor avanza hacia arriba.
//
// Solo dibuja. Qué se carga y cuándo termina lo decide `PostAuthLoadingScreen`
// con el orquestador; esta pantalla recibe el estado (`normal` o `slow`) y el
// botón "Reintentar".
//
// Movimiento: un solo reloj (`useFrameCallback`) en el hilo de UI que acumula
// fases en shared values; cada capa lee de ahí con `useAnimatedStyle` y las
// funciones puras de `loadingMotion`. Ningún `setState` por frame.

import React, { useEffect, useMemo } from 'react'
import {
  AccessibilityInfo,
  AppState,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native'
import Animated, {
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated'
import Svg, { Defs, LinearGradient, Path, Rect, Stop, SvgXml } from 'react-native-svg'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Colors } from '../../theme/colors'
import {
  LOADING_GEOMETRY,
  LOADING_PHRASES,
  LOADING_TEXT,
  LOADING_TIMING,
  PHONE_MAX_CONTENT_WIDTH,
  TABLET_MIN_WIDTH,
  type LoadingMode,
} from './loadingConfig'
import { dotAt, mod, phraseAt, streakAt, swayAt, STATIC_POSE } from './loadingMotion'
import { WAVES_PHONE_XML, WAVES_TABLET_XML } from './loadingArt'

const TILE_PHONE = require('../../../assets/loading/street_tile_phone.png')
const TILE_TABLET = require('../../../assets/loading/street_tile_tablet.png')
const RIDER = require('../../../assets/loading/rider_top.png')
const LOGO = require('../../../assets/loading/logo_mandaditos.png')
/** Proporción del logo (782 × 993). */
const LOGO_RATIO = 993 / 782

/** Las imágenes que tienen que estar decodificadas antes de mostrar la pantalla. */
export const LOADING_IMAGES = [TILE_PHONE, TILE_TABLET, RIDER, LOGO]

const FONTS = {
  title: 'Baloo2_800ExtraBold',
  semibold: 'Nunito_600SemiBold',
  extrabold: 'Nunito_800ExtraBold',
} as const

interface Props {
  mode: LoadingMode
  onRetry: () => void
}

export function LoadingScreen({ mode, onRetry }: Props) {
  const { width, height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const reduceMotion = useReducedMotion()

  const device = width >= TABLET_MIN_WIDTH ? 'tablet' : 'phone'
  const g = LOADING_GEOMETRY[device]
  const slow = mode === 'slow'

  // Fondo: escala "cover" (SPEC §4). En teléfono manda el ancho; en tablet, lo
  // que haga falta para cubrir. La calle central queda siempre al centro.
  const scale = device === 'phone' ? width / g.refWidth : Math.max(width / g.refWidth, height / g.refHeight)
  const tileW = g.tileWidth * scale
  const tileH = g.tileHeight * scale
  const tileCount = Math.ceil(height / tileH) + 2
  // Primer plano: tamaños en dp de la referencia, posiciones proporcionales al
  // alto (nada se encima en pantallas bajas o altas).
  const sy = height / g.refHeight
  const contentWidth = device === 'phone' ? Math.min(width, width >= 600 ? PHONE_MAX_CONTENT_WIDTH : width) : width
  const contentLeft = (width - contentWidth) / 2

  // ── Reloj ────────────────────────────────────────────────────────────────
  const t = useSharedValue(0)
  const road = useSharedValue(0)
  const sway = useSharedValue(0)
  const streak = useSharedValue(0)
  const slowSV = useSharedValue(slow ? 1 : 0)
  const tileHSV = useSharedValue(tileH)

  useEffect(() => {
    slowSV.value = slow ? 1 : 0
  }, [slow, slowSV])
  useEffect(() => {
    tileHSV.value = tileH
  }, [tileH, tileHSV])

  const timing = LOADING_TIMING
  const frame = useFrameCallback((info) => {
    'worklet'
    // Al volver de segundo plano el primer frame trae un salto enorme: se tope.
    const dt = Math.min((info.timeSincePreviousFrame ?? 0) / 1000, 0.1)
    const isSlow = slowSV.value === 1
    const roadSeconds = isSlow ? timing.roadSeconds.slow : timing.roadSeconds.normal
    t.value = t.value + dt
    road.value = mod(road.value + (dt * tileHSV.value) / roadSeconds, tileHSV.value)
    sway.value = mod(sway.value + dt / (isSlow ? timing.swayPeriod.slow : timing.swayPeriod.normal), 1)
    streak.value = streak.value + dt * (isSlow ? 0.5 : 1)
  }, false)

  // Pausa en segundo plano; quieto del todo con "reducir movimiento".
  useEffect(() => {
    const animar = (estado: string) => frame.setActive(!reduceMotion && estado === 'active')
    animar(AppState.currentState)
    const sub = AppState.addEventListener('change', animar)
    return () => {
      sub.remove()
      frame.setActive(false)
    }
  }, [frame, reduceMotion])

  // El lector de pantalla anuncia el estado al entrar y al pasar a "lento".
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(
      slow ? `${LOADING_TEXT.slowTitle}. ${LOADING_TEXT.slowBody}` : LOADING_TEXT.title,
    )
  }, [slow])

  // ── Capas animadas ───────────────────────────────────────────────────────
  const roadStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: reduceMotion ? STATIC_POSE.road : road.value }],
  }))

  const amplitude = g.rider.sway
  const riderStyle = useAnimatedStyle(() => {
    const s = reduceMotion ? STATIC_POSE.sway : swayAt(sway.value, amplitude, timing.swayTiltDeg)
    return { transform: [{ translateX: s.x }, { rotate: `${s.rotate}deg` }] }
  })

  const streakGeom = g.streak
  const s0 = useStreakStyle(streak, 0, streakGeom.from, streakGeom.to, reduceMotion)
  const s1 = useStreakStyle(streak, 1, streakGeom.from, streakGeom.to, reduceMotion)
  const s2 = useStreakStyle(streak, 2, streakGeom.from, streakGeom.to, reduceMotion)
  const d0 = useDotStyle(t, 0, reduceMotion)
  const d1 = useDotStyle(t, 1, reduceMotion)
  const d2 = useDotStyle(t, 2, reduceMotion)
  const p0 = usePhraseStyle(t, 0, reduceMotion)
  const p1 = usePhraseStyle(t, 1, reduceMotion)
  const p2 = usePhraseStyle(t, 2, reduceMotion)
  const streakStyles = [s0, s1, s2]
  const dotStyles = [d0, d1, d2]
  const phraseStyles = [p0, p1, p2]

  const tiles = useMemo(() => Array.from({ length: tileCount }, (_, i) => i), [tileCount])

  // Posiciones verticales del primer plano.
  const logoW = g.logo.width
  const logoTop = Math.max(g.logo.top * sy, insets.top + 8)
  const riderTop = g.rider.top * sy
  const fadeTopH = g.fadeTop.height * sy
  const fade = slow ? g.fadeBottom.slow : g.fadeBottom.normal
  const fadeBottomTop = fade.top * sy
  const textTop = (slow ? g.slow.top : g.title.top) * sy
  const dotsTop = g.dots.top * sy

  return (
    <View style={styles.root}>
      {/* Decorado: fuera del árbol de accesibilidad. */}
      <View
        style={StyleSheet.absoluteFill}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
      >
        <Animated.View style={[styles.road, { top: -tileH, left: (width - tileW) / 2, width: tileW }, roadStyle]}>
          {tiles.map((i) => (
            <Image
              key={i}
              source={device === 'phone' ? TILE_PHONE : TILE_TABLET}
              style={{ width: tileW, height: tileH }}
              fadeDuration={0}
            />
          ))}
        </Animated.View>

        <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id="fadeTop" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={Colors.white} stopOpacity={1} />
              <Stop offset="0.55" stopColor={Colors.white} stopOpacity={0.96} />
              <Stop offset="1" stopColor={Colors.white} stopOpacity={0} />
            </LinearGradient>
            <LinearGradient id="fadeBottom" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={Colors.white} stopOpacity={0} />
              <Stop offset={fade.solidAt} stopColor={Colors.white} stopOpacity={1} />
              <Stop offset="1" stopColor={Colors.white} stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={width} height={fadeTopH} fill="url(#fadeTop)" />
          <Rect x={0} y={fadeBottomTop} width={width} height={height - fadeBottomTop} fill="url(#fadeBottom)" />
        </Svg>

        <Image
          source={LOGO}
          style={{ position: 'absolute', top: logoTop, left: (width - logoW) / 2, width: logoW, height: logoW * LOGO_RATIO }}
          fadeDuration={0}
        />

        <Animated.View
          style={[
            styles.rider,
            { top: riderTop, left: (width - g.rider.width) / 2, width: g.rider.width, height: g.rider.height },
            riderStyle,
          ]}
        >
          {streakStyles.map((style, i) => (
            <Animated.View
              key={i}
              style={[
                styles.streak,
                {
                  left: streakGeom.xs[i],
                  top: streakGeom.top,
                  width: streakGeom.width,
                  height: streakGeom.height,
                  borderRadius: streakGeom.width / 2 + 0.5,
                },
                style,
              ]}
            />
          ))}
          <Image source={RIDER} style={{ width: g.rider.width, height: g.rider.height }} fadeDuration={0} />
        </Animated.View>

        <SvgXml
          xml={device === 'phone' ? WAVES_PHONE_XML : WAVES_TABLET_XML}
          width={width}
          height={g.waves.height}
          style={styles.waves}
        />
      </View>

      {/* Texto: lo único que lee el lector de pantalla. */}
      {slow ? (
        <View
          style={[styles.slowBlock, { top: textTop, left: contentLeft + (contentWidth - g.slow.width) / 2, width: g.slow.width, gap: g.slow.gap }]}
          accessibilityLiveRegion="polite"
        >
          <Text
            style={[styles.title, { fontSize: g.slow.titleSize, lineHeight: g.slow.titleLine }]}
            accessibilityRole="header"
          >
            {LOADING_TEXT.slowTitleLines}
          </Text>
          <Text style={[styles.phrase, { fontSize: g.phrase.size, lineHeight: g.phrase.line }]}>
            {LOADING_TEXT.slowBodyLines}
          </Text>
          <RetryButton onPress={onRetry} />
        </View>
      ) : (
        <>
          <View
            style={[styles.textBlock, { top: textTop, left: contentLeft, width: contentWidth, gap: g.title.gap }]}
            accessibilityLiveRegion="polite"
            accessible
            accessibilityLabel={LOADING_TEXT.title}
            accessibilityRole="progressbar"
            accessibilityState={{ busy: true }}
          >
            <Text style={[styles.title, { fontSize: g.title.size, lineHeight: g.title.line }]}>{LOADING_TEXT.title}</Text>
            {/* Las frases son decorativas: no se anuncia cada una. */}
            <View style={{ width: contentWidth, height: g.phrase.line }} importantForAccessibility="no-hide-descendants">
              {LOADING_PHRASES.map((frase, i) => (
                <Animated.Text
                  key={frase}
                  style={[styles.phrase, styles.phraseLayer, { fontSize: g.phrase.size, lineHeight: g.phrase.line }, phraseStyles[i]]}
                  numberOfLines={1}
                >
                  {frase}
                </Animated.Text>
              ))}
            </View>
          </View>

          <View
            style={[styles.dots, { top: dotsTop, gap: g.dots.gap }]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {dotStyles.map((style, i) => (
              <Animated.View
                key={i}
                style={[{ width: g.dots.size, height: g.dots.size, borderRadius: g.dots.size / 2 }, styles.dot, style]}
              />
            ))}
          </View>
        </>
      )}
    </View>
  )
}

// ── Piezas ────────────────────────────────────────────────────────────────

type SV = { value: number }

function useStreakStyle(phase: SV, index: number, from: number, to: number, reduceMotion: boolean) {
  return useAnimatedStyle(() => {
    if (reduceMotion) return { opacity: STATIC_POSE.streakOpacity, transform: [{ translateY: 0 }] }
    const s = streakAt(
      phase.value,
      LOADING_TIMING.streakDelays.normal[index],
      LOADING_TIMING.streakPeriod.normal,
      from,
      to,
    )
    return { opacity: s.opacity, transform: [{ translateY: s.y }] }
  })
}

function useDotStyle(t: SV, index: number, reduceMotion: boolean) {
  return useAnimatedStyle(() => {
    const d = reduceMotion ? STATIC_POSE.dot : dotAt(t.value, LOADING_TIMING.dotDelays[index], LOADING_TIMING.dotPeriod)
    return { opacity: d.opacity, transform: [{ scale: d.scale }] }
  })
}

function usePhraseStyle(t: SV, index: number, reduceMotion: boolean) {
  return useAnimatedStyle(() => {
    // Sin movimiento se queda la primera frase, fija.
    if (reduceMotion) return { opacity: index === 0 ? 1 : 0, transform: [{ translateY: 0 }] }
    const p = phraseAt(t.value, index, LOADING_TIMING.phraseStep, LOADING_TIMING.phraseCycle)
    return { opacity: p.opacity, transform: [{ translateY: p.y }] }
  })
}

function RetryButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={LOADING_TEXT.retry}
      style={({ pressed }) => [styles.retry, pressed && styles.retryPressed]}
    >
      <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
        <Path d="M20 12a8 8 0 1 1-2.6-5.9" stroke={Colors.primaryText} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M20 4v5h-5" stroke={Colors.primaryText} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
      <Text style={styles.retryText}>{LOADING_TEXT.retry}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.white, overflow: 'hidden' },
  road: { position: 'absolute' },
  rider: {
    position: 'absolute',
    // La sombra sigue la silueta del PNG en iOS. En Android `elevation` no
    // sabe de transparencias y dibujaría un rectángulo: allí va sin sombra.
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 4,
  },
  streak: { position: 'absolute', backgroundColor: Colors.primary },
  waves: { position: 'absolute', left: 0, bottom: 0 },
  textBlock: { position: 'absolute', alignItems: 'center' },
  slowBlock: { position: 'absolute', alignItems: 'center' },
  title: { fontFamily: FONTS.title, color: Colors.textPrimary, textAlign: 'center' },
  phrase: { fontFamily: FONTS.semibold, color: Colors.textSecondary, textAlign: 'center' },
  phraseLayer: { position: 'absolute', left: 0, right: 0, top: 0 },
  dots: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center' },
  dot: { backgroundColor: Colors.primary },
  retry: {
    marginTop: 6,
    width: 224,
    height: 54,
    borderRadius: 27,
    borderWidth: 2,
    borderColor: Colors.primary,
    backgroundColor: Colors.white,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  retryPressed: { backgroundColor: Colors.background },
  retryText: { fontFamily: FONTS.extrabold, fontSize: 20, lineHeight: 24, color: Colors.primaryText },
})
