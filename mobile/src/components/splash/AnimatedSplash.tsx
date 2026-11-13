import React, { memo, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import * as Device from 'expo-device'
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Defs, Ellipse, G, LinearGradient, Path, Rect, Circle, Stop } from 'react-native-svg'
import {
  CANVAS_H,
  LOGO_D,
  MAP,
  MAP_BOUNDS,
  PIN_SCALE,
  PINS,
  ROUTE,
  ROUTE_D,
  SEA_D,
  SPLASH_COLORS as C,
  TAG_D,
  WAVES_D,
  buildTimeline,
  cameraMatrix,
  clamp01,
  easeOutBack,
  sampleAt,
  smooth,
  viewportFor,
  type Timeline,
  type Viewport,
} from './splashGeometry'

// ============================================================
// Splash animado de arranque
// ============================================================
// Referencia exacta: `docs/splash/splash_mandaditos.html`. Una moto sube por la
// avenida marcando la ruta, la cámara se acerca cuando toma la recta final y,
// un instante después de que sale, aparece el logo.
//
// Se monta ENCIMA de la app, no en lugar de ella: el navegador y la sesión
// arrancan debajo al mismo tiempo, así que el splash no retrasa nada. Se va
// con un fundido de 500 ms cuando terminaron la animación Y la app.
//
// Por qué cada pieza es como es:
// - Todo corre en el hilo de UI (Reanimated): el de JS está ocupado al
//   arrancar y la moto tartamudearía.
// - La cámara es una matriz DENTRO del SVG, no un `transform` sobre la vista:
//   escalar la vista escalaría un bitmap, y a 7.5× se pixela.
// - Las transformaciones animadas van por `matrix`, que es la prop nativa de
//   react-native-svg; la prop `transform` solo se traduce en el render de JS.
//   El `transform` estático que acompaña a cada una es solo el primer frame.

const AnimatedG = Animated.createAnimatedComponent(G)
const AnimatedPath = Animated.createAnimatedComponent(Path)
const AnimatedRect = Animated.createAnimatedComponent(Rect)
const AnimatedEllipse = Animated.createAnimatedComponent(Ellipse)

// `matrix` es la prop NATIVA de los grupos de react-native-svg y no figura en
// sus tipos de JS (que solo conocen `transform`). Es la que hay que tocar
// desde el hilo de UI.
type MatrixProps = { matrix: number[]; opacity?: number }
const asGProps = (p: MatrixProps) => {
  'worklet'
  return p as unknown as { opacity?: number }
}

const LOGO = require('../../../assets/splash/logo_mandaditos.png')
const LOGO_BOX = { x: 120, y: 312, w: 190, h: 241.4 } // en el lienzo
const TAG_BASELINE_1 = 596
const TAG_SIZE = 17
const TAG_LINE = 24
const FADE_MS = 500
// Si la sesión todavía no volvió cuando terminó la animación, se queda en el
// último cuadro (logo y frase) y, pasado este margen, asoma un indicador.
const SLOW_HINT_MS = 1500

// El trazo naranja se dibuja con dasharray [L, L] y un offset que va de L a 0:
// es lo mismo que el `s L+20` de la referencia, pero el offset es un Float y
// se puede animar en nativo.
const DASH = [ROUTE.length + 20, ROUTE.length + 20]

// La referencia usa un solo feGaussianBlur para el resplandor. En un teléfono,
// desenfocar en cada frame un trazo que con el zoom ocupa media pantalla es lo
// más caro de toda la escena; tres trazos anchos y tenues dan el mismo halo.
//
// 2026-11-13: en Android, uno solo. Ahí react-native-svg redibuja la escena
// entera en cada cuadro del zoom, y tres trazos anchos con dasharray animado
// eran buena parte del costo. iOS conserva los tres.
const ES_ANDROID = Platform.OS === 'android'
const GLOW_LAYERS = ES_ANDROID
  ? [{ width: 30, opacity: 0.14 }]
  : [
      { width: 46, opacity: 0.07 },
      { width: 34, opacity: 0.09 },
      { width: 22, opacity: 0.12 },
    ]

/**
 * Teléfonos con poca memoria: el splash pasa a la versión liviana (logo y
 * frase con un fundido), la misma de "reducir movimiento". Por debajo de 3 GB
 * el arranque de la app y la animación pelean por la CPU y la escena se traba.
 */
const MEMORIA_LIVIANA = 3 * 1024 ** 3
const GAMA_BAJA = ES_ANDROID && Device.totalMemory != null && Device.totalMemory < MEMORIA_LIVIANA

