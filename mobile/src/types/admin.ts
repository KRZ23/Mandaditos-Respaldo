import type { UserBadge } from './index'

// ============================================================
// MANDADITOS SAC - Lo que ve el panel (ciclo 39)
// ============================================================
// Las métricas vienen de vistas del DW, así que sus campos son los de la vista
// —en español y en snake_case— y no se renombran: cuadrar el nombre con la
// consulta vale más que la coherencia con el resto de la app, porque cuando un
// número no cuadre habrá que ir a mirar esa vista.

/**
 * Fila de `v_resumen_diario`.
 *
 * Los nombres son los de la vista, comprobados contra la respuesta real. No se
 * acortan a `completados`/`cancelados` aunque quede más corto: cuando un número
 * no cuadre habrá que ir a mirar esa vista, y el nombre es lo que lleva hasta
 * ella.
 */
export interface ResumenDiario {
  fecha_completa: string
  nombre_dia: string
  total_pedidos: number
  pedidos_pendientes: number
  pedidos_en_proceso: number
  pedidos_completados: number
  pedidos_cancelados: number
  total_ventas: number | null
  promedio_venta: number | null
  tasa_exito_porcentaje: number | null
  promedio_tiempo_entrega: number | null
}

/** Fila de `v_demanda_perdida` — la que dice cuándo ampliar la flota. */
export interface DemandaPerdida {
  fecha_completa: string
  nombre_dia: string
  hora: number
  distrito: string | null
  publicados: number
  perdidos: number
  pct_perdido: number | null
  seg_hasta_primera_oferta: number | null
  ofertas_promedio: number | null
  min_aguantando: number | null
  traspasos: number | null
}

/** Mandado tal como lo ve el panel: con lo justo para decidir si intervenir. */
export interface AdminOrder {
  id: string
  status: string
  item_description: string | null
  delivery_fee: number
  created_at: string
  released_count: number
  es_relevo: boolean
  /** Cuánto lleva vivo. Es lo primero que delata a uno atascado. */
  minutos_de_vida: number
  cliente: string
  repartidor: string | null
  custody_state: string | null
  ofertas: number
  /** Plan 93: desde cuándo espera repartidor con urgencia (traspaso sin dueño). */
  urgent_at?: string | null
  pickup_address?: string | null
  delivery_address?: string | null
}

/** Plan 93: un repartidor al que se le puede asignar el mandado ahora mismo. */
export interface AdminCandidate {
  driverId: string
  name: string
  vehiclePlate: string | null
  /** Hasta el punto de recojo (o de traspaso, si el encargo quedó en la calle). */
  distanceMeters: number
}

export interface AdminUser {
  id: string
  email: string
  first_name: string
  last_name: string
  phone: string | null
  /** El modo en que usa la app ahora (ciclo 89). Quién reparte lo dice `is_driver`. */
  role: 'CLIENT' | 'DRIVER' | 'PLATFORM_ADMIN' | 'MERCHANT'
  /** Ciclo 89: habilitado como repartidor, esté en el modo que esté. */
  is_driver: boolean
  account_status: 'ACTIVE' | 'PENDING_REVIEW' | 'SUSPENDED'
  suspended_reason: string | null
  suspended_at: string | null
  /** Ciclo 43: cuándo se levanta sola. `null` estando suspendido = indefinida. */
  suspended_until: string | null
  created_at: string
  vehicle_plate: string | null
  entregas: number
  abandonos: number
  /**
   * Peso de abandonos de las últimas 24 h — lo que decide si puede ofertar.
   *
   * No es lo mismo que `abandonos`, que es el total histórico y solo crece.
   * `DRIVER_INACTIVO` (desapareció) pesa 2; `DRIVER_PERCANCE` (avisó) pesa 1.
   */
  peso_abandonos: number
  calificacion: number | null
  /**
   * Ciclo 85: la cuenta la creó el panel. Con `activated_at` en `null`, la
   * persona todavía no creó su contraseña y se le puede mandar un enlace nuevo.
   */
  invited_at: string | null
  activated_at: string | null
  badges?: UserBadge[]
}

export interface BadgeCatalogItem extends UserBadge {
  id: string
  created_at?: string
}

/** Ciclo 85: lo que pide el alta de un repartidor. */
export interface NewDriverInput {
  firstName: string
  lastName: string
  email: string
  phone: string
  vehiclePlate?: string
  reason: string
}

/**
 * El enlace para que el repartidor cree su contraseña.
 *
 * Es una credencial: sirve una sola vez y vence. El panel lo muestra para
 * mandarlo por WhatsApp o SMS cuando el correo no basta (`emailSent: false`).
 */
export interface DriverInvitation {
  link: string
  expiresAt: string
  emailSent: boolean
}

