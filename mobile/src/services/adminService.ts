import { ApiService } from './api'
import type { CanceladoAdmin,
  AdminOrder,
  AdminCandidate,
  AdminUser,
  DriverIncidents,
  PendingDocument,
  ResumenDiario,
  DemandaPerdida,
  SuspensionDuration,
  AdminMerchant,
  AdminMerchantDocument,
  ChatReport,
  Claim,
  ClaimFault,
  AdminRefund,
  NewDriverInput,
  DriverInvitation,
  BadgeCatalogItem,
} from '../types/admin'
import type {
  PeriodoFinanzas,
  ResumenFinanzas,
  FilaRepartidor,
  DetalleRepartidor,
  FilaComercio,
  FilaGrupo,
  DetalleComercio,
  OrdenRepartidores,
} from '../types/adminFinance'

/**
 * El panel de administración (ciclo 39).
 *
 * Todas las rutas exigen `PLATFORM_ADMIN` en el servidor; acá no se comprueba
 * nada de eso. Ocultar un botón no es una defensa — la única que cuenta está en
 * `requireRole`, y esta clase solo evita que la app pida cosas que sabe que le
 * van a rechazar.
 */
export class AdminService {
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

  /** Los cancelados de un día (`fecha_completa` del resumen), uno por uno. */
  async cancelados(fecha: string): Promise<CanceladoAdmin[]> {
    return this.api.get(`/admin/reports/cancelados?fecha=${encodeURIComponent(fecha)}`)
  }

  // ── Mandados ──

  async orders(status?: string): Promise<AdminOrder[]> {
    // Plan 93: 'URGENT' no es un estado, es el filtro de traspasos urgentes.
    if (status === 'URGENT') return this.api.get('/admin/orders?urgent=1')
    return this.api.get(`/admin/orders${status ? `?status=${encodeURIComponent(status)}` : ''}`)
  }

  /** Plan 93: a quién se le puede asignar ahora, del más cercano al más lejano. */
  async orderCandidates(orderId: string): Promise<AdminCandidate[]> {
    return this.api.get(`/admin/orders/${orderId}/candidates`)
  }

  /** Plan 93: asignarlo a mano tras coordinar con el repartidor. */
  async assignOrder(orderId: string, driverId: string, reason: string): Promise<void> {
    return this.api.post(`/admin/orders/${orderId}/assign`, { driverId, reason })
  }

  async cancelOrder(orderId: string, reason: string): Promise<void> {
    return this.api.post(`/admin/orders/${orderId}/cancel`, { reason })
  }

  async releaseOrder(orderId: string, reason: string): Promise<void> {
    return this.api.post(`/admin/orders/${orderId}/release`, { reason })
  }

  // ── Personas ──

  async users(filtros?: { role?: string; status?: string; search?: string }): Promise<AdminUser[]> {
    const params = new URLSearchParams()
    if (filtros?.role) params.set('role', filtros.role)
    if (filtros?.status) params.set('status', filtros.status)
    if (filtros?.search) params.set('q', filtros.search)
    const qs = params.toString()
    return this.api.get(`/admin/users${qs ? `?${qs}` : ''}`)
  }

  async badges(): Promise<BadgeCatalogItem[]> {
    return this.api.get('/admin/badges')
  }

  async createBadge(data: { title: string; description: string; reason: string }): Promise<BadgeCatalogItem> {
    return this.api.post('/admin/badges', data)
  }

  async grantBadge(userId: string, badgeCode: string, reason: string): Promise<void> {
    return this.api.post(`/admin/users/${userId}/badges`, { badgeCode, reason })
  }

  async revokeBadge(userId: string, badgeCode: string, reason: string): Promise<void> {
    return this.api.delete(`/admin/users/${userId}/badges/${encodeURIComponent(badgeCode)}`, { reason })
  }

  /**
   * `duration` es obligatoria desde el ciclo 43: el servidor la exige sin valor
   * por defecto, porque la pena más dura no puede ser lo que sale de omitir un
   * campo.
   */
  async suspend(
    userId: string,
    reason: string,
    duration: SuspensionDuration,
  ): Promise<{ mandadoLiberado: boolean; suspendedUntil: string | null }> {
    return this.api.post(`/admin/users/${userId}/suspend`, { reason, duration })
  }

  async restore(userId: string, reason: string): Promise<void> {
    return this.api.post(`/admin/users/${userId}/restore`, { reason })
  }

  async incidents(driverId: string): Promise<DriverIncidents> {
    return this.api.get(`/admin/drivers/${driverId}/incidents`)
  }

  /** Ciclo 85: da de alta un repartidor. La contraseña la crea él con el enlace. */
  async createDriver(
    data: NewDriverInput,
  ): Promise<{ userId: string; accountStatus: AdminUser['account_status']; invitation: DriverInvitation }> {
    return this.api.post('/admin/drivers', data)
  }