// ---------- Piezas animadas ----------

type T = SharedValue<number>

function useTrailProps(t: T, zt0: number) {
  return useAnimatedProps(() => {
    const st = sampleAt(ROUTE, zt0, t.value)
    return { strokeDashoffset: DASH[0] - st.s }
  })
}

const TrailPath = ({ t, zt0, width, opacity }: { t: T; zt0: number; width: number; opacity: number }) => {
  const animatedProps = useTrailProps(t, zt0)
  return (
    <AnimatedPath
      d={ROUTE_D}
      fill="none"
      stroke={C.orange}
      strokeOpacity={opacity}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray={DASH}
      strokeDashoffset={DASH[0]}
      animatedProps={animatedProps}
    />
  )
}

const Pin = ({ t, x, y, start }: { t: T; x: number; y: number; start: number }) => {
  const groupProps = useAnimatedProps(() => {
    const s = clamp01((t.value - start) / 0.4)
    // Una matriz de escala 0 no es invertible; con opacidad 0 da lo mismo.
    const sc = s <= 0 ? 0.0001 : Math.max(0.0001, easeOutBack(s) * PIN_SCALE)
    return asGProps({ matrix: [sc, 0, 0, sc, x, y], opacity: clamp01(s * 3) })
  })
  const ringProps = useAnimatedProps(() => {
    const s = clamp01((t.value - start) / 0.4)
    const u2 = clamp01((t.value - start - 0.15) / 0.9)
    const rr = 8 + 30 * u2
    return { rx: rr, ry: rr * 0.45, opacity: s > 0 ? 0.55 * (1 - u2) : 0 }
  })
  return (
    <AnimatedG transform={`translate(${x} ${y}) scale(0.0001)`} opacity={0} animatedProps={groupProps}>
      <AnimatedEllipse
        cx={0}
        cy={0}
        rx={8}
        ry={3.6}
        stroke={C.orange}
        strokeWidth={2}
        fill="none"
        opacity={0}
        animatedProps={ringProps}
      />
      <Ellipse cx={1.5} cy={1} rx={6} ry={2.4} fill={C.navy} fillOpacity={0.2} />
      <Path d="M0 0 C-3 -6 -9 -11 -9 -17 A9 9 0 1 1 9 -17 C9 -11 3 -6 0 0Z" fill={C.orange} />
      <Circle cx={0} cy={-17} r={3.6} fill={C.white} />
    </AnimatedG>
  )
}

const SPEED_LINES = [
  { x: -17, y: 62, base: 26 },
  { x: -2.5, y: 66, base: 42 },
  { x: 12, y: 62, base: 20 },
]

const SpeedLine = ({ t, zt0, x, y, base }: { t: T; zt0: number; x: number; y: number; base: number }) => {
  const animatedProps = useAnimatedProps(() => {
    const v = sampleAt(ROUTE, zt0, t.value).v
    return { height: base * Math.pow(v, 1.2), opacity: 0.95 * v }
  })
  return <AnimatedRect x={x} y={y} width={5} height={0} rx={2.5} fill={C.orange} opacity={0} animatedProps={animatedProps} />
}

