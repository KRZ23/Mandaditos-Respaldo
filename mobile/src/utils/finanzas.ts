import { formatCurrency } from './index'
import type { PeriodoFinanzas, FilaRepartidor, FilaComercio, FilaGrupo } from '../types/adminFinance'

/**
 * Utilidades de la pestaña Finanzas (ciclo 86).
 *
 * Las fechas se calculan en hora de Perú restando cinco horas a UTC, sin
 * `Intl`: Perú no tiene horario de verano, así que el desfase es fijo, y el
 * `Intl` de Hermes no siempre trae las zonas horarias. El teléfono del admin
 * puede estar en cualquier zona; el negocio, no.
 */

const OFFSET_LIMA_MS = 5 * 60 * 60 * 1000

/** `YYYY-MM-DD` de una fecha UTC vista en Lima. */
function diaLima(d: Date): string {
  return new Date(d.getTime() - OFFSET_LIMA_MS).toISOString().slice(0, 10)
}

/** Suma días a un `YYYY-MM-DD` sin pasar por la zona del teléfono. */
function sumarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export type PresetPeriodo = 'hoy' | '7d' | '30d' | 'mes' | 'mes_pasado'

export const PRESETS: { valor: PresetPeriodo; etiqueta: string }[] = [
  { valor: 'hoy', etiqueta: 'Hoy' },
  { valor: '7d', etiqueta: '7 días' },
  { valor: '30d', etiqueta: '30 días' },
  { valor: 'mes', etiqueta: 'Este mes' },
  { valor: 'mes_pasado', etiqueta: 'Mes pasado' },
]

export function periodoDe(preset: PresetPeriodo, ahora = new Date()): PeriodoFinanzas {
  const hoy = diaLima(ahora)
  const inicioMes = `${hoy.slice(0, 8)}01`
  switch (preset) {
    case 'hoy':
      return { from: hoy, to: hoy }
    case '7d':
      return { from: sumarDias(hoy, -6), to: hoy }
    case '30d':
      return { from: sumarDias(hoy, -29), to: hoy }
    case 'mes':
      return { from: inicioMes, to: hoy }
    case 'mes_pasado': {
      const finAnterior = sumarDias(inicioMes, -1)
      return { from: `${finAnterior.slice(0, 8)}01`, to: finAnterior }
    }
  }
}

export const esFecha = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s)

export const soles = (n: number) => formatCurrency(n)

/** "S/ 1.2k" para las tarjetas, donde no cabe el importe entero. */
export function solesCorto(n: number): string {
  if (Math.abs(n) >= 10000) return `S/\u00A0${(n / 1000).toFixed(1)}k`
  return soles(n)
}

/** `dd/mm` para los ejes. */
export const diaCorto = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

// ── Etiquetas ──

export const ETIQUETA_ALERTA_REPARTIDOR: Record<string, string> = {
  paga_y_no_gana: 'Paga turno y no gana',
  sin_turno: 'Sin turno vigente',
  en_revision: 'En revisión',
  docs_por_vencer: 'Documentos por vencer',
  custodia: 'Tiene un encargo sin entregar',
  abandonos: 'Abandonó en las últimas 24 h',
  sin_confirmar: 'Entregas sin confirmar',
}

export const ETIQUETA_ALERTA_COMERCIO: Record<string, string> = {
  sin_cobro: 'Sin cobro: no aparece en Courier',
  qr_sin_confirmar: 'Pago QR por confirmar',
  reembolso_fallido: 'Reembolso fallido',
  tarde: 'Suele tardar más de lo prometido',
}

export const ETIQUETA_METODO: Record<string, string> = {
  YAPE: 'Yape',
  TARJETA: 'Tarjeta',
  QR_MANUAL: 'QR del local',
  PLIN: 'Plin',
  OTRO: 'Otro',
}

// ── CSV ──
// Para cuadrar fuera del teléfono. Separado por comas, con comillas donde haga
// falta y el punto decimal de siempre: es lo que una hoja de cálculo importa sin
// preguntar.

function celda(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function csv(cabecera: string[], filas: unknown[][]): string {
  return [cabecera, ...filas].map((f) => f.map(celda).join(',')).join('\n')
}

export function csvRepartidores(filas: FilaRepartidor[], p: PeriodoFinanzas): string {
  return (
    `Repartidores ${p.from} a ${p.to}\n` +
    csv(
      ['Repartidor', 'Placa', 'Estado', 'Entregas', 'Ganado', 'Mandados', 'Courier', 'Turno pagado',
       'Neto', 'Km', 'Días activos', 'Sin confirmar', 'Abandonos', 'Relevos', 'Calificación', 'Alertas'],
      filas.map((f) => [
        f.nombre, f.placa, f.estadoCuenta, f.entregas, f.ganado.toFixed(2), f.mandados.ganado.toFixed(2),
        f.courier.ganado.toFixed(2), f.turnoPagado.toFixed(2), f.neto.toFixed(2), f.km, f.diasActivos,
        f.sinConfirmar, f.abandonos, f.relevosEntregados, f.calificacion ?? '',
        f.alertas.map((a) => ETIQUETA_ALERTA_REPARTIDOR[a] ?? a).join(' / '),
      ]),
    )
  )
}

export function csvComercios(filas: FilaComercio[], p: PeriodoFinanzas): string {
  return (
    `Comercios ${p.from} a ${p.to}\n` +
    csv(
      ['Comercio', 'Grupo', 'Rubro', 'Estado', 'Cobro', 'Pedidos', 'Pagados', 'Vendido', 'Descuentos',
       'Cobrado', 'Comisión', 'Neto', 'Reembolsos local', 'Reembolsos plataforma', 'Reembolsos fallidos',
       'Prep. prometida', 'Prep. real', '% tarde', 'Tarifas de reparto', 'Alertas'],
      filas.map((f) => [
        f.nombre, f.grupo, f.rubro, f.estado, f.modoCobro, f.pedidos, f.pagados, f.vendido.toFixed(2),
        f.descuentos.toFixed(2), f.cobrado.toFixed(2), f.comision.toFixed(2), f.neto.toFixed(2),
        f.reembolsos.comercio.toFixed(2), f.reembolsos.plataforma.toFixed(2), f.reembolsos.fallidos,
        f.prepPrometida ?? '', f.prepReal ?? '', f.pctTarde ?? '', f.tarifasGeneradas.toFixed(2),
        f.alertas.map((a) => ETIQUETA_ALERTA_COMERCIO[a] ?? a).join(' / '),
      ]),
    )
  )
}

export function csvGrupos(grupos: FilaGrupo[], p: PeriodoFinanzas): string {
  return (
    `Grupos ${p.from} a ${p.to}\n` +
    csv(
      ['Grupo', 'Locales', 'Pedidos', 'Pagados', 'Vendido', 'Cobrado', 'Neto', 'Reembolsos local',
       'Reembolsos plataforma', 'Tarifas de reparto'],
      grupos.map((g) => [
        g.grupo, g.locales.length, g.pedidos, g.pagados, g.vendido.toFixed(2), g.cobrado.toFixed(2),
        g.neto.toFixed(2), g.reembolsos.comercio.toFixed(2), g.reembolsos.plataforma.toFixed(2),
        g.tarifasGeneradas.toFixed(2),
      ]),
    )
  )
}