  /**
   * Ciclo 89: habilitar como repartidor a un cliente que ya tiene cuenta.
   * Conserva su contraseña y su historial; no hay enlace de invitación.
   */
  async enableDriver(
    userId: string,
    data: { reason: string; vehiclePlate?: string; phone?: string },
  ): Promise<{ userId: string; accountStatus: AdminUser['account_status'] }> {
    return this.api.post(`/admin/users/${userId}/enable-driver`, data)
  }

  /** Un enlace nuevo; el anterior deja de servir. Solo con la invitación pendiente. */
  async renewDriverInvitation(userId: string, reason: string): Promise<{ invitation: DriverInvitation }> {
    return this.api.post(`/admin/drivers/${userId}/invitation`, { reason })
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

  // ── Comercios (ciclo 62) ──

  async merchants(filtros?: { status?: string; kind?: string }): Promise<AdminMerchant[]> {
    const params = new URLSearchParams()
    if (filtros?.status) params.set('status', filtros.status)
    if (filtros?.kind) params.set('kind', filtros.kind)
    const qs = params.toString()
    return this.api.get(`/admin/merchants${qs ? `?${qs}` : ''}`)
  }

  async merchantDetail(id: string): Promise<AdminMerchant> {
    return this.api.get(`/admin/merchants/${id}`)
  }

  async createMerchant(data: {
    name: string
    kind: string
    address: string
    phone?: string
    lat: number
    lng: number
    deliveryRadiusKm?: number
    defaultPrepMinutes?: number
    reason: string
  }): Promise<{ id: string; status: string }> {
    return this.api.post('/admin/merchants', data)
  }

  async createMerchantWithUser(data: {
    merchantName: string
    kind: string
    address: string
    phone?: string
    lat: number
    lng: number
    deliveryRadiusKm?: number
    defaultPrepMinutes?: number
    email: string
    firstName: string
    lastName: string
    userPhone?: string
    opensAt?: string
    closesAt?: string
    reason: string
    /** El correo ya tiene cuenta y el admin confirmó que es la dueña: se le liga el comercio. */
    linkExistingUser?: boolean
  }): Promise<{
    merchantId: string
    userId: string
    status: string
    /** Se ligó a una cuenta que ya existía: entra con su contraseña, sin invitación. */
    linkedExistingUser?: boolean
    /**
     * Plan 90: la cuenta vinculada solo entraba con Google. `true` si le llegó
     * el correo para crear su contraseña del panel; `false` si falló; `null` si
     * no hacía falta.
     */
    panelPasswordEmailSent?: boolean | null
    /** Para que el dueño cree su contraseña en el panel. `link` es null sin `MERCHANT_PANEL_URL`. */
    invitation?: { link: string | null; code: string; expiresAt: string; emailSent: boolean }
  }> {
    return this.api.post('/admin/merchants/create-with-user', data)
  }

  async updateMerchant(id: string, data: Record<string, unknown> & { reason: string }): Promise<void> {
    return this.api.put(`/admin/merchants/${id}`, data)
  }

  async approveMerchant(id: string, reason: string): Promise<void> {
    return this.api.post(`/admin/merchants/${id}/approve`, { reason })
  }

  async suspendMerchant(id: string, reason: string): Promise<void> {
    return this.api.post(`/admin/merchants/${id}/suspend`, { reason })
  }

  async restoreMerchant(id: string, reason: string): Promise<void> {
    return this.api.post(`/admin/merchants/${id}/restore`, { reason })
  }

  async merchantDocuments(merchantId: string): Promise<AdminMerchantDocument[]> {
    return this.api.get(`/admin/merchants/${merchantId}/documents`)
  }

  async approveMerchantDocument(merchantId: string, docId: string, reason: string): Promise<void> {
    return this.api.post(`/admin/merchants/${merchantId}/documents/${docId}/approve`, { reason })
  }

  async rejectMerchantDocument(merchantId: string, docId: string, reason: string): Promise<void> {
    return this.api.post(`/admin/merchants/${merchantId}/documents/${docId}/reject`, { reason })
  }

  // ── Reportes del chat (ciclo 79) ──

  async chatReports(todos = false): Promise<ChatReport[]> {
    return this.api.get(`/admin/chat-reports${todos ? '?status=ALL' : ''}`)
  }

  async resolveChatReport(id: string, outcome: 'RESOLVED' | 'DISMISSED', note: string): Promise<void> {
    return this.api.post(`/admin/chat-reports/${id}/resolve`, { outcome, note })
  }

  // ── Libro de Reclamaciones (ciclo 44) ──

  /** `GET /claims` responde `{ claims }` con las columnas en snake_case; acá pasan a camelCase. */
  async claims(): Promise<Claim[]> {
    const { claims } = await this.api.get<{ claims: Array<Record<string, any>> }>('/claims')
    return claims.map((c) => ({
      id: c.id,
      code: c.code,
      kind: c.kind,
      userId: c.user_id,
      orderId: c.order_id,
      claimantName: c.claimant_name,
      claimantDoc: c.claimant_doc,
      claimantEmail: c.claimant_email,
      claimantPhone: c.claimant_phone,
      claimantAddress: c.claimant_address,
      claimantIsMinor: Boolean(c.claimant_is_minor),
      guardianName: c.guardian_name,
      guardianDoc: c.guardian_doc,
      serviceDetail: c.service_detail,
      amount: c.amount === null ? null : Number(c.amount),
      detail: c.detail,
      request: c.request,
      fault: c.fault,
      resolution: c.resolution,
      resolvedBy: c.resolved_by,
      resolvedAt: c.resolved_at,
      dueAt: c.due_at,
      status: c.status,
      createdAt: c.created_at,
    }))
  }

  /** Responder al reclamante. Solo sirve para un reclamo en `ABIERTO`; el resto devuelve 404. */
  async resolveClaim(code: string, fault: ClaimFault, resolution: string): Promise<void> {
    await this.api.put(`/claims/${encodeURIComponent(code)}/resolve`, { fault, resolution })
  }

  // ── Reembolsos de comida (ciclo 81) ──

  /** El servidor responde las filas de `refunds` tal cual; acá se pasan a camelCase. */
  async refunds(status?: AdminRefund['status']): Promise<AdminRefund[]> {
    const { refunds } = await this.api.get<{ refunds: Array<Record<string, any>> }>(
      `/admin/refunds${status ? `?status=${status}` : ''}`,
    )
    return refunds.map((r) => ({
      id: r.id,
      orderId: r.order_id,
      merchantName: r.merchant_name ?? null,
      amount: Number(r.amount),
      kind: r.kind,
      reason: r.reason,
      notes: r.notes,
      fault: r.fault,
      borneBy: r.borne_by,
      method: r.method,
      status: r.status,
      createdAt: r.created_at,
    }))
  }

  async retryRefund(id: string, reason: string): Promise<void> {
    return this.api.post(`/admin/refunds/${id}/retry`, { reason })
  }

  // ── Ajustes de la plataforma (2026-11-30) ──

  async settings(): Promise<{ courierEnabled: boolean; updatedAt: string | null }> {
    return this.api.get('/admin/settings')
  }

  async setCourierEnabled(enabled: boolean, reason: string): Promise<{ courierEnabled: boolean; updatedAt: string | null }> {
    return this.api.put('/admin/settings/courier', { enabled, reason })
  }

  // ── Finanzas (ciclo 86) ──
  // Solo lectura. Sin período, el servidor toma los últimos 30 días.

  async financeSummary(p?: PeriodoFinanzas): Promise<ResumenFinanzas> {
    return this.api.get(`/admin/finance/summary${qsPeriodo(p)}`)
  }

  async financeDrivers(
    p?: PeriodoFinanzas,
    sort: OrdenRepartidores = 'ganado',
  ): Promise<{ periodo: PeriodoFinanzas; filas: FilaRepartidor[] }> {
    return this.api.get(`/admin/finance/drivers${qsPeriodo(p, { sort })}`)
  }

  async financeDriver(driverId: string, p?: PeriodoFinanzas): Promise<DetalleRepartidor> {
    return this.api.get(`/admin/finance/drivers/${driverId}${qsPeriodo(p)}`)
  }

  async financeMerchants(p?: PeriodoFinanzas): Promise<{ periodo: PeriodoFinanzas; filas: FilaComercio[] }> {
    return this.api.get(`/admin/finance/merchants${qsPeriodo(p)}`)
  }

  async financeMerchantGroups(p?: PeriodoFinanzas): Promise<{ periodo: PeriodoFinanzas; grupos: FilaGrupo[] }> {
    return this.api.get(`/admin/finance/merchants${qsPeriodo(p, { groupBy: 'group' })}`)
  }

  async financeMerchant(merchantId: string, p?: PeriodoFinanzas): Promise<DetalleComercio> {
    return this.api.get(`/admin/finance/merchants/${merchantId}${qsPeriodo(p)}`)
  }
}

/** `?from=…&to=…` más lo que haga falta. Vacío si no hay nada que mandar. */
function qsPeriodo(p?: PeriodoFinanzas, extra?: Record<string, string>): string {
  const params = new URLSearchParams()
  if (p) {
    params.set('from', p.from)
    params.set('to', p.to)
  }
  for (const [k, v] of Object.entries(extra ?? {})) params.set(k, v)
  const qs = params.toString()
  return qs ? `?${qs}` : ''
}
