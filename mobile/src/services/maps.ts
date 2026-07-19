import type { Coordinates } from '../types'

export interface RouteInfo {
  distanceMeters: number
  durationSeconds: number
  polyline: string
}

export interface AddressResult {
  placeId: string
  mainText: string
  secondaryText: string
}

export interface IMapsService {
  geocode(address: string): Promise<Coordinates>
  reverseGeocode(coords: Coordinates): Promise<string>
  calculateRoute(origin: Coordinates, dest: Coordinates): Promise<RouteInfo>
  calculateDistance(points: Coordinates[]): Promise<number>
  autocomplete(query: string): Promise<AddressResult[]>
}

class GoogleMapsService implements IMapsService {
  async geocode(address: string): Promise<Coordinates> {
    console.warn('[Maps] geocode stub — replace with real Google Geocoding')
    return { latitude: -5.1941, longitude: -80.6327 }
  }

  async reverseGeocode(coords: Coordinates): Promise<string> {
    console.warn('[Maps] reverseGeocode stub')
    return `${coords.latitude}, ${coords.longitude}`
  }

  async calculateRoute(origin: Coordinates, dest: Coordinates): Promise<RouteInfo> {
    console.warn('[Maps] calculateRoute stub')
    return { distanceMeters: 1000, durationSeconds: 300, polyline: '' }
  }

  async calculateDistance(points: Coordinates[]): Promise<number> {
    console.warn('[Maps] calculateDistance stub')
    return 1000
  }

  async autocomplete(query: string): Promise<AddressResult[]> {
    console.warn('[Maps] autocomplete stub')
    return []
  }
}

export const mapsService: IMapsService = new GoogleMapsService()