/** La moto vista desde arriba, mirando hacia arriba. Vector: no se pixela con el zoom. */
const RiderSprite = memo(() => (
  <G>
    {/* Sombra: la referencia la desenfoca; dos elipses tenues bastan. */}
    <Ellipse cx={4} cy={2} rx={24} ry={56} fill={C.navy} opacity={0.07} />
    <Ellipse cx={4} cy={2} rx={19} ry={50} fill={C.navy} opacity={0.1} />
    <Rect x={-4.5} y={35} width={9} height={23} rx={4.5} fill="#22212c" />
    <Rect x={-4} y={-57} width={8} height={21} rx={4} fill="#22212c" />
    <Path d="M-6.5 -38 Q0 -46 6.5 -38 L8 -28 L-8 -28 Z" fill="#2b2a7a" />
    <Path
      d="M-9 -34 L9 -34 L13 -14 L15 8 Q17.5 26 14.5 46 Q0 49 -14.5 46 Q-17.5 26 -15 8 L-13 -14 Z"
      fill={C.navy}
      stroke="#100f3a"
      strokeWidth={0.8}
      strokeLinejoin="round"
    />
    <Rect x={-1.4} y={-31} width={2.8} height={18} rx={1.4} fill="#FFF5F0" opacity={0.55} />
    <Rect x={-22} y={0} width={8.5} height={24} rx={4.2} fill="#2f2e86" />
    <Rect x={13.5} y={0} width={8.5} height={24} rx={4.2} fill="#2f2e86" />
    <Path d="M-25 -25 H25" stroke="#1b1a24" strokeWidth={4} strokeLinecap="round" fill="none" />
    <Path d="M-19 -26 L-22 -35 M19 -26 L22 -35" stroke="#1b1a24" strokeWidth={1.6} strokeLinecap="round" fill="none" />
    <Ellipse cx={-22.5} cy={-37} rx={3.2} ry={2.2} fill="#2d2c3b" transform="rotate(-18 -22.5 -37)" />
    <Ellipse cx={22.5} cy={-37} rx={3.2} ry={2.2} fill="#2d2c3b" transform="rotate(18 22.5 -37)" />
    <Path d="M-12 -1 Q-20 -10 -22 -24" stroke="#F7941D" strokeWidth={7} strokeLinecap="round" fill="none" />
    <Path d="M12 -1 Q20 -10 22 -24" stroke="#F7941D" strokeWidth={7} strokeLinecap="round" fill="none" />
    <Ellipse cx={0} cy={5} rx={15} ry={11} fill="#F7941D" />
    <Rect x={-14} y={11} width={28} height={30} rx={4.5} fill={C.orange} stroke="#B83A0E" strokeWidth={1} />
    <Rect x={-12.6} y={12.4} width={25.2} height={27.2} rx={3.4} fill="none" stroke="#1b1a24" strokeWidth={1.1} opacity={0.9} />
    <Rect x={-6} y={13.2} width={12} height={3} rx={1.5} fill="#1b1a24" />
    <Rect x={-12} y={18} width={24} height={2.8} fill="#D9DADF" />
    <Path d="M0 37.5 C-2.2 34 -5.5 31 -5.5 28 A5.5 5.5 0 1 1 5.5 28 C5.5 31 2.2 34 0 37.5Z" fill="#fff" />
    <Circle cx={0} cy={28} r={2.1} fill={C.orange} />
    <Circle cx={0} cy={-8} r={8.6} fill={C.orange} stroke="#B83A0E" strokeWidth={0.8} />
    <Rect x={-1.3} y={-16.4} width={2.6} height={16.8} rx={1.3} fill={C.navy} />
    <Path d="M-5.6 -12.5 Q-2 -15.6 1.5 -15" stroke="#fff" strokeWidth={1.6} strokeLinecap="round" fill="none" opacity={0.75} />
    <Circle cx={-22} cy={-25} r={3.3} fill="#1b1a24" />
    <Circle cx={22} cy={-25} r={3.3} fill="#1b1a24" />
  </G>
))

const Rider = ({ t, zt0 }: { t: T; zt0: number }) => {
  const animatedProps = useAnimatedProps(() => {
    const st = sampleAt(ROUTE, zt0, t.value)
    const c = Math.cos(st.angle)
    const s = Math.sin(st.angle)
    return asGProps({ matrix: [c, s, -s, c, st.x, st.y] })
  })
  return (
    <AnimatedG transform={`translate(${ROUTE.xs[0]} ${ROUTE.ys[0]})`} animatedProps={animatedProps}>
      {SPEED_LINES.map((l, i) => (
        <SpeedLine key={i} t={t} zt0={zt0} {...l} />
      ))}
      <RiderSprite />
    </AnimatedG>
  )
}

/** Mapa, mar y avenida: estático. Lo único que cambia es la opacidad del grupo. */
const World = memo(({ t }: { t: T }) => {
  const animatedProps = useAnimatedProps(() => ({ opacity: clamp01(t.value / 0.45) }))
  return (
    <AnimatedG opacity={0} animatedProps={animatedProps}>
      <Rect x={MAP_BOUNDS.x} y={MAP_BOUNDS.y} width={MAP_BOUNDS.w} height={MAP_BOUNDS.h} fill={C.white} />
      <Path d={MAP.b1} fill={C.b1} />
      <Path d={MAP.b2} fill={C.b2} />
      <Path d={MAP.b3} fill={C.b3} />
      <Path d={MAP.park} fill={C.park} />
      <Path d={MAP.tree} fill={C.tree} />
      {/* `paint-order: stroke` no existe en react-native-svg: el borde de arena
          va primero y el relleno encima, que es lo mismo. */}
      <Path d={SEA_D} fill="none" stroke={C.sand} strokeWidth={9} strokeLinejoin="round" />
      <Path d={SEA_D} fill={C.sea} />
      {WAVES_D.map((d) => (
        <Path key={d} d={d} fill="none" stroke={C.white} strokeOpacity={0.75} strokeWidth={2} strokeLinecap="round" />
      ))}
      <Path d={ROUTE_D} fill="none" stroke={C.edge} strokeWidth={68} strokeLinecap="round" strokeLinejoin="round" />
      <Path d={ROUTE_D} fill="none" stroke={C.white} strokeWidth={60} strokeLinecap="round" strokeLinejoin="round" />
      {/* La línea punteada del centro: en Android es de lo más caro de redibujar
          con el zoom, y a esa velocidad casi no se ve. */}
      {!ES_ANDROID && (
        <Path d={ROUTE_D} fill="none" stroke={C.dash} strokeWidth={2.2} strokeDasharray={[12, 12]} />
      )}
    </AnimatedG>
  )
})

