#!/usr/bin/env node
// KPIs de incidentes (MTTA, MTTR, SLA) a partir de docs/operacion/incidentes.csv.
//   node docs/operacion/kpis.mjs
// MTTA = reporte → primer diagnóstico. MTTR = reporte → corrección en producción.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** SLA por prioridad, en minutos: [atención, resolución]. */
export const SLA = {
  P1: [15, 4 * 60], P2: [60, 8 * 60], P3: [4 * 60, 2 * 24 * 60], P4: [24 * 60, 14 * 24 * 60],
}

function leerCsv(ruta) {
  const lineas = readFileSync(ruta, 'utf8').trim().split('\n')
  const cab = lineas.shift().split(',')
  return lineas.map((l) => {
    const v = []
    let campo = '', comillas = false
    for (const c of l) {
      if (c === '"') comillas = !comillas
      else if (c === ',' && !comillas) { v.push(campo); campo = '' }
      else campo += c
    }
    v.push(campo)
    return Object.fromEntries(cab.map((k, i) => [k, v[i]]))
  })
}

const min = (a, b) => (Date.parse(b) - Date.parse(a)) / 60000
export const fmt = (m) => (m < 1 ? `${Math.round(m * 60)} s` : m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`)
export const lima = (iso) => new Date(iso).toLocaleString('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Incidentes con sus KPI calculados, y el resumen. */
export function calcular(ruta = fileURLToPath(new URL('./incidentes.csv', import.meta.url))) {
  const incidentes = leerCsv(ruta).map((f) => {
    const mtta = min(f.reportado_utc, f.diagnostico_utc), mttr = min(f.reportado_utc, f.resuelto_utc)
    const [la, lr] = SLA[f.prioridad]
    return { ...f, mtta, mttr, slaAtencion: mtta <= la, slaResolucion: mttr <= lr }
  })
  const n = incidentes.length
  return {
    incidentes,
    resumen: {
      n,
      mtta: incidentes.reduce((s, i) => s + i.mtta, 0) / n,
      mttr: incidentes.reduce((s, i) => s + i.mttr, 0) / n,
      slaAtencion: incidentes.filter((i) => i.slaAtencion).length,
      slaResolucion: incidentes.filter((i) => i.slaResolucion).length,
    },
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { incidentes, resumen: r } = calcular()
  console.log('| ID | Prioridad | Reportado (Lima) | MTTA | MTTR | SLA atención | SLA resolución |')
  console.log('|---|---|---|---|---|---|---|')
  for (const i of incidentes) {
    console.log(`| ${i.id} | ${i.prioridad} | ${lima(i.reportado_utc)} | ${fmt(i.mtta)} | ${fmt(i.mttr)} | ${i.slaAtencion ? 'Cumple' : 'No cumple'} | ${i.slaResolucion ? 'Cumple' : 'No cumple'} |`)
  }
  console.log(`\nMTTA promedio: ${fmt(r.mtta)} · MTTR promedio: ${fmt(r.mttr)} · SLA de atención: ${r.slaAtencion}/${r.n} · SLA de resolución: ${r.slaResolucion}/${r.n}`)
}
