import { useState, useEffect, useRef } from 'react'
import NetInfo, { NetInfoState } from '@react-native-community/netinfo'
import { isTrackingSocketConnected } from '../ws/trackingSocket'

export interface NetworkStatus {
  isConnected: boolean
  isInternetReachable: boolean | null
  type: string | null
}

/**
 * Cuánto tiene que durar el "sin red" antes de decirlo. NetInfo parpadea al
 * cambiar de antena o al volver del segundo plano, y una franja roja que
 * aparece y se va en un segundo asusta sin motivo.
 */
const ESPERA_SIN_RED_MS = 3000

/** Cada cuánto se mira si el socket está conectado (no expone un evento estable entre reconexiones). */
const REVISAR_SOCKET_MS = 2000

/**
 * ¿Hay conexión? (2026-11-09)
 *
 * Antes era solo NetInfo, y NetInfo se equivoca: en el simulador de iOS (y a
 * veces en teléfonos al volver del segundo plano) se queda en "sin red" con
 * internet funcionando. El repartidor veía "Sin conexión" mientras le llegaban
 * mandados por el socket.
 *
 * Ahora cuenta como conectado si NetInfo lo dice O si el socket con el
 * servidor está conectado: si el socket recibe, hay red, diga lo que diga
 * NetInfo. Y el "sin conexión" solo se da por bueno tras unos segundos.
 */
export function useNetworkStatus(): NetworkStatus {
  const [red, setRed] = useState<Omit<NetworkStatus, 'isConnected'> & { netinfo: boolean }>({
    netinfo: true,
    isInternetReachable: true,
    type: null,
  })
  const [socketArriba, setSocketArriba] = useState(false)
  const [isConnected, setIsConnected] = useState(true)
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
      setRed({
        netinfo: state.isConnected ?? false,
        isInternetReachable: state.isInternetReachable,
        type: state.type,
      })
    })
    return () => unsubscribe()
  }, [])

  useEffect(() => {
    const revisar = () => {
      setSocketArriba(isTrackingSocketConnected())
    }
    revisar()
    const id = setInterval(revisar, REVISAR_SOCKET_MS)
    return () => clearInterval(id)
  }, [])

  const conectadoAhora = red.netinfo || socketArriba

  useEffect(() => {
    if (temporizador.current) {
      clearTimeout(temporizador.current)
      temporizador.current = null
    }
    if (conectadoAhora) {
      setIsConnected(true)
      return
    }
    temporizador.current = setTimeout(() => setIsConnected(false), ESPERA_SIN_RED_MS)
    return () => {
      if (temporizador.current) clearTimeout(temporizador.current)
    }
  }, [conectadoAhora])

  return { isConnected, isInternetReachable: red.isInternetReachable, type: red.type }
}