/**
 * La escena SVG. Memoizada a propósito: un render de JS no debe volver a pasar
 * por estos nodos mientras Reanimated los mueve desde el hilo de UI.
 */
const Scene = memo(
  ({ t, vp, tl, width, height }: { t: T; vp: Viewport; tl: Timeline; width: number; height: number }) => {
    const camProps = useAnimatedProps(() => {
      const st = sampleAt(ROUTE, tl.zt0, t.value)
      return asGProps({ matrix: cameraMatrix(st.k, st.fy) })
    })
    const veilProps = useAnimatedProps(() => ({
      opacity: sampleAt(ROUTE, tl.zt0, t.value).wash,
    }))
    // Degradados: en coordenadas de pantalla, fuera de la cámara.
    const bottomH = CANVAS_H * 0.28 * vp.scale
    const topH = 110 * vp.scale

    return (
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id="splashBottom" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={C.white} stopOpacity={0} />
            <Stop offset="1" stopColor={C.cream} stopOpacity={0.92} />
          </LinearGradient>
          <LinearGradient id="splashTop" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={C.white} stopOpacity={0.9} />
            <Stop offset="1" stopColor={C.white} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <G transform={`translate(${vp.ox} ${vp.oy}) scale(${vp.scale})`}>
          <AnimatedG transform="translate(0 0)" animatedProps={camProps}>
            <World t={t} />
            {GLOW_LAYERS.map((g) => (
              <TrailPath key={g.width} t={t} zt0={tl.zt0} width={g.width} opacity={g.opacity} />
            ))}
            <TrailPath t={t} zt0={tl.zt0} width={7} opacity={1} />
            {PINS.map((p) => (
              <Pin key={`${p.x}-${p.y}`} t={t} x={p.x} y={p.y} start={p.t} />
            ))}
            {/* El velo blanco: dentro de la cámara y debajo de la moto. */}
            <AnimatedRect x={-2500} y={-3500} width={5430} height={8000} fill={C.white} opacity={0} animatedProps={veilProps} />
            <Rider t={t} zt0={tl.zt0} />
          </AnimatedG>
        </G>
        <Rect x={0} y={height - bottomH} width={width} height={bottomH} fill="url(#splashBottom)" />
        <Rect x={0} y={0} width={width} height={topH} fill="url(#splashTop)" />
      </Svg>
    )
  },
)

// ---------- Componente principal ----------

interface Props {
  /** La app terminó de inicializarse (sesión restaurada). */
  ready: boolean
  /** Se llamó cuando el splash ya pintó: es el momento de soltar el splash nativo. */
  onShown?: () => void
  /** El fundido terminó: se puede desmontar. */
  onFinish: () => void
}

