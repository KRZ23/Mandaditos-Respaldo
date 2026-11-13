import { useState, useEffect, useRef } from 'react'
import type { Coordinates, Order, OrderStatus } from '../types'
import { useTrackingSocket } from './useTrackingSocket'
import { getTrackingSocket } from '../ws/trackingSocket'
import { useOrderStore } from '../store/orderStore'
import { gpsService } from '../services'
import { notify } from '../store/feedbackStore'

type ConnectionStatus = 'connected' | 'disconnected'

// El repartidor emite su DeliveryStatus por socket, pero el pedido se guarda
// con OrderStatus. Mismo mapeo que aplica el backend en
// PUT /orders/:id/delivery-status.
const DELIVERY_TO_ORDER_STATUS: Record<string, OrderStatus> = {
  ASSIGNED: 'ASSIGNED',
  ARRIVED_TO_PICKUP: 'PICKED_UP',
  IN_TRANSIT: 'IN_TRANSIT',
  ARRIVED_TO_DROPOFF: 'IN_TRANSIT',
  DELIVERED: 'DELIVERED',
  // 2026-11-12: terminar la entrega la da por recibida; el servidor emite este.
  COMPLETED_CONFIRMED: 'COMPLETED_CONFIRMED',
}

interface DriverInfo {
  driverId: string
  firstName: string
  lastName: string
}

interface UseClientTrackingResult {
  driverLocation: Coordinates | null
  driverInfo: DriverInfo | null
  connectionStatus: ConnectionStatus
  lastUpdateAgo: number | null
  route: Coordinates[]
  currentStep: number
}

/**
 * Por qué murió el mandado, dicho para el cliente.
 *
 * El texto que escribió el repartidor NO entra acá (D8): eso va a la auditoría.
 * Lo que el cliente necesita saber es si puede volver a pedirlo y por qué no
 * llegó, no la vida privada de quien iba a llevarlo.
 */
const MOTIVO_LEGIBLE: Record<string, string> = {
  SIN_OFERTAS: 'Ningún repartidor lo tomó a tiempo. Puedes volver a pedirlo.',
  SIN_ELECCION: 'Se acabó el tiempo para elegir repartidor.',
  DRIVER_INACTIVO: 'Probamos con varios repartidores y ninguno pudo completarlo.',
  DRIVER_PERCANCE: 'El repartidor tuvo un percance y no pudimos reemplazarlo.',
  RELEVO_FALLIDO: 'Nadie pudo recoger tu encargo. Escríbele al repartidor por el chat.',
}

