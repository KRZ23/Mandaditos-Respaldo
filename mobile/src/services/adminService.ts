import { ApiService } from './api'
import type {
  AdminOrder,
  AdminUser,
  DriverIncidents,
  PendingDocument,
  ResumenDiario,
  DemandaPerdida,
} from '../types/admin'

const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://192.168.1.8:3000'

/**
 * El panel de administración (ciclo 39).
 *
 * Todas las rutas exigen `PLATFORM_ADMIN` en el servidor; acá no se comprueba
 * nada de eso. Ocultar un botón no es una defensa — la única que cuenta está en
 * `requireRole`, y esta clase solo evita que la app pida cosas que sabe que le
 * van a rechazar.
 */
class AdminService {
  private api: ApiService

  constructor(api: ApiService) {
    this.api = api
  }

  // ── Métricas ──

  async resumenDiario(): Promise<ResumenDiario[]> {
    return this.api.get('/admin/reports/resumen-diario')
  }

  async demandaPerdida(): Promise<DemandaPerdida[]> {
    return this.api.get('/admin/reports/demanda-perdida')
  }

  // ── Mandados ──

  async orders(status?: string): Promise<AdminOrder[]> {
    return this.api.get(`/admin/orders${status ? `?status=${encodeURIComponent(status)}` : ''}`)
  }

  async cancelOrder(orderId: string, reason: string): Promise<void> {
    return this.api.post(`/admin/orders/${orderId}/cancel`, { reason })
  }

  async releaseOrder(orderId: string, reason: string): Promise<void> {
    return this.api.post(`/admin/orders/${orderId}/release`, { reason })
  }

  // ── Personas ──

  async users(filtros?: { role?: string; status?: string }): Promise<AdminUser[]> {
    const params = new URLSearchParams()
    if (filtros?.role) params.set('role', filtros.role)
    if (filtros?.status) params.set('status', filtros.status)
    const qs = params.toString()
    return this.api.get(`/admin/users${qs ? `?${qs}` : ''}`)
  }

  async suspend(userId: string, reason: string): Promise<{ mandadoLiberado: boolean }> {
    return this.api.post(`/admin/users/${userId}/suspend`, { reason })
  }

  async restore(userId: string, reason: string): Promise<void> {
    return this.api.post(`/admin/users/${userId}/restore`, { reason })
  }

  async incidents(driverId: string): Promise<DriverIncidents> {
    return this.api.get(`/admin/drivers/${driverId}/incidents`)
  }

  // ── Documentos ──

  async pendingDocuments(): Promise<PendingDocument[]> {
    return this.api.get('/admin/documents/pending')
  }

  async approveDocument(id: string): Promise<{ cuentaActivada: boolean }> {
    return this.api.post(`/admin/documents/${id}/approve`, {})
  }

  async rejectDocument(id: string, reason: string): Promise<void> {
    return this.api.post(`/admin/documents/${id}/reject`, { reason })
  }
}

export const adminService = new AdminService(new ApiService(API_BASE_URL))
