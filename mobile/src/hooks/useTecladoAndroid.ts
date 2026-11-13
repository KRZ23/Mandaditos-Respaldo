import { useEffect, useRef, useState } from 'react'
import {
  Dimensions,
  Keyboard,
  Platform,
  ScrollView,
  TextInput,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'

/**
 * Cuánto hay que levantar el contenido para que el teclado no lo
 * tape, en un `Modal` o en una pantalla completa (2026-11-12).
 *
 * En Android la app dibuja de borde a borde (Expo 56) y el sistema ya no
 * achica la ventana al abrir el teclado: el `adjustResize` del manifiesto no
 * tiene efecto, ni en una pantalla ni dentro de un `Modal`. El
 * `KeyboardAvoidingView` con `behavior={undefined}` en Android no hacía nada y
 * el campo quedaba debajo del teclado (login, hojas, chat…).
 *
 * Devuelve el alto del teclado en Android y 0 en iOS, donde el
 * `KeyboardAvoidingView` con `padding` ya lo resuelve. Se aplica como
 * `paddingBottom` del contenedor (el mismo `KeyboardAvoidingView`).
 */
export function useTecladoAndroid(): number {
  const [alto, setAlto] = useState(0)

  useEffect(() => {
    if (Platform.OS !== 'android') return
    const mostrar = Keyboard.addListener('keyboardDidShow', (e) => {
      // De borde a borde el contenido llega hasta el borde físico de la
      // pantalla, y `height` a veces no cuenta la franja de la barra de
      // navegación: el campo quedaba medio cortado. Se toma lo que el teclado
      // tapa medido desde abajo de la pantalla, y el mayor de los dos.
      const desdeAbajo = Dimensions.get('screen').height - e.endCoordinates.screenY
      setAlto(Math.max(e.endCoordinates.height, desdeAbajo))
    })
    const ocultar = Keyboard.addListener('keyboardDidHide', () => setAlto(0))
    return () => {
      mostrar.remove()
      ocultar.remove()
    }
  }, [])

  return alto
}

/**
 * Para las pantallas y hojas con `ScrollView`: el `paddingBottom` de arriba
 * achica lo visible, pero el scroll no se mueve solo lo suficiente (Android
 * solo asegura el cursor) y el campo quedaba medio cortado. Al abrir el
 * teclado, mide el campo enfocado y desplaza lo justo para que se vea entero.
 *
 * Uso: `const campo = useCampoVisible()` y en el ScrollView
 * `ref={campo.ref}`, `onScroll={campo.onScroll}`, `scrollEventThrottle={16}`.
 */
export function useCampoVisible(margen = 24) {
  const ref = useRef<ScrollView | null>(null)
  const desplazado = useRef(0)

  useEffect(() => {
    if (Platform.OS !== 'android') return
    const sub = Keyboard.addListener('keyboardDidShow', (e) => {
      const campo = TextInput.State.currentlyFocusedInput() as unknown as {
        measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void
      } | null
      // Un tick: el padding del teclado tiene que haber achicado el scroll.
      setTimeout(() => {
        campo?.measureInWindow?.((_x, y, _w, h) => {
          const falta = y + h + margen - e.endCoordinates.screenY
          if (falta > 0) ref.current?.scrollTo({ y: desplazado.current + falta, animated: true })
        })
      }, 50)
    })
    return () => sub.remove()
  }, [margen])

  const onScroll = (ev: NativeSyntheticEvent<NativeScrollEvent>) => {
    desplazado.current = ev.nativeEvent.contentOffset.y
  }

  return { ref, onScroll }
}
