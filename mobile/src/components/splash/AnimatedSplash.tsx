import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Image, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { useVideoPlayer, VideoView } from 'expo-video'
import { Colors } from '../../theme/colors'

// ============================================================
// Splash de arranque, en video (2026-11-30)
// ============================================================
// Antes era la escena de `docs/splash/splash_mandaditos.html` dibujada con
// react-native-svg y animada con Reanimated. En Android eso redibujaba la
// escena entera en cada cuadro del zoom: hubo que recortarla y aun así los
// teléfonos con poca memoria iban a una versión liviana.
//
// Ahora la misma escena es un MP4 (`assets/splash/splash.mp4`) que decodifica
// el hardware del teléfono. Se genera desde el HTML con
// `docs/splash/render-video.mjs`: si cambia el diseño, se cambia el HTML y se
// vuelve a grabar.
//
// Se monta ENCIMA de la app, que arranca debajo en paralelo, y se va con un
// fundido cuando terminaron el video Y la restauración de sesión.
//
// - El splash nativo (blanco) se suelta con el primer cuadro del video, que
//   también es blanco: no hay parpadeo.
// - Si el video no pinta en `FIRST_FRAME_TIMEOUT_MS` o falla, sale la versión
//   quieta (logo y frase), la misma de "reducir movimiento". La app nunca se
//   queda esperando al video.
// - En Android va sobre `textureView`: un `surfaceView` no respeta la opacidad
//   del padre. Ni así el fundido sale bien: el `textureView` se funde a NEGRO.
//   Por eso debajo del video está su último cuadro como imagen
//   (`splash_final.png`): al terminar se quita el video y lo que se funde es
//   la imagen, idéntica a lo que había en pantalla.
// - Sin audio, y aun así `mixWithOthers`: abrir la app no le corta la música a
//   nadie.

const VIDEO = require('../../../assets/splash/splash.mp4')
const LOGO = require('../../../assets/splash/logo_mandaditos.png')
// Último cuadro del video, sin pérdida. Se regraba junto con el video.
const FINAL = require('../../../assets/splash/splash_final.png')

/** El video dura 5,2 s; si `playToEnd` no llega, esto lo da por terminado. */
const VIDEO_MS = 5220
const FIRST_FRAME_TIMEOUT_MS = 2500
const STATIC_MS = 900
const FADE_MS = 500
// Si la sesión todavía no volvió cuando terminó el video, se queda en el último
// cuadro (logo y frase) y, pasado este margen, asoma un indicador.
const SLOW_HINT_MS = 1500

// Lienzo del video: 430 × 932, con el logo y la frase en estas posiciones.
// El indicador de "cargando" se ubica debajo de la frase.
const CANVAS = { w: 430, h: 932 }
const BELOW_TAGLINE_Y = 650

type Props = {
  /** La app terminó de arrancar (sesión restaurada). */
  ready: boolean
  /** Se llamó cuando el splash ya pintó: es el momento de soltar el splash nativo. */
  onShown?: () => void
  /** El fundido terminó: se puede desmontar. */
  onFinish: () => void
}

type Mode = 'video' | 'static'