/**
 * Cuánto dura una suspensión (ciclo 43).
 *
 * Duplicado a propósito de `backend/src/config/sanctions.ts`, igual que los
 * eventos del socket: son dos paquetes sin código compartido. Si allá se agrega
 * un tramo, acá también, y en el mismo commit.
 *
 * El servidor calcula la fecha; acá solo se manda cuál de los tres es. Una
 * fecha que manda el cliente es una fecha que el cliente elige.
 */
export const SUSPENSION_DURATIONS = ['LEVE', 'GRAVE', 'INDEFINIDA'] as const
export type SuspensionDuration = (typeof SUSPENSION_DURATIONS)[number]

export const SUSPENSION_LABELS: Record<SuspensionDuration, string> = {
  LEVE: '24 horas',
  GRAVE: '7 días',
  INDEFINIDA: 'Indefinida',
}

/** Para qué es cada tramo. El admin decide mejor si sabe la escala entera. */
export const SUSPENSION_HINTS: Record<SuspensionDuration, string> = {
  LEVE: 'Falta leve: mal trato, una foto fuera de lugar',
  GRAVE: 'Reincidencia o incidente con el encargo',
  INDEFINIDA: 'Robo, agresión o documentos falsos',
}

/** El historial que da sentido a lo que el ciclo 38 empezó a guardar. */
export interface DriverIncidents {
  resumen: {
    completados: number
    abandonos: number
    custodias_abiertas: number
  } | null
  incidentes: {
    release_reason: string | null
    release_notes: string | null
    released_at: string
    custody_state: string
    item_description: string | null
  }[]
  auditoria: {
    action: string
    reason_code: string | null
    reason_notes: string | null
    created_at: string
  }[]
}

export interface PendingDocument {
  id: string
  kind: 'DNI' | 'LICENCIA' | 'SOAT' | 'TARJETA_PROPIEDAD' | 'REGISTRO_MTC'
  expires_at: string | null
  created_at: string
  driver_id: string
  repartidor: string
  phone: string | null
  vehicle_plate: string | null
  account_status: string
}

export const DOCUMENT_LABELS: Record<PendingDocument['kind'], string> = {
  DNI: 'DNI',
  LICENCIA: 'Licencia de conducir',
  SOAT: 'SOAT',
  TARJETA_PROPIEDAD: 'Tarjeta de propiedad',
  REGISTRO_MTC: 'Registro MTC',
}

export const ACCOUNT_STATUS_LABELS: Record<AdminUser['account_status'], string> = {
  ACTIVE: 'Activo',
  PENDING_REVIEW: 'En revisión',
  SUSPENDED: 'Suspendido',
}

// ── Comercios (ciclo 62) ──

export interface AdminMerchant {
  id: string
  name: string
  kind: 'RESTAURANTE' | 'BODEGA' | 'LICORERIA' | 'FARMACIA' | 'OTRO'
  status: 'PENDING_REVIEW' | 'ACTIVE' | 'SUSPENDED'
  address: string
  phone: string | null
  lat: number
  lng: number
  delivery_radius_km: number
  default_prep_minutes: number
  created_at: string
  docs_aprobados: number
  docs_pendientes: number
  docs_rechazados: number
  usuarios_asociados: number
  // Detalle
  documents?: AdminMerchantDocument[]
  users?: AdminMerchantUser[]
}

export interface AdminMerchantDocument {
  id: string
  kind: 'RUC' | 'LICENCIA_FUNCIONAMIENTO' | 'CARNE_SANITARIO' | 'OTRO'
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  file_name: string
  expires_at: string | null
  reject_reason: string | null
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
}

export interface AdminMerchantUser {
  id: string
  userId: string
  role: 'OWNER' | 'STAFF'
  firstName: string
  lastName: string
  email: string
}

export const MERCHANT_STATUS_LABELS: Record<AdminMerchant['status'], string> = {
  ACTIVE: 'Activo',
  PENDING_REVIEW: 'En revisión',
  SUSPENDED: 'Suspendido',
}

export const MERCHANT_KIND_LABELS: Record<AdminMerchant['kind'], string> = {
  RESTAURANTE: 'Restaurante',
  BODEGA: 'Bodega',
  LICORERIA: 'Licorería',
  FARMACIA: 'Farmacia',
  OTRO: 'Otro',
}

export const MERCHANT_DOC_KIND_LABELS: Record<AdminMerchantDocument['kind'], string> = {
  RUC: 'RUC',
  LICENCIA_FUNCIONAMIENTO: 'Licencia de funcionamiento',
  CARNE_SANITARIO: 'Carné sanitario',
  OTRO: 'Otro',
}

export const MERCHANT_DOC_STATUS_LABELS: Record<AdminMerchantDocument['status'], string> = {
  PENDING: 'Pendiente',
  APPROVED: 'Aprobado',
  REJECTED: 'Rechazado',
}

// ── Reportes del chat (ciclo 79) ──

export type ChatReportReason = 'ACOSO' | 'CONTENIDO_SEXUAL' | 'VIOLENCIA' | 'ESTAFA' | 'SPAM' | 'OTRO'