export function useClientTracking(order: Order | null | undefined): UseClientTrackingResult {
  const isActive = !!order && order.status !== 'COMPLETED_CONFIRMED' && order.status !== 'CANCELLED'
  const [driverLocation, setDriverLocation] = useState<Coordinates | null>(null)
  const [route, setRoute] = useState<Coordinates[]>([])
  const [lastUpdateAgo, setLastUpdateAgo] = useState<number | null>(null)
  const lastUpdateRef = useRef<number | null>(null)

  const orderId = order?.id

  const { isConnected } = useTrackingSocket({
    orderId,
    enabled: isActive,
    onDriverLocation: (latitude, longitude) => {
      const coord = { latitude, longitude }
      setDriverLocation(coord)
      setRoute((prev) => [...prev, coord])
      lastUpdateRef.current = Date.now()
      setLastUpdateAgo(0)
    },
    // Sin esto el cliente recibía el cambio de estado y lo descartaba: la barra
    // de progreso quedaba congelada hasta un refresh manual.
    onOrderStatus: (status) => {
      const mapped = DELIVERY_TO_ORDER_STATUS[status]
      if (orderId && mapped) {
        useOrderStore.getState().applyRemoteStatus(orderId, mapped)
        // 2026-11-09: llegó a la puerta. Con esto se habilita el código.
        if (status === 'ARRIVED_TO_DROPOFF') {
          useOrderStore.getState().patchOrder(orderId, { driverAtDropoff: true })
        }
      }
    },
    // El mandado volvió a la bolsa (ciclo 38). El repartidor que se estaba
    // siguiendo ya no lo tiene, así que la posición y el recorrido dibujados
    // dejan de significar nada y hay que limpiarlos: si no, el cliente seguiría
    // viendo una moto avanzando hacia su encargo que no va hacia ningún lado.
    onOrderReleased: (data) => {
      setDriverLocation(null)
      setRoute([])
      lastUpdateRef.current = null
      setLastUpdateAgo(null)
      if (orderId) {
        useOrderStore.getState().patchOrder(orderId, {
          status: 'PENDING_ASSIGNMENT',
          driverId: undefined,
          isHandoff: data.isHandoff,
          releasedCount: data.releasedCount,
        })
      }
      // El aviso lo da `useAppNotifications`, que escucha esté donde esté.
    },
    // Se acabó, con el motivo. Llega justo antes de `order:deleted`, que es
    // quien saca el pedido del store.
    onOrderCancelled: (data) => {
      // La canceló el propio cliente: no hay nada que avisarle.
      if (data.reason.startsWith('CLIENTE_')) return
      notify.error('Tu mandado se canceló', MOTIVO_LEGIBLE[data.reason] ?? undefined)
    },
  })

  // 2026-11-12: el repartidor validó el código. El cliente lo ve al instante
  // ("Código correcto") sin esperar a que se cierre la entrega.
  useEffect(() => {
    if (!isActive || !orderId) return
    const socket = getTrackingSocket()
    const alValidar = (data: { orderId: string }) => {
      if (data.orderId === orderId) useOrderStore.getState().patchOrder(orderId, { deliveryCodeRequired: false })
    }
    socket.on('order:delivery-code-verified', alValidar)
    return () => { socket.off('order:delivery-code-verified', alValidar) }
  }, [isActive, orderId])

  useEffect(() => {
    if (!isActive) {
      setDriverLocation(null)
      setRoute([])
      lastUpdateRef.current = null
      setLastUpdateAgo(null)
    }
  }, [isActive])

  // Semilla: el socket solo trae posiciones nuevas, así que al abrir el
  // seguimiento mostramos la última conocida en vez de un mapa sin repartidor.
  const driverId = order?.driverId
  useEffect(() => {
    if (!isActive || !driverId) return

    let cancelled = false
    gpsService
      .trackDriver(driverId)
      .then((track) => {
        // Si ya llegó una posición por socket, esa es más fresca: no la pisamos.
        if (cancelled || lastUpdateRef.current) return
        const coord = { latitude: track.latitude, longitude: track.longitude }
        setDriverLocation(coord)
        setLastUpdateAgo(Math.max(0, Math.floor((Date.now() - new Date(track.updatedAt).getTime()) / 1000)))
      })
      .catch(() => {
        // Sin registro previo (repartidor recién asignado): esperamos el socket.
      })

    return () => {
      cancelled = true
    }
  }, [isActive, driverId])

  useEffect(() => {
    const id = setInterval(() => {
      if (lastUpdateRef.current) {
        setLastUpdateAgo(Math.floor((Date.now() - lastUpdateRef.current) / 1000))
      }
    }, 10000)
    return () => clearInterval(id)
  }, [])

  const driverInfo: DriverInfo | null =
    isActive && order?.driverId
      ? {
          driverId: order.driverId,
          firstName: order.driverName?.split(' ')[0] ?? 'Repartidor',
          lastName: order.driverName?.split(' ').slice(1).join(' ') ?? '',
        }
      : null

  return {
    driverLocation,
    driverInfo,
    connectionStatus: isConnected ? 'connected' : 'disconnected',
    lastUpdateAgo,
    route,
    currentStep: Math.max(route.length - 1, 0),
  }
}
