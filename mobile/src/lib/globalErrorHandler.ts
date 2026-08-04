import { notify } from '../store/feedbackStore'
import { errorMessage } from '../utils/errorMessage'

/**
 * Lo que no captura nadie más (ciclo 29).
 *
 * `ErrorBoundary` solo ve los errores que ocurren durante el render de React.
 * Todo lo demás —una promesa que nadie esperó, un `setTimeout` que revienta, un
 * callback de socket— no lo veía nadie: en desarrollo salía la pantalla roja y
 * en producción la app seguía como si nada, o se cerraba sin decir por qué.
 */

interface RNGlobal {
  ErrorUtils?: {
    getGlobalHandler: () => (error: Error, isFatal?: boolean) => void
    setGlobalHandler: (handler: (error: Error, isFatal?: boolean) => void) => void
  }
}

let instalado = false

export function installGlobalErrorHandler(): void {
  // En recarga en caliente esto corre otra vez; sin el guard, cada recarga
  // encadenaría un handler más sobre el anterior.
  if (instalado) return
  instalado = true

  const g = globalThis as unknown as RNGlobal
  const anterior = g.ErrorUtils?.getGlobalHandler()

  g.ErrorUtils?.setGlobalHandler((error, isFatal) => {
    console.error('[Global]', isFatal ? 'fatal:' : 'error:', error)

    // Un error fatal se lo queda el manejador de siempre, que es el que muestra
    // la pantalla roja en desarrollo y cierra ordenadamente en producción.
    // Taparlo con una franja sería fingir que la app sigue viva.
    if (!isFatal) {
      notify.error(errorMessage(error, 'Algo falló por dentro. Si se repite, reinicia la app'))
    }

    anterior?.(error, isFatal)
  })

  // Promesas rechazadas que nadie esperó. En React Native esto llega por el
  // rastreador de Hermes; si no está disponible, no pasa nada.
  const tracking = (globalThis as { HermesInternal?: unknown }).HermesInternal
  if (tracking && typeof globalThis.addEventListener === 'function') {
    globalThis.addEventListener('unhandledrejection', (event: unknown) => {
      const reason = (event as { reason?: unknown })?.reason
      console.error('[Global] promesa sin manejar:', reason)
      notify.error(errorMessage(reason, 'Una operación quedó a medias'))
    })
  }
}
