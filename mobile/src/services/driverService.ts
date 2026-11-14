import { ApiService } from './api'
import type { UserBadge } from '../types'

/** Perfil público de un repartidor (ciclo 34): lo que ve el cliente. */
export interface DriverProfile {
  id: string
  firstName: string
  lastName: string
  vehiclePlate: string | null
  /** 2026-11-12. Se pinta con `UserAvatar`; `null` = iniciales. */
  photoFileName?: string | null
  badges: UserBadge[]
  /** Fecha de alta de la cuenta. */
  memberSince?: string
  /** Cuántas reviews de 5, 4, 3, 2 y 1 estrella, en ese orden. */
  ratingBreakdown?: number[]
  deliveriesCount: number
  /** 0..5, una sola cifra. `null` cuando el repartidor aún no tiene reviews. */
  ratingAvg: number | null
  reviewCount: number
  reviews: {
    rating: number
    comment: string | null
    /** Primer nombre + inicial del apellido: quién dejó la review, sin PII completa. */
    author: string
    createdAt: Date
  }[]
}

/** Estadísticas del perfil propio (repartidor). Reemplaza los "--" del perfil. */
export interface DriverStats {
  deliveriesCount: number
  ratingAvg: number | null
  reviewCount: number
  activeDays: number
  vehiclePlate: string | null
}

export class DriverService {
  private api: ApiService

  constructor(api: ApiService) {
    this.api = api
  }

  async getProfile(driverId: string): Promise<DriverProfile> {
    return this.api.get<DriverProfile>(`/drivers/${driverId}/profile`)
  }

  async getMyStats(): Promise<DriverStats> {
    return this.api.get<DriverStats>('/drivers/me/stats')
  }
}
