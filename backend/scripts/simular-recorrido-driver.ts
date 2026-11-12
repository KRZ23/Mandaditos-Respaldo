/**
 * GPS de un simulador iOS siguiendo un mandado LOCAL, sin cambiar estados.
 * Desde backend: node --import tsx scripts/simular-recorrido-driver.ts <UDID> <ORDER_ID> <DRIVER_ID>
 * Ctrl+C detiene el recorrido conservando la última posición.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import dotenv from 'dotenv'

async function main() {
  const [device, orderId, driverId] = process.argv.slice(2)
  const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
  if (![device, orderId, driverId].every(v => v && uuid.test(v))) throw Error('Faltan UDID, pedido y repartidor (UUID)')
  const backend = resolve(import.meta.dirname, '..')
  dotenv.config({ path: resolve(backend, '.env') })
  const local = dotenv.parse(readFileSync(resolve(backend, '.env.docker')))
  const url = new URL(process.env.DATABASE_URL!)
  if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.port !== local.PGPORT ||
      decodeURIComponent(url.pathname.slice(1)) !== local.POSTGRES_DB ||
      decodeURIComponent(url.username) !== (local.PGUSER || local.POSTGRES_USER) ||
      decodeURIComponent(url.password) !== local.POSTGRES_PASSWORD) throw Error('Solo se permite la base Docker local')
  const { pool } = await import('../src/db')
  const run = promisify(execFile)
  const devices = JSON.parse((await run('xcrun', ['simctl', 'list', 'devices', 'booted', '--json'])).stdout)
  if (!Object.values(devices.devices).flat().some((d: any) => d.udid === device)) throw Error('El simulador indicado no está encendido')
  let stop = false
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { stop = true })
  let phase = ''
  let last: [number, number] | null = null
  let started = false
  const point = (lat: unknown, lng: unknown): [number, number] => {
    if (lat == null || lng == null) throw Error('Faltan coordenadas reales para simular')
    const p: [number, number] = [Number(lat), Number(lng)]
    if (!p.every(Number.isFinite) || Math.abs(p[0]) > 90 || Math.abs(p[1]) > 180) throw Error('Coordenadas inválidas')
    return p
  }
  try {
    const expires = Date.now() + 60 * 60_000
    while (!stop && Date.now() < expires) {
      const { rows: [o] } = await pool.query(`SELECT o.status,o.pickup_lat,o.pickup_lng,o.delivery_lat,o.delivery_lng,
        o.handoff_lat,o.handoff_lng,o.handoff_from_driver_id,d.driver_id,d.status AS delivery_status,g.last_lat,g.last_lng
        FROM orders o
        LEFT JOIN deliveries d ON d.order_id=o.id AND d.released_at IS NULL AND d.driver_id=$2
        LEFT JOIN driver_gps_track g ON g.driver_id=$2
        WHERE o.id=$1`, [orderId, driverId])
      if (!o) {
        console.log('El pedido ya no existe. Simulación detenida.')
        break
      }
      if (o.status === 'PENDING_ASSIGNMENT') {
        if (phase !== 'ESPERA_ASIGNACION') console.log('Pedido buscando repartidor. Esperando que vuelvan a asignarlo a Carlos.')
        phase = 'ESPERA_ASIGNACION'
        await delay(3_000)
        continue
      }
      if (!['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(o.status) || o.driver_id !== driverId) {
        console.log('El mandado terminó o dejó de estar asignado. Simulación detenida.')
        break
      }
      last = point(o.last_lat, o.last_lng)
      const next = o.status === 'ASSIGNED' ? 'RECOJO' : o.status === 'IN_TRANSIT' && o.delivery_status !== 'ARRIVED_TO_DROPOFF' ? 'ENTREGA' : 'ESPERA'
      if (next !== phase) {
        if (next === 'ESPERA') {
          await run('xcrun', ['simctl', 'location', device, 'set', last.join(',')])
          console.log('En el punto. Esperando tu confirmación en la app.')
        } else {
          const destination = next === 'RECOJO'
            ? o.handoff_from_driver_id ? point(o.handoff_lat, o.handoff_lng) : point(o.pickup_lat, o.pickup_lng)
            : point(o.delivery_lat, o.delivery_lng)
          const response = await fetch(`https://router.project-osrm.org/route/v1/driving/${last[1]},${last[0]};${destination[1]},${destination[0]}?overview=full&geometries=geojson`, { signal: AbortSignal.timeout(15_000) })
          if (!response.ok) throw Error(`No se pudo calcular la ruta: HTTP ${response.status}`)
          const data = await response.json() as { routes?: { geometry: { coordinates: number[][] } }[] }
          const streets = data.routes?.[0]?.geometry.coordinates
          if (!streets?.length) throw Error('No hay ruta por calles hasta el destino')
          const waypoints = [last, ...streets.map(([lng, lat]) => point(lat, lng)), destination]
          await run('xcrun', ['simctl', 'location', device, 'start', '--speed=8', '--interval=1', '--', ...waypoints.map(p => p.join(','))])
          started = true
          console.log(`GPS en movimiento hacia ${next.toLowerCase()}. Esperará el cambio de etapa para continuar.`)
        }
        phase = next
      }
      await delay(3_000)
    }
  } finally {
    if (started && last) await run('xcrun', ['simctl', 'location', device, 'set', last.join(',')]).catch(() => {})
    await pool.end()
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
