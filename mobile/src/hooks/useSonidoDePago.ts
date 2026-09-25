import { useEffect } from 'react'
import { useAudioPlayer, setAudioModeAsync } from 'expo-audio'

/**
 * El sonido de la marca cuando un cobro se confirma (ciclo 75).
 *
 * Va en `.mp3` y no en `.wav` como el de las notificaciones porque este lo
 * reproduce la app, no el sistema: acá no hay restricción de formato y el mp3
 * pesa la cuarta parte.
 *
 * `playsInSilentMode` en `true` a propósito. Un cobro es la confirmación de que
 * el dinero salió, y esa señal tiene que llegar aunque el teléfono esté en
 * silencio —es el mismo criterio con el que las notificaciones de mandado van
 * con prioridad alta—. El volumen del sistema sigue mandando: si está en cero,
 * no suena, y eso está bien.
 */
const SONIDO_DE_PAGO = require('../assets/PagosMandaditos.mp3')

export function useSonidoDePago(activo: boolean) {
  const reproductor = useAudioPlayer(SONIDO_DE_PAGO)

  useEffect(() => {
    if (!activo) return
    let cancelado = false

    // El reproductor tarda un instante en tener el archivo listo. Sin esperar a
    // `isLoaded`, un `play()` en el primer render se pierde sin error.
    const sonar = async () => {
      try {
        await setAudioModeAsync({ playsInSilentMode: true })
        if (cancelado) return
        reproductor.seekTo(0)
        reproductor.play()
      } catch (e) {
        // Que no suene no es motivo para romper la pantalla de confirmación.
        console.warn('[Pago] No se pudo reproducir el sonido:', e)
      }
    }

    sonar()
    return () => {
      cancelado = true
    }
  }, [activo, reproductor])
}
