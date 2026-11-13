import React, { memo, useEffect, useMemo, useState } from 'react'
import { AppState, Image, StyleSheet, Text, View } from 'react-native'
import { useIsFocused } from '@react-navigation/native'
import Animated, {
  useAnimatedProps,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated'
import Svg, { Defs, Ellipse, G, Image as SvgImage, Path, RadialGradient, Rect, Stop, SvgXml } from 'react-native-svg'
import { useSplashStore } from '../../../store/splashStore'
import {
  LOGO_RATIO,
  PULSE_DELAYS,
  PULSE_PERIOD,
  REDUCED_MOTION_S,
  TRAIL_OPACITY,
  type BannerGeometry,
} from './bannerGeometry'
import { createRoam, headingAt, makeConfig, pointAt, step, trailPath, type RoamConfig, type RoamState } from './roamEngine'
import { LOGIN_COLORS as C } from './loginTheme'

import { Colors } from '../../../theme/colors'
// ============================================================
// Banner animado del login (SPEC §3 y §4)
// ============================================================
// Capas, de abajo hacia arriba: mapa estático (SvgXml, se dibuja una vez),
// pulsos, estela, pines, repartidor, halo, logo y tagline.
//
// - Todo lo que se mueve va en el hilo de UI: un `useFrameCallback` avanza el
//   motor y Reanimated empuja las props a los nodos del SVG. Nada de setState
//   por frame, así escribir en el formulario no traba al repartidor.
// - Se pausa (el callback deja de correr, cero CPU) si la pantalla no está
//   enfocada, si la app pasa a segundo plano o mientras el splash de arranque
//   sigue encima. Al salir del login el componente se desmonta y Reanimated
//   libera el callback.
// - Con "reducir movimiento": repartidor quieto en s = 60 y sin pulsos.

const AnimatedG = Animated.createAnimatedComponent(G)
const AnimatedPath = Animated.createAnimatedComponent(Path)
const AnimatedEllipse = Animated.createAnimatedComponent(Ellipse)

const RIDER = require('../../../../assets/login/rider_top.png')
const LOGO = require('../../../../assets/login/logo_mandaditos.png')

/** `matrix` es la prop nativa de los grupos de react-native-svg (ver splash). */
const asG = (p: { matrix: number[] }) => {
  'worklet'
  return p as unknown as { opacity?: number }
}

interface Props {
  geo: BannerGeometry
  /** XML del mapa estático. */
  mapXml: string
  /** XML de las olas, si van dentro del banner (tablet). */
  wavesXml?: string
  /** Tamaño en pantalla del área del banner. */
  width: number
  height: number
  /** `meet` en teléfono (misma proporción), `slice` (cover) en tablet. */
  fit: 'meet' | 'slice'
  /** ×1 normal, ×2.2 ingresando. Se anima desde fuera. */
  speed: SharedValue<number>
}

export const LoginBanner = memo(({ geo, mapXml, wavesXml, width, height, fit, speed }: Props) => {
  const reduceMotion = useReducedMotion()
  const focused = useIsFocused()
  const splashVisible = useSplashStore((s) => s.visible)
  const [appActive, setAppActive] = useState(AppState.currentState === 'active')

  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => setAppActive(st === 'active'))
    return () => sub.remove()
  }, [])

  // Escala del lienzo en pantalla y desplazamiento (cover centrado en tablet).
  const k = fit === 'slice' ? Math.max(width / geo.w, height / geo.h) : Math.min(width / geo.w, height / geo.h)
  const ox = (width - geo.w * k) / 2
  const oy = (height - geo.h * k) / 2

  // El grafo, sin el mar y —en tablet— sin los cruces que quedan fuera de la
  // pantalla (margen 24 dp), para que el repartidor no circule donde no se ve.
  const cfg: RoamConfig = useMemo(() => {
    const m = 24 / k
    const x0 = -ox / k + m
    const x1 = (width - ox) / k - m
    const y0 = -oy / k + m
    const y1 = (height - oy) / k - m
    return makeConfig(geo.roam, (i, j, x, y) => {
      if (i === 0 && j === 0) return true
      if (fit === 'slice') return x < x0 || x > x1 || y < y0 || y > y1
      return false
    })
  }, [geo, k, ox, oy, width, height, fit])

  // Una semilla nueva en cada apertura: el recorrido nunca se repite.
  const initial = useMemo(() => {
    const st = createRoam(cfg)
    return reduceMotion ? { ...st, s: REDUCED_MOTION_S } : st
  }, [cfg, reduceMotion])

  const roam = useSharedValue<RoamState>(initial)
  const clock = useSharedValue(0)
  // El callback de frame se registra una vez; la config le llega por aquí si
  // cambia el tamaño (rotar la tablet).
  const cfgSV = useSharedValue<RoamConfig>(cfg)

  useEffect(() => {
    cfgSV.value = cfg
    roam.value = initial
  }, [cfg, initial, cfgSV, roam])

  const running = focused && appActive && !splashVisible && !reduceMotion

  const frame = useFrameCallback((info) => {
    'worklet'
    const dt = info.timeSincePreviousFrame == null ? 0.016 : info.timeSincePreviousFrame / 1000
    roam.value = step(cfgSV.value, roam.value, dt, speed.value)
    clock.value = clock.value + Math.min(0.05, dt)
  }, false)

  useEffect(() => {
    frame.setActive(running)
  }, [running, frame])

  // --- Props animadas ---

  const riderProps = useAnimatedProps(() => {
    const st = roam.value
    const p = pointAt(st, st.s)
    const a = headingAt(cfgSV.value, st, st.s)
    const c = Math.cos(a)
    const s = Math.sin(a)
    return asG({ matrix: [c, s, -s, c, p.x, p.y] })
  })

  const initialRider = pointAt(initial, initial.s)
  const initialAngle = (headingAt(cfg, initial, initial.s) * 180) / Math.PI

  return (
    <View style={{ width, height, overflow: 'hidden', backgroundColor: C.white }} accessible={false}>
      {/* Capa 1: el mapa. Estático, se parsea una vez. */}
      <View
        style={[StyleSheet.absoluteFill, { left: ox, top: oy, width: geo.w * k, height: geo.h * k }]}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        <StaticMap xml={mapXml} width={geo.w * k} height={geo.h * k} />
      </View>

      {/* Capas 2-7, en el mismo lienzo que el mapa. */}
      <Svg
        width={geo.w * k}
        height={geo.h * k}
        viewBox={`0 0 ${geo.w} ${geo.h}`}
        style={{ position: 'absolute', left: ox, top: oy }}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        <Defs>
          <RadialGradient id="loginHalo" cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0" stopColor={Colors.white} stopOpacity={0.97} />
            <Stop offset="0.5" stopColor={Colors.white} stopOpacity={0.92} />
            <Stop offset="1" stopColor={Colors.white} stopOpacity={0} />
          </RadialGradient>
        </Defs>

        {!reduceMotion &&
          geo.pins.map((p, i) => <Pulse key={i} geo={geo} x={p.x} y={p.y + 2} delay={PULSE_DELAYS[i]} clock={clock} />)}

        {geo.trail.lens.map((len, i) => (
          <Trail
            key={len}
            roam={roam}
            initial={initial}
            len={len}
            width={geo.trail.width}
            opacity={TRAIL_OPACITY[i]}
          />
        ))}

        {geo.pins.map((p, i) => (
          <G key={i} transform={`translate(${p.x} ${p.y}) scale(${geo.pinScale}) translate(-14 -36)`}>
            <Path d="M14 36c-9-9-14-15-14-22a14 14 0 0 1 28 0c0 7-5 13-14 22Z" fill={C.orange} />
            <Ellipse cx={14} cy={14} rx={5.5} ry={5.5} fill={Colors.white} />
          </G>
        ))}

        <AnimatedG
          transform={`translate(${initialRider.x} ${initialRider.y}) rotate(${initialAngle})`}
          animatedProps={riderProps}
        >
          {/* Sombra: la referencia usa drop-shadow(0 3 3); una elipse tenue
              debajo da lo mismo en las dos plataformas. */}
          <Ellipse cx={0} cy={3} rx={geo.rider.w * 0.42} ry={geo.rider.h * 0.47} fill={C.ink} opacity={0.14} />
          <SvgImage
            href={RIDER}
            x={-geo.rider.w / 2}
            y={-geo.rider.h / 2}
            width={geo.rider.w}
            height={geo.rider.h}
            preserveAspectRatio="xMidYMid meet"
          />
        </AnimatedG>

        <Rect x={geo.halo.x} y={geo.halo.y} width={geo.halo.w} height={geo.halo.h} fill="url(#loginHalo)" />
      </Svg>

      {/* Logo y tagline como vistas: el logo con su nombre para el lector de
          pantalla y el texto con la fuente del diseño. */}
      <Image
        source={LOGO}
        accessible
        accessibilityRole="image"
        accessibilityLabel="Mandaditos"
        resizeMode="contain"
        style={{
          position: 'absolute',
          left: ox + geo.logo.x * k,
          top: oy + geo.logo.y * k,
          width: geo.logo.w * k,
          height: geo.logo.w * LOGO_RATIO * k,
        }}
      />
      <Text
        style={[
          styles.tagline,
          {
            left: ox,
            top: oy + geo.tagline.y * k,
            width: geo.w * k,
            fontSize: geo.tagline.size * k,
            lineHeight: geo.tagline.line * k,
          },
        ]}
        allowFontScaling={false}
        importantForAccessibility="no"
        accessibilityElementsHidden
      >
        Tu mandado, en minutos
      </Text>

      {wavesXml && geo.waves && (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
        >
          <SvgXml xml={wavesXml} width={width} height={(geo.waves.h * width) / geo.w} preserveAspectRatio="none" />
        </View>
      )}
    </View>
  )
})

