#!/usr/bin/env node
// KPIs de incidentes (MTTA, MTTR, SLA) a partir de docs/operacion/incidentes.csv.
//   node docs/operacion/kpis.mjs
// MTTA = reporte → primer diagnóstico. MTTR = reporte → corrección en producción.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const SLA = { // minutos: [atención, resolución]
  P1: [15, 4 * 60], P2: [60, 8 * 60], P3: [4 * 60, 2 * 24 * 60], P4: [24 * 60, 14 * 24 * 60],
}
const texto = readFileSync(fileURLToPath(new URL('./incidentes.csv', import.meta.url)), 'utf8').trim().split('\n')
const cab = texto.shift().split(',')
const filas = texto.map((l) => {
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
const min = (a, b) => (Date.parse(b) - Date.parse(a)) / 60000
const fmt = (m) => (m < 1 ? `${Math.round(m * 60)} s` : m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`)
const lima = (iso) => new Date(iso).toLocaleString('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

console.log('| ID | Prioridad | Reportado (Lima) | MTTA | MTTR | SLA atención | SLA resolución |')
console.log('|---|---|---|---|---|---|---|')
let sa = 0, sr = 0, okA = 0, okR = 0
for (const f of filas) {
  const a = min(f.reportado_utc, f.diagnostico_utc), r = min(f.reportado_utc, f.resuelto_utc)
  const [la, lr] = SLA[f.prioridad]
  sa += a; sr += r; if (a <= la) okA++; if (r <= lr) okR++
  console.log(`| ${f.id} | ${f.prioridad} | ${lima(f.reportado_utc)} | ${fmt(a)} | ${fmt(r)} | ${a <= la ? 'Cumple' : 'No cumple'} | ${r <= lr ? 'Cumple' : 'No cumple'} |`)
}
const n = filas.length
console.log(`\nMTTA promedio: ${fmt(sa / n)} · MTTR promedio: ${fmt(sr / n)} · SLA de atención: ${okA}/${n} · SLA de resolución: ${okR}/${n}`)
