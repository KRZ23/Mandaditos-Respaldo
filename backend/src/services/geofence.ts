import { queryOne } from '../db'

// ============================================================
// MANDADITOS SAC - Geocerca de las transiciones de entrega
// ============================================================
// El repartidor solo debe poder marcar ciertos estados desde donde toca:
// "llegué al recojo" desde el recojo, "entregado" desde la entrega. Sin esto
// se podía cerrar un mandado desde cualquier lugar, y una entrega hecha de
// mentira era indistinguible de una real.
//
// Apagada por defecto (`GEOFENCE_ENABLED=false`): los pedidos de prueba no
// tienen coordenadas fiables y no deben bloquearse. Encenderla es la
// decisión de producción, por zona.
//
// La posición del repartidor puede venir en el body de la petición (la app la
// manda justo en el momento del tap, es la más fresca) o de la última
// conocida en `driver_gps_track`. Si ninguna es reciente, no se puede
// comprobar nada: se responde `location_stale` y el repartidor se queda donde
// está hasta que su GPS reporte.
// ============================================================

export const GEOFENCE_ENABLED = process.env.GEOFENCE_ENABLED === 'true'

/** A cuántos metros del punto objetivo se acepta el estado. */
export const GEOFENCE_RADIUS_M = Number(process.env.GEOFENCE_RADIUS_M ?? 100)

/** Cuánta antigüedad máxima se tolera en la posición usada para validar. */
export const GEOFENCE_FRESH_SECONDS = Number(process.env.GEOFENCE_FRESH_SECONDS ?? 120)

export interface GeoPoint {
  lat: number
  lng: number
}

/** Distancia en metros entre dos coordenadas (Haversine). */
export function haversineM(a: GeoPoint, b: GeoPoint): number {
  const R = 6371000
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)))
}

/** En qué punto tiene que estar el repartidor para marcar cada estado. */
export function geofenceTarget(status: string, order: {
  pickup_lat: string | number | null
  pickup_lng: string | number | null
  delivery_lat: string | number | null
  delivery_lng: string | number | null
}): GeoPoint | null {
  if (status === 'ARRIVED_TO_PICKUP') {
    if (order.pickup_lat == null || order.pickup_lng == null) return null
    return { lat: Number(order.pickup_lat), lng: Number(order.pickup_lng) }
  }
  if (status === 'DELIVERED' || status === 'ARRIVED_TO_DROPOFF') {
    if (order.delivery_lat == null || order.delivery_lng == null) return null
    return { lat: Number(order.delivery_lat), lng: Number(order.delivery_lng) }
  }
  return null
}

export type GeofenceResult =
  | { ok: true }
  | { ok: false; code: 'location_stale'; error: string }
  | { ok: false; code: 'not_at_location'; error: string }

/**
 * Valida la posición del repartidor contra el punto del estado, si aplica.
 *
 * `bodyLat/bodyLng` son opcionales: la app manda su GPS al tocar el botón.
 * Cuando no vienen (o vienen sin frescura), se usa `driver_gps_track`.
 * Sin geocerca activa o sin punto objetivo, todo pasa.
 */
export async function enforceGeofence(
  userId: string,
  status: string,
  order: {
    pickup_lat: string | number | null
    pickup_lng: string | number | null
    delivery_lat: string | number | null
    delivery_lng: string | number | null
  },
  bodyLat?: number,
  bodyLng?: number,
): Promise<GeofenceResult> {
  if (!GEOFENCE_ENABLED) return { ok: true }

  const target = geofenceTarget(status, order)
  if (!target) return { ok: true }

  // El body manda si llega: es la posición del momento del tap.
  let position: { lat: number; lng: number; updated_at: Date } | null = null
  if (typeof bodyLat === 'number' && typeof bodyLng === 'number') {
    position = { lat: bodyLat, lng: bodyLng, updated_at: new Date() }
  } else {
    const track = await queryOne<{ last_lat: string; last_lng: string; updated_at: Date }>(
      `SELECT last_lat, last_lng, updated_at
       FROM driver_gps_track
       WHERE driver_id = $1 AND last_lat IS NOT NULL AND last_lng IS NOT NULL`,
      [userId],
    )
    if (track) {
      position = {
        lat: Number(track.last_lat),
        lng: Number(track.last_lng),
        updated_at: track.updated_at,
      }
    }
  }

  if (!position) {
    return {
      ok: false,
      code: 'location_stale',
      error: 'No tenemos tu ubicación. Activa el GPS y vuelve a intentarlo.',
    }
  }

  const ageSeconds = (Date.now() - new Date(position.updated_at).getTime()) / 1000
  if (ageSeconds > GEOFENCE_FRESH_SECONDS) {
    return {
      ok: false,
      code: 'location_stale',
      error: 'Tu ubicación no está actualizada. Abre la app un momento y reintenta.',
    }
  }

  const distance = haversineM(position, target)
  if (distance > GEOFENCE_RADIUS_M) {
    return {
      ok: false,
      code: 'not_at_location',
      error: `Debes estar en el punto para marcarlo (estás a ${Math.round(distance)} m).`,
    }
  }

  return { ok: true }
}