export const CHAT_REPORT_LABELS: Record<ChatReportReason, string> = {
  ACOSO: 'Acoso o insultos',
  CONTENIDO_SEXUAL: 'Contenido sexual',
  VIOLENCIA: 'Violencia o amenazas',
  ESTAFA: 'Estafa o fraude',
  SPAM: 'Spam',
  OTRO: 'Otro motivo',
}

export interface ChatReport {
  id: string
  orderId: string | null
  reason: ChatReportReason
  details: string | null
  /** Mensajes que quien reportó descifró y decidió adjuntar. */
  messageExcerpt: string | null
  status: 'OPEN' | 'RESOLVED' | 'DISMISSED'
  resolutionNote: string | null
  createdAt: string
  reviewedAt: string | null
  reporter: { id: string; name: string; role: string }
  reported: { id: string; name: string; role: string; accountStatus: string; totalReports: number }
}

// ── Libro de Reclamaciones Virtual (ciclo 44) ──
// D.S. 011-2011-PCM y Ley 32495. El reclamo entra por la landing sin login
// (`POST /claims`) y este es el lado del admin: leerlo y responderlo.

export type ClaimKind = 'RECLAMO' | 'QUEJA'
export type ClaimStatus = 'ABIERTO' | 'RESPONDIDO' | 'CERRADO'
/** Quién tuvo la culpa al responder. El servidor lo exige en `PUT /claims/:code/resolve`. */
export type ClaimFault = 'MERCHANT' | 'DRIVER' | 'PLATFORM' | 'NINGUNO'

export const CLAIM_KIND_LABELS: Record<ClaimKind, string> = {
  RECLAMO: 'Reclamo',
  QUEJA: 'Queja',
}

export const CLAIM_STATUS_LABELS: Record<ClaimStatus, string> = {
  ABIERTO: 'Abierto',
  RESPONDIDO: 'Respondido',
  CERRADO: 'Cerrado',
}

export const CLAIM_FAULT_LABELS: Record<ClaimFault, string> = {
  MERCHANT: 'El local',
  DRIVER: 'El repartidor',
  PLATFORM: 'La plataforma',
  NINGUNO: 'Nadie',
}

export interface Claim {
  id: string
  code: string
  kind: ClaimKind
  userId: string | null
  orderId: string | null
  claimantName: string
  claimantDoc: string
  claimantEmail: string
  claimantPhone: string | null
  claimantAddress: string | null
  claimantIsMinor: boolean
  guardianName: string | null
  guardianDoc: string | null
  serviceDetail: string
  amount: number | null
  detail: string
  request: string
  fault: ClaimFault | null
  resolution: string | null
  resolvedBy: string | null
  resolvedAt: string | null
  /** 15 días hábiles desde el registro (`DIAS_HABILES_RESPUESTA`). */
  dueAt: string
  status: ClaimStatus
  createdAt: string
}

/** Ciclo 81: reembolso de comida pagada con Mercado Pago. */
export type RefundStatus = 'PENDING' | 'SENT' | 'DONE' | 'FAILED'

export interface AdminRefund {
  id: string
  orderId: string
  merchantName: string | null
  amount: number
  kind: 'TOTAL' | 'PARCIAL'
  reason: string
  notes: string
  fault: 'MERCHANT' | 'DRIVER' | 'PLATFORM'
  borneBy: 'MERCHANT' | 'PLATFORM'
  method: string
  status: RefundStatus
  createdAt: string
}

export const REFUND_STATUS_LABELS: Record<RefundStatus, string> = {
  PENDING: 'En curso',
  SENT: 'Enviado',
  DONE: 'Devuelto',
  FAILED: 'Falló',
}

/**
 * Un cancelado del desglose de `GET /admin/reports/cancelados` (2026-12-02).
 * Las fechas vienen en ISO (UTC); la app las muestra en la hora del teléfono.
 */
export type TipoLecturaCancelado =
  | 'ANTES_DE_PUBLICAR'
  | 'TRAS_ASIGNAR'
  | 'CON_OFERTAS'
  | 'SIN_RESPUESTA'
  | 'SISTEMA'

export interface CanceladoAdmin {
  id: string
  creadoEn: string
  canceladoEn: string | null
  segundosEspera: number | null
  descripcion: string | null
  recojo: string | null
  entrega: string | null
  km: number | null
  tarifa: number
  tipoPedido: string
  anunciado: boolean
  ofertas: number
  segundosPrimeraOferta: number | null
  repartidor: string | null
  motivo: { codigo: string | null; nombre: string | null; responsable: string | null }
  canceladoPor: string | null
  notas: string | null
  cliente: {
    id: string | null
    nombre: string | null
    registradoEn: string | null
    cuentaNueva: boolean
    completados: number
    cancelados: number
  }
  lectura: { tipo: TipoLecturaCancelado; texto: string }
}
