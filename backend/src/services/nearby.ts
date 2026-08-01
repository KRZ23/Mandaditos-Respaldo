import { query } from '../db'
import { NEARBY_RADIUS_KM, NEARBY_MAX_POINTS, DRIVER_STALE_MINUTES } from '../config/nearby'

export interface NearbyDriverRow {
  driver_id: string
  last_lat: string
  last_lng: string
}

/**
 * Repartidores online dentro del radio, del más reciente al más viejo.
 *
 * Haversine en SQL: la base no tiene PostGIS. Con decenas de repartidores sobra;
 * si algún día pesa, acotar primero con un recuadro de lat/lng antes de
 * calcular la distancia.
 *
 * `LEAST`/`GREATEST` evitan que un error de coma flotante saque el argumento de
 * `acos()` fuera de [-1, 1] y la consulta devuelva NaN.
 *
 * El filtro por `updated_at` no es cosmético: `is_online` se queda pegado en
 * `true` cuando la app del repartidor muere sin avisar. En la base hay filas
 * así, con horas de antigüedad.
 */
export async function findNearbyDrivers(
  latitude: number,
  longitude: number,
  limit: number = NEARBY_MAX_POINTS,
): Promise<NearbyDriverRow[]> {
  return query<NearbyDriverRow>(
    `SELECT driver_id, last_lat, last_lng
       FROM driver_gps_track
      WHERE is_online = true
        AND last_lat IS NOT NULL
        AND last_lng IS NOT NULL
        AND updated_at > now() - ($4 || ' minutes')::interval
        AND 6371 * acos(LEAST(1, GREATEST(-1,
              cos(radians($1)) * cos(radians(last_lat)) * cos(radians(last_lng) - radians($2))
              + sin(radians($1)) * sin(radians(last_lat))
            ))) <= $3
      ORDER BY updated_at DESC
      LIMIT $5`,
    [latitude, longitude, NEARBY_RADIUS_KM, String(DRIVER_STALE_MINUTES), limit],
  )
}
