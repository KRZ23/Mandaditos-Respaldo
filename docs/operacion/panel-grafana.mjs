#!/usr/bin/env node
// Escribe la fila "Incidentes atendidos" del tablero de Grafana a partir de
// incidentes.csv (mismos cálculos que kpis.mjs). Grafana no tiene dónde leer el
// registro: los datos viajan dentro del tablero, en la fuente TestData (CSV).
//   node docs/operacion/panel-grafana.mjs   → y luego volver a desplegar Grafana
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { calcular, lima } from './kpis.mjs'

const TABLERO = fileURLToPath(new URL('../../infra/monitoring/grafana/dashboards/mandaditos-operacion.json', import.meta.url))
const DS = { type: 'grafana-testdata-datasource', uid: 'testdata' }
const FILA = 'Incidentes atendidos (registro)'

const { incidentes, resumen } = calcular()
const csv = (filas) => filas.map((f) => f.map((v) => (/[",]/.test(String(v)) ? `"${String(v).replace(/"/g, "'")}"` : v)).join(',')).join('\n')
const q = (contenido) => [{ refId: 'A', datasource: DS, scenarioId: 'csv_content', csvContent: contenido }]

const d = JSON.parse(readFileSync(TABLERO, 'utf8'))
// Se reemplaza la fila entera en cada corrida: quitar la anterior y sus paneles.
const inicio = d.panels.findIndex((p) => p.type === 'row' && p.title === FILA)
if (inicio >= 0) d.panels = d.panels.slice(0, inicio)
const y = Math.max(...d.panels.map((p) => p.gridPos.y + p.gridPos.h))
let id = Math.max(...d.panels.map((p) => p.id))

const stat = (titulo, valor, unidad, x, pasos, desc) => ({
  id: ++id, type: 'stat', title: titulo, description: desc, datasource: DS,
  gridPos: { x, y: y + 1, w: 6, h: 5 },
  targets: q(csv([['valor'], [valor]])),
  fieldConfig: { defaults: { unit: unidad, decimals: 1, color: { mode: 'thresholds' }, thresholds: { mode: 'absolute', steps: pasos } }, overrides: [] },
  options: { reduceOptions: { calcs: ['lastNotNull'] }, colorMode: 'background', graphMode: 'none', textMode: 'value' },
})
const verde = [{ color: 'green', value: null }]

d.panels.push(
  { id: ++id, type: 'row', title: FILA, collapsed: false, gridPos: { x: 0, y, w: 24, h: 1 }, panels: [] },
  stat('MTTA promedio', resumen.mtta, 'm', 0, [{ color: 'green', value: null }, { color: 'orange', value: 60 }, { color: 'red', value: 240 }],
    'Del reporte al primer diagnóstico, promedio de los incidentes del registro (docs/operacion/incidentes.csv).'),
  stat('MTTR promedio', resumen.mttr, 'm', 6, [{ color: 'green', value: null }, { color: 'orange', value: 480 }, { color: 'red', value: 2880 }],
    'Del reporte a la corrección en producción, promedio.'),
  stat('SLA de atención cumplido', (100 * resumen.slaAtencion) / resumen.n, 'percent', 12, [{ color: 'red', value: null }, { color: 'orange', value: 80 }, { color: 'green', value: 90 }],
    `${resumen.slaAtencion} de ${resumen.n} incidentes dentro del SLA de atención de su prioridad.`),
  stat('SLA de resolución cumplido', (100 * resumen.slaResolucion) / resumen.n, 'percent', 18, [{ color: 'red', value: null }, { color: 'orange', value: 80 }, { color: 'green', value: 90 }],
    `${resumen.slaResolucion} de ${resumen.n} incidentes dentro del SLA de resolución de su prioridad.`),
  {
    id: ++id, type: 'table', title: 'Registro de incidentes', datasource: DS,
    description: 'Horas reales del reporte, del primer diagnóstico y de la corrección en producción. Fuente: docs/operacion/incidentes.csv.',
    gridPos: { x: 0, y: y + 6, w: 24, h: 4 + incidentes.length },
    targets: q(csv([
      ['ID', 'Prioridad', 'Incidente', 'Reportado (Lima)', 'MTTA (min)', 'MTTR (min)', 'SLA'],
      ...[...incidentes].reverse().map((i) => [i.id, i.prioridad, i.titulo, lima(i.reportado_utc), i.mtta.toFixed(1), i.mttr.toFixed(0),
        i.slaAtencion && i.slaResolucion ? 'Cumple' : 'No cumple']),
    ])),
    fieldConfig: {
      defaults: { custom: { align: 'auto', cellOptions: { type: 'auto' } } },
      overrides: [
        { matcher: { id: 'byName', options: 'Incidente' }, properties: [{ id: 'custom.width', value: 620 }] },
        { matcher: { id: 'byName', options: 'MTTA (min)' }, properties: [{ id: 'unit', value: 'm' }, { id: 'decimals', value: 1 }] },
        { matcher: { id: 'byName', options: 'MTTR (min)' }, properties: [{ id: 'unit', value: 'm' }, { id: 'decimals', value: 0 }] },
        { matcher: { id: 'byName', options: 'SLA' }, properties: [{ id: 'custom.cellOptions', value: { type: 'color-background' } },
          { id: 'mappings', value: [{ type: 'value', options: { Cumple: { color: 'green', index: 0 }, 'No cumple': { color: 'red', index: 1 } } }] }] },
      ],
    },
    options: { showHeader: true, cellHeight: 'sm' },
  },
)
writeFileSync(TABLERO, JSON.stringify(d, null, 2) + '\n')
console.log(`Fila "${FILA}" escrita: ${incidentes.length} incidentes, MTTA ${resumen.mtta.toFixed(1)} min, MTTR ${resumen.mttr.toFixed(0)} min`)
