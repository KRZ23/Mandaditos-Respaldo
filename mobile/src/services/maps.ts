import polyline from '@mapbox/polyline'
import type { Coordinates } from '../types'
import { ZONA_SERVICIO_VIEWBOX } from '../config/geo'

export interface RouteInfo {
  distanceMeters: number
  durationSeconds: number
  polyline: string
}

export interface AddressResult {
  placeId: string
  mainText: string
  secondaryText: string
  coords: Coordinates
}

export interface IMapsService {
  geocode(address: string): Promise<Coordinates>
  reverseGeocode(coords: Coordinates): Promise<string>
  calculateRoute(origin: Coordinates, dest: Coordinates): Promise<RouteInfo>
  calculateDistance(points: Coordinates[]): Promise<number>
  autocomplete(query: string): Promise<AddressResult[]>
}

// Nominatim (OpenStreetMap) exige un User-Agent identificable — bloquea el default de las libs HTTP.
const NOMINATIM_USER_AGENT = 'Mandaditos/1.0 (contact: cloudtecnologies67@gmail.com)'
const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org'
// Demo público de OSRM: solo para desarrollo (política "non-commercial use-cases", sin SLA).
// Migrar a OpenRouteService (openrouteservice.org, free tier 2000 req/día) antes de producción.
const OSRM_BASE = 'https://router.project-osrm.org'

/**
 * Sugerencias del autocompletado. El desplegable se dibuja dentro de la hoja
 * inferior del mapa, sin scroll propio: con varias filas y el teclado abierto se
 * cortaba. Nominatim ya ordena por relevancia, así que la primera es la que se
 * habría elegido casi siempre, y el mapa queda como la forma de afinar el punto.
 */
const AUTOCOMPLETE_LIMIT = 1

/**
 * Las búsquedas se limitan a la zona de servicio (`bounded=1`): sin eso
 * "Av. Grau" devolvía la de Lima o la de Piura, donde todavía no se opera.
 */
const ZONA = `&countrycodes=pe&viewbox=${ZONA_SERVICIO_VIEWBOX}&bounded=1`

interface NominatimResult {
  place_id: number
  lat: string
  lon: string
  display_name: string
}

export function haversineMeters(a: Coordinates, b: Coordinates): number {
  const R = 6371000
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(b.latitude - a.latitude)
  const dLon = toRad(b.longitude - a.longitude)
  const lat1 = toRad(a.latitude)
  const lat2 = toRad(b.latitude)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

class FreeMapsService implements IMapsService {
  async geocode(address: string): Promise<Coordinates> {
    const url = `${NOMINATIM_BASE}/search?q=${encodeURIComponent(address)}&format=json&limit=1${ZONA}`
    const res = await fetch(url, { headers: { 'User-Agent': NOMINATIM_USER_AGENT } })
    const results = (await res.json()) as NominatimResult[]
    if (results.length === 0) {
      throw new Error(`No se encontró la dirección: ${address}`)
    }
    return { latitude: parseFloat(results[0].lat), longitude: parseFloat(results[0].lon) }
  }

  async reverseGeocode(coords: Coordinates): Promise<string> {
    const url = `${NOMINATIM_BASE}/reverse?lat=${coords.latitude}&lon=${coords.longitude}&format=json&addressdetails=1`
    const res = await fetch(url, { headers: { 'User-Agent': NOMINATIM_USER_AGENT } })
    // Un 429 (límite de 1 req/s) o un 5xx es un fallo, no una dirección: quien
    // llama decide si reintenta.
    if (!res.ok) throw new Error(`Nominatim respondió ${res.status}`)
    const result = (await res.json()) as NominatimResult
    if (!result.display_name) throw new Error('Nominatim no devolvió dirección')
    return result.display_name
  }

  async calculateRoute(origin: Coordinates, dest: Coordinates): Promise<RouteInfo> {
    const coords = `${origin.longitude},${origin.latitude};${dest.longitude},${dest.latitude}`
    const url = `${OSRM_BASE}/route/v1/driving/${coords}?overview=full&geometries=polyline`
    const res = await fetch(url)
    // Un 429 del servidor de demostración devuelve HTML: es un fallo, no JSON.
    if (!res.ok) throw new Error(`OSRM respondió ${res.status}`)
    const data = await res.json()
    if (data.code !== 'Ok' || !data.routes?.length) {
      throw new Error('No se pudo calcular la ruta')
    }
    const route = data.routes[0]
    return {
      distanceMeters: route.distance,
      durationSeconds: route.duration,
      polyline: route.geometry,
    }
  }

  async calculateDistance(points: Coordinates[]): Promise<number> {
    let total = 0
    for (let i = 0; i < points.length - 1; i++) {
      total += haversineMeters(points[i], points[i + 1])
    }
    return total
  }

  async autocomplete(query: string): Promise<AddressResult[]> {
    if (query.trim().length === 0) return []
    const url = `${NOMINATIM_BASE}/search?q=${encodeURIComponent(query)}&format=json&limit=${AUTOCOMPLETE_LIMIT}${ZONA}&addressdetails=1`
    const res = await fetch(url, { headers: { 'User-Agent': NOMINATIM_USER_AGENT } })
    const results = (await res.json()) as NominatimResult[]
    return results.map((r) => {
      const [mainText, ...rest] = r.display_name.split(',')
      return {
        placeId: String(r.place_id),
        mainText: mainText.trim(),
        secondaryText: rest.join(',').trim(),
        coords: { latitude: parseFloat(r.lat), longitude: parseFloat(r.lon) },
      }
    })
  }
}

export function decodePolyline(encoded: string): Coordinates[] {
  return polyline.decode(encoded).map(([latitude, longitude]) => ({ latitude, longitude }))
}

export const mapsService: IMapsService = new FreeMapsService()
