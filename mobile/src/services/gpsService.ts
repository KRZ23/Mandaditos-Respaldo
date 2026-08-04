import { ApiService } from './api'

export interface GpsLocation {
  latitude: number
  longitude: number
}

export interface OnlineStatusResponse {
  success: boolean
}

export interface OnlineDriver {
  driverId: string
  latitude: number
  longitude: number
  isOnline: boolean
  updatedAt: string
  firstName: string
  lastName: string
}

/** Respuesta de GET /gps/me — mi propia disponibilidad. */
export interface DriverStatus {
  isOnline: boolean
  updatedAt: string | null
}

export interface DriverTrack {
  driverId: string
  latitude: number
  longitude: number
  isOnline: boolean
  updatedAt: string
}

class GpsService {
  private api: ApiService

  constructor(api: ApiService) {
    this.api = api
  }

  async setOnlineStatus(isOnline: boolean, location: GpsLocation): Promise<OnlineStatusResponse> {
    return this.api.post<OnlineStatusResponse>('/gps/online', {
      isOnline,
      latitude: location.latitude,
      longitude: location.longitude,
    })
  }

  /** Mi disponibilidad según el servidor, para no arrancar mintiendo. */
  async getMyStatus(): Promise<DriverStatus> {
    return this.api.get<DriverStatus>('/gps/me')
  }

  /** Solo para la plataforma: el servidor lo rechaza con 403 a clientes y repartidores. */
  async getOnlineDrivers(): Promise<OnlineDriver[]> {
    return this.api.get<OnlineDriver[]>('/gps/drivers')
  }

  async trackDriver(driverId: string): Promise<DriverTrack> {
    return this.api.get<DriverTrack>(`/gps/track/${driverId}`)
  }

  async reportLocation(orderId: string, location: GpsLocation, timestamp: string): Promise<void> {
    await this.api.post(`/orders/${orderId}/driver-location`, {
      latitude: location.latitude,
      longitude: location.longitude,
      timestamp,
    })
  }
}

export { GpsService }