const SplashContent = ({ ready, onShown, onFinish }: Props) => {
  const { width, height } = useWindowDimensions()
  const reduceMotion = useReducedMotion()
  const [mode, setMode] = useState<Mode>(reduceMotion ? 'static' : 'video')
  const [animDone, setAnimDone] = useState(false)
  const shown = useRef(false)

  const player = useVideoPlayer(reduceMotion ? null : VIDEO, (p) => {
    p.muted = true
    p.loop = false
    p.audioMixingMode = 'mixWithOthers'
    p.showNowPlayingNotification = false
    p.keepScreenOnWhilePlaying = false
    p.play()
  })

  const markShown = () => {
    if (shown.current) return
    shown.current = true
    onShown?.()
  }

  // Fin del video, o fallo: a la versión quieta.
  useEffect(() => {
    if (mode !== 'video') return
    const end = player.addListener('playToEnd', () => setAnimDone(true))
    const status = player.addListener('statusChange', ({ status }) => {
      if (status === 'error') setMode('static')
    })
    return () => {
      end.remove()
      status.remove()
    }
  }, [player, mode])

  // Si el primer cuadro no llega a tiempo, no se espera más.
  useEffect(() => {
    if (mode !== 'video') return
    const id = setTimeout(() => {
      if (!shown.current) setMode('static')
    }, FIRST_FRAME_TIMEOUT_MS)
    return () => clearTimeout(id)
  }, [mode])

  // Red de seguridad por si `playToEnd` no llega.
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    if (mode !== 'video' || !playing) return
    const id = setTimeout(() => setAnimDone(true), VIDEO_MS + 800)
    return () => clearTimeout(id)
  }, [mode, playing])

  // Versión quieta: logo y frase con un fundido.
  const staticOpacity = useSharedValue(0)
  useEffect(() => {
    if (mode !== 'static') return
    player.pause()
    markShown()
    staticOpacity.value = withTiming(1, { duration: 400, easing: Easing.out(Easing.quad) })
    const id = setTimeout(() => setAnimDone(true), STATIC_MS)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  // Si la sesión tarda (red lenta, sin señal), el splash NO se va a otra
  // pantalla de carga: se queda en su último cuadro y muestra un indicador
  // discreto. `restoreSession` siempre termina.
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!animDone || ready) return
    const id = setTimeout(() => setSlow(true), SLOW_HINT_MS)
    return () => clearTimeout(id)
  }, [animDone, ready])

  const fade = useSharedValue(1)
  useEffect(() => {
    if (!animDone || !ready) return
    fade.value = withTiming(0, { duration: FADE_MS, easing: Easing.out(Easing.quad) })
    const id = setTimeout(onFinish, FADE_MS + 20)
    return () => clearTimeout(id)
  }, [animDone, ready, fade, onFinish])

  const rootStyle = useAnimatedStyle(() => ({ opacity: fade.value }))
  const staticStyle = useAnimatedStyle(() => ({ opacity: staticOpacity.value }))

  // El video se ve con `cover`: misma escala para ubicar el indicador.
  const scale = Math.max(width / CANVAS.w, height / CANVAS.h)
  const spinnerTop = height / 2 + (BELOW_TAGLINE_Y - CANVAS.h / 2) * scale
  const logoW = Math.min(width * 0.44, 220)

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.root, rootStyle]}
      onLayout={mode === 'static' ? markShown : undefined}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Mandaditos. Pide lo que necesites, te lo llevamos."
    >
      {mode === 'video' && (
        <Image
          source={FINAL}
          resizeMode="cover"
          // Medidas explícitas y sin el fundido de entrada de Android: con
          // `absoluteFill` el primer cuadro tras quitar el video salía a otra escala.
          fadeDuration={0}
          // Invisible hasta que el video termina: antes de su primer cuadro el
          // video es transparente y el logo se veía de entrada.
          style={{ position: 'absolute', left: 0, top: 0, width, height, opacity: animDone ? 1 : 0 }}
          accessible={false}
        />
      )}
      {mode === 'video' && !animDone && (
        <VideoView
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          nativeControls={false}
          allowsPictureInPicture={false}
          useExoShutter={false}
          surfaceType={Platform.OS === 'android' ? 'textureView' : undefined}
          onFirstFrameRender={() => {
            markShown()
            setPlaying(true)
          }}
          accessible={false}
          importantForAccessibility="no-hide-descendants"
        />
      )}
      {mode === 'static' && (
        <Animated.View style={[styles.center, staticStyle]}>
          <Animated.Image
            source={LOGO}
            resizeMode="contain"
            style={{ width: logoW, height: logoW * (241.4 / 190) }}
          />
          <Text allowFontScaling={false} style={[styles.tagSoft, { marginTop: 14 }]}>
            Pide lo que necesites,
          </Text>
          <Text allowFontScaling={false} style={styles.tagStrong}>
            te lo llevamos.
          </Text>
        </Animated.View>
      )}
      {slow && !ready && (
        <View style={[styles.spinner, { top: mode === 'video' ? spinnerTop : height * 0.72 }]}>
          <ActivityIndicator color={Colors.primary} accessibilityLabel="Cargando" />
        </View>
      )}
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
  root: { backgroundColor: Colors.white, zIndex: 1000, elevation: 1000 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  spinner: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  tagSoft: { fontFamily: 'NunitoSans_700Bold', fontSize: 17, lineHeight: 24, color: Colors.textPrimary, opacity: 0.72 },
  tagStrong: { fontFamily: 'NunitoSans_800ExtraBold', fontSize: 17, lineHeight: 24, color: Colors.textPrimary },
})
