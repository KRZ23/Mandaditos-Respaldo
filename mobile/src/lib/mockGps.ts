import type { Coordinates } from '../types'

const PIURA_CENTER: Coordinates = { latitude: -5.1941, longitude: -80.6327 }

function randomOffset(radiusKm: number): number {
  return (Math.random() - 0.5) * radiusKm * 0.009
}

export function randomNearbyLocation(center: Coordinates = PIURA_CENTER, radiusKm = 2): Coordinates {
  return {
    latitude: center.latitude + randomOffset(radiusKm),
    longitude: center.longitude + randomOffset(radiusKm),
  }
}

export function createRoute(from: Coordinates, to: Coordinates, steps: number): Coordinates[] {
  const route: Coordinates[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    route.push({
      latitude: from.latitude + (to.latitude - from.latitude) * t,
      longitude: from.longitude + (to.longitude - from.longitude) * t,
    })
  }
  return route
}

export function createMockDeliveryRoute(): Coordinates[] {
  const store: Coordinates = { latitude: -5.1941, longitude: -80.6327 }
  const delivery: Coordinates = { latitude: -5.2015, longitude: -80.6420 }
  return createRoute(store, delivery, 5)
}


