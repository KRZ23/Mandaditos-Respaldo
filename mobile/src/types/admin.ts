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
}

export interface AdminUser {
  id: string
  email: string
  first_name: string
  last_name: string
  phone: string | null
  role: 'CLIENT' | 'DRIVER' | 'PLATFORM_ADMIN'
  account_status: 'ACTIVE' | 'PENDING_REVIEW' | 'SUSPENDED'
  suspended_reason: string | null
  suspended_at: string | null
  created_at: string
  vehicle_plate: string | null
  entregas: number
  abandonos: number
  calificacion: number | null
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
  kind: 'DNI' | 'LICENCIA' | 'SOAT' | 'TARJETA_PROPIEDAD'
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
}

export const ACCOUNT_STATUS_LABELS: Record<AdminUser['account_status'], string> = {
  ACTIVE: 'Activo',
  PENDING_REVIEW: 'En revisión',
  SUSPENDED: 'Suspendido',
}