const SplashContent = ({ ready, onShown, onFinish }: Props) => {
  const { width, height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const reduceMotion = useReducedMotion() || GAMA_BAJA

  // Se fijan al montar: si la pantalla rota a mitad de los 5 s, el splash no
  // vuelve a calcular la ruta ni los tiempos.
  const [{ vp, tl, w, h }] = useState(() => {
    const v = viewportFor(width, height)
    return { vp: v, tl: buildTimeline(v), w: width, h: height }
  })

  const t = useSharedValue(reduceMotion ? tl.end : 0)
  const fade = useSharedValue(1)
  const [animDone, setAnimDone] = useState(reduceMotion)
  const started = useRef(false)

  const start = () => {
    if (started.current) return
    started.current = true
    onShown?.()
    if (reduceMotion) return
    t.value = withTiming(tl.end, { duration: tl.end * 1000, easing: Easing.linear })
  }

  // El fin se marca desde JS con un temporizador: no hace falta volver del
  // hilo de UI para enterarse, y la duración se conoce de antemano.
  useEffect(() => {
    if (reduceMotion) return
    const id = setTimeout(() => setAnimDone(true), tl.total * 1000)
    return () => clearTimeout(id)
  }, [reduceMotion, tl.total])

  // Si la sesión tarda (red lenta, sin señal), el splash NO se va a otra
  // pantalla de carga: se queda en su último cuadro y muestra un indicador
  // discreto. Una sola pantalla de arranque, de principio a fin. No se cuelga:
  // las peticiones tienen timeout y `restoreSession` siempre termina.
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!animDone || ready) return
    const id = setTimeout(() => setSlow(true), SLOW_HINT_MS)
    return () => clearTimeout(id)
  }, [animDone, ready])

  useEffect(() => {
    if (!animDone || !ready) return
    fade.value = withTiming(0, { duration: FADE_MS, easing: Easing.out(Easing.quad) })
    const id = setTimeout(onFinish, FADE_MS + 20)
    return () => clearTimeout(id)
  }, [animDone, ready, fade, onFinish])

  // --- Logo y tagline: fuera de la cámara, dentro del área segura ---
  const s = vp.scale
  const logoW = LOGO_BOX.w * s
  const logoH = LOGO_BOX.h * s
  const tagTopCanvas = TAG_BASELINE_1 - TAG_SIZE - (TAG_LINE - TAG_SIZE) / 2
  const tagH = TAG_LINE * 2 * s
  let logoTop = vp.oy + LOGO_BOX.y * s
  let tagTop = vp.oy + tagTopCanvas * s
  const minTop = insets.top + 8
  const maxBottom = h - insets.bottom - 8
  if (logoTop < minTop) {
    tagTop += minTop - logoTop
    logoTop = minTop
  }
  if (tagTop + tagH > maxBottom) {
    const d = tagTop + tagH - maxBottom
    tagTop -= d
    logoTop = Math.max(minTop, logoTop - d)
  }

  const logoStyle = useAnimatedStyle(() => {
    const rl = clamp01((t.value - tl.logoT0) / LOGO_D)
    const e = rl <= 0 ? 0 : easeOutBack(rl)
    return {
      opacity: clamp01(rl * 2.2),
      transform: [{ translateY: (1 - e) * 24 * s }, { scale: 0.72 + 0.28 * e }],
    }
  })
  const tagStyle = useAnimatedStyle(() => {
    const rt = smooth(clamp01((t.value - tl.tagT0) / TAG_D))
    return { opacity: rt, transform: [{ translateY: (1 - rt) * 10 * s }] }
  })
  const rootStyle = useAnimatedStyle(() => ({ opacity: fade.value }))

  const tagFont = { fontSize: TAG_SIZE * s, lineHeight: TAG_LINE * s }

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.root, rootStyle]}
      onLayout={start}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Mandaditos. Pide lo que necesites, te lo llevamos."
    >
      <Scene t={t} vp={vp} tl={tl} width={w} height={h} />
      <Animated.Image
        source={LOGO}
        resizeMode="contain"
        style={[styles.abs, { left: (w - logoW) / 2, top: logoTop, width: logoW, height: logoH }, logoStyle]}
      />
      <Animated.View style={[styles.abs, styles.tag, { top: tagTop }, tagStyle]}>
        <Text allowFontScaling={false} style={[styles.tagSoft, tagFont]}>
          Pide lo que necesites,
        </Text>
        <Text allowFontScaling={false} style={[styles.tagStrong, tagFont]}>
          te lo llevamos.
        </Text>
        {slow && !ready && (
          <ActivityIndicator color={C.orange} style={{ marginTop: 20 * s }} accessibilityLabel="Cargando" />
        )}
      </Animated.View>
    </Animated.View>
  )
}

/**
 * Si algo del splash falla, la app no se tiene que caer con él: se suelta el
 * splash nativo y se pasa directo a la app.
 */
class SplashBoundary extends React.Component<Props, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    this.props.onShown?.()
    this.props.onFinish()
  }
  render() {
    return this.state.failed ? null : <SplashContent {...this.props} />
  }
}

export const AnimatedSplash = (props: Props) => <SplashBoundary {...props} />

const styles = StyleSheet.create({
  root: { backgroundColor: C.white, zIndex: 1000, elevation: 1000 },
  abs: { position: 'absolute' },
  tag: { left: 16, right: 16, alignItems: 'center' },
  tagSoft: { fontFamily: 'NunitoSans_700Bold', color: C.navy, opacity: 0.72, textAlign: 'center' },
  tagStrong: { fontFamily: 'NunitoSans_800ExtraBold', color: C.navy, textAlign: 'center' },
})
