import { query, queryOne } from '../db'
import { notifyAdmins } from './notifications'

// ============================================================
// MANDADITOS SAC - Libro de Reclamaciones Virtual
// ============================================================
// Obligatorio por D.S. 011-2011-PCM y Ley 32495.
// Retención mínima: 2 años. Nunca se purgan.

export interface ClaimData {
  kind: 'RECLAMO' | 'QUEJA'
  userId?: string
  orderId?: string
  claimantName: string
  claimantDoc: string
  claimantEmail: string
  claimantPhone?: string
  claimantAddress?: string
  /** Ciclo 77: si reclama un menor, van los datos de su padre, madre o apoderado. */
  claimantIsMinor?: boolean
  guardianName?: string
  guardianDoc?: string
  serviceDetail: string
  amount?: number
  detail: string
  request: string
}

export interface Claim {
  id: string
  code: string
  kind: string
  user_id: string | null
  order_id: string | null
  claimant_name: string
  claimant_doc: string
  claimant_email: string
  claimant_phone: string | null
  claimant_address: string | null
  claimant_is_minor: boolean
  guardian_name: string | null
  guardian_doc: string | null
  service_detail: string
  amount: number | null
  detail: string
  request: string
  fault: string | null
  resolution: string | null
  resolved_by: string | null
  resolved_at: Date | null
  due_at: Date
  status: string
  created_at: Date
}

// ── Secuencia por año ────────────────────────────────────────
// LR-2026-000184, LR-2027-000001, etc.
// Se usa una tabla ligera `claim_codes` para evitar carreras
// en INSERT concurrentes.
async function siguienteCodigo(): Promise<string> {
  const anio = new Date().getFullYear()

  // upsert: crea la fila del año si no existe, y sube el contador
  // bajo fila-level lock (implicit share → update → return).
  const row = await queryOne<{ next: number }>(
    `INSERT INTO claim_codes (year, counter) VALUES ($1, 1)
     ON CONFLICT (year) DO UPDATE SET counter = claim_codes.counter + 1
     RETURNING counter AS next`,
    [anio],
  )

  const seq = (row?.next ?? 1).toString().padStart(6, '0')
  return `LR-${anio}-${seq}`
}

// ── Plazo de respuesta: 15 días hábiles ──────────────────────
// Ciclo 77. Era 30. El reglamento del Libro (D.S. 011-2011-PCM), con la
// modificación del D.S. 101-2022-PCM, fija 15 días hábiles improrrogables.
// Pendiente de confirmar con el abogado (plan/77 § C1); si dijera otra cosa,
// se cambia solo esta constante.
//
// Excluye sábados y domingos, no feriados: con feriados el plazo real es más
// largo que el calculado, así que el error va del lado seguro.
export const DIAS_HABILES_RESPUESTA = 15

function sumarDiasHabiles(desde: Date, dias: number): Date {
  const resultado = new Date(desde)
  let restantes = dias
  while (restantes > 0) {
    resultado.setDate(resultado.getDate() + 1)
    const dow = resultado.getDay()
    if (dow !== 0 && dow !== 6) restantes--
  }
  return resultado
}

// ── Crear reclamo ────────────────────────────────────────────
export async function crearReclamo(data: ClaimData): Promise<{ code: string; dueAt: Date }> {
  const code = await siguienteCodigo()
  const dueAt = sumarDiasHabiles(new Date(), DIAS_HABILES_RESPUESTA)

  await query(
    `INSERT INTO claims
       (code, kind, user_id, order_id,
        claimant_name, claimant_doc, claimant_email, claimant_phone, claimant_address,
        claimant_is_minor, guardian_name, guardian_doc,
        service_detail, amount, detail, request,
        due_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
    [
      code,
      data.kind,
      data.userId ?? null,
      data.orderId ?? null,
      data.claimantName,
      data.claimantDoc,
      data.claimantEmail,
      data.claimantPhone ?? null,
      data.claimantAddress ?? null,
      data.claimantIsMinor ?? false,
      data.claimantIsMinor ? data.guardianName ?? null : null,
      data.claimantIsMinor ? data.guardianDoc ?? null : null,
      data.serviceDetail,
      data.amount ?? null,
      data.detail,
      data.request,
      dueAt,
    ],
  )

  // 2026-11-15: el plazo de respuesta corre desde hoy (Indecopi). Si nadie se
  // entera, se vence sin que nadie lo haya leído.
  notifyAdmins(
    data.kind === 'QUEJA' ? 'Nueva queja en el Libro de Reclamaciones' : 'Nuevo reclamo en el Libro de Reclamaciones',
    `${code}: responde antes del ${dueAt.toLocaleDateString('es-PE', { timeZone: 'America/Lima' })}.`,
    { type: 'admin_claim_new', code },
  ).catch(() => {})

  return { code, dueAt }
}

// ── Obtener reclamo por código ────────────────────────────────
export async function obtenerReclamo(code: string): Promise<Claim | null> {
  return queryOne<Claim>(
    `SELECT id, code, kind, user_id, order_id,
            claimant_name, claimant_doc, claimant_email, claimant_phone, claimant_address,
            claimant_is_minor, guardian_name, guardian_doc,
            service_detail, amount, detail, request,
            fault, resolution, resolved_by, resolved_at,
            due_at, status, created_at
       FROM claims WHERE code = $1`,
    [code],
  )
}

// ── Resolver reclamo ─────────────────────────────────────────
export async function resolverReclamo(
  code: string,
  fault: string,
  resolution: string,
  resolvedBy: string,
): Promise<Claim | null> {
  return queryOne<Claim>(
    `UPDATE claims
        SET fault = $2,
            resolution = $3,
            resolved_by = $4,
            resolved_at = now(),
            status = 'RESPONDIDO'
      WHERE code = $1 AND status = 'ABIERTO'
      RETURNING id, code, kind, user_id, order_id,
                claimant_name, claimant_doc, claimant_email, claimant_phone, claimant_address,
                claimant_is_minor, guardian_name, guardian_doc,
                service_detail, amount, detail, request,
                fault, resolution, resolved_by, resolved_at,
                due_at, status, created_at`,
    [code, fault, resolution, resolvedBy],
  )
}

// ── Listar reclamos (admin) ──────────────────────────────────
export async function listarReclamos(status?: string): Promise<Claim[]> {
  if (status) {
    return query<Claim>(
      `SELECT id, code, kind, user_id, order_id,
              claimant_name, claimant_doc, claimant_email, claimant_phone, claimant_address,
              claimant_is_minor, guardian_name, guardian_doc,
              service_detail, amount, detail, request,
              fault, resolution, resolved_by, resolved_at,
              due_at, status, created_at
         FROM claims
        WHERE status = $1
        ORDER BY created_at DESC`,
      [status],
    )
  }
  return query<Claim>(
    `SELECT id, code, kind, user_id, order_id,
            claimant_name, claimant_doc, claimant_email, claimant_phone, claimant_address,
            claimant_is_minor, guardian_name, guardian_doc,
            service_detail, amount, detail, request,
            fault, resolution, resolved_by, resolved_at,
            due_at, status, created_at
       FROM claims
      ORDER BY created_at DESC`,
  )
}
