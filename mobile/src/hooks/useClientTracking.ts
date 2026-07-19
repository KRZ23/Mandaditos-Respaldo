import { useState, useEffect, useRef } from 'react'
import type { Coordinates } from '../types'
import { createMockDeliveryRoute } from '../lib/mockGps'

type ConnectionStatus = 'connected' | 'disconnected'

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

const GPS_INTERVAL_MS = 7000

export function useClientTracking(orderIsActive: boolean, orderStatus: string): UseClientTrackingResult {
  const [driverLocation, setDriverLocation] = useState<Coordinates | null>(null)
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected')
  const [lastUpdateAgo, setLastUpdateAgo] = useState<number | null>(null)
  const [currentStep, setCurrentStep] = useState(0)
  const route = useRef(createMockDeliveryRoute()).current
  const stepRef = useRef(0)
  const lastUpdateRef = useRef<number | null>(null)

  useEffect(() => {
    if (!orderIsActive) {
      setConnectionStatus('disconnected')
      setDriverLocation(null)
      return
    }

    setConnectionStatus('connected')
    stepRef.current = 0
    setCurrentStep(0)

    const tick = () => {
      const idx = Math.min(stepRef.current, route.length - 1)
      const coord = route[idx]
      setDriverLocation(coord)
      setCurrentStep(idx)
      lastUpdateRef.current = Date.now()
      setLastUpdateAgo(0)
      stepRef.current++
    }

    tick()
    const id = setInterval(tick, GPS_INTERVAL_MS)
    const agoId = setInterval(() => {
      if (lastUpdateRef.current) {
        setLastUpdateAgo(Math.floor((Date.now() - lastUpdateRef.current) / 1000))
      }
    }, 10000)

    return () => {
      clearInterval(id)
      clearInterval(agoId)
    }
  }, [orderIsActive, orderStatus, route])

  const driverInfo: DriverInfo | null = orderIsActive
    ? { driverId: 'driver-mock-1', firstName: 'Carlos', lastName: 'López' }
    : null

  return { driverLocation, driverInfo, connectionStatus, lastUpdateAgo, route, currentStep }
}