/** El mapa no cambia nunca: memo para que no se vuelva a parsear el XML. */
const StaticMap = memo(({ xml, width, height }: { xml: string; width: number; height: number }) => (
  <SvgXml xml={xml} width={width} height={height} />
))

interface TrailProps {
  roam: SharedValue<RoamState>
  initial: RoamState
  len: number
  width: number
  opacity: number
}

const Trail = ({ roam, initial, len, width, opacity }: TrailProps) => {
  const props = useAnimatedProps(() => ({ d: trailPath(roam.value, len) }))
  return (
    <AnimatedPath
      d={trailPath(initial, len)}
      animatedProps={props}
      fill="none"
      stroke={C.orange}
      strokeWidth={width}
      strokeOpacity={opacity}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  )
}

const Pulse = ({
  geo,
  x,
  y,
  delay,
  clock,
}: {
  geo: BannerGeometry
  x: number
  y: number
  delay: number
  clock: SharedValue<number>
}) => {
  const { rx0, ry0, rx1, ry1 } = geo.pulse
  const props = useAnimatedProps(() => {
    const t = clock.value - delay
    // Antes de su primer arranque, el pulso espera quieto como en la referencia.
    const u = t < 0 ? 0 : (t % PULSE_PERIOD) / PULSE_PERIOD
    return { rx: rx0 + (rx1 - rx0) * u, ry: ry0 + (ry1 - ry0) * u, fillOpacity: 0.45 * (1 - u) }
  })
  return <AnimatedEllipse cx={x} cy={y} rx={rx0} ry={ry0} fill={C.orange} fillOpacity={0.4} animatedProps={props} />
}

const styles = StyleSheet.create({
  tagline: {
    position: 'absolute',
    textAlign: 'center',
    fontFamily: 'Nunito_800ExtraBold',
    color: C.ink,
  },
})
