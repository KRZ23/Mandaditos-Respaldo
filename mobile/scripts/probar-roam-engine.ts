// Pruebas del motor del repartidor del login (SPEC §3 del handoff).
//
//   cd mobile && npx tsx scripts/probar-roam-engine.ts
//
// Lee el motor real (`src/screens/auth/login/roamEngine.ts`): romperlo hace
// fallar esto. Usa semillas fijas para que cada corrida sea reproducible.

import {
  createRoam,
  headingAt,
  makeConfig,
  pointAt,
  step,
  type RoamConfig,
  type RoamState,
} from '../src/screens/auth/login/roamEngine'
import { PHONE_ROAM_BASE, TABLET_ROAM_BASE } from '../src/screens/auth/login/bannerGeometry'

function mulberry32(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

let fails = 0
const check = (name: string, cond: boolean, detail = '') => {
  console.log(`${cond ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!cond) fails++
}

/** ¿El punto está sobre una calle, o dentro del redondeo de una esquina? */
function onStreet(cfg: RoamConfig, x: number, y: number): boolean {
  const tol = 0.6
  const onV = cfg.V.some((vx) => Math.abs(x - vx) < tol) && y >= Math.min(...cfg.H) - tol && y <= Math.max(...cfg.H) + tol
  const onH = cfg.H.some((hy) => Math.abs(y - hy) < tol) && x >= Math.min(...cfg.V) - tol && x <= Math.max(...cfg.V) + tol
  if (onV || onH) return true
  // Curva de una esquina: dentro del cuadrado de lado R alrededor de un cruce.
  return cfg.V.some((vx) => cfg.H.some((hy) => Math.abs(x - vx) <= cfg.R + tol && Math.abs(y - hy) <= cfg.R + tol))
}

function run(label: string, cfg: RoamConfig, seed: number) {
  console.log(`\n— ${label} (semilla ${seed})`)
  const rng = mulberry32(seed)
  let st: RoamState = createRoam(cfg, rng)
  const dt = 1 / 60
  const seconds = 120
  let offStreet = 0
  let atSea = 0
  let uTurns = 0
  let traveled = 0
  let maxPoints = 0
  let prev = pointAt(st, st.s)
  let prevHeading = headingAt(cfg, st, st.s)
  const [si, sj] = [0, 0]
  const seaX = cfg.V[si]
  const seaY = cfg.H[sj]

  for (let f = 0; f < seconds * 60; f++) {
    st = step(cfg, st, dt, 1, rng)
    const p = pointAt(st, st.s)
    traveled += Math.hypot(p.x - prev.x, p.y - prev.y)
    prev = p
    if (!onStreet(cfg, p.x, p.y)) offStreet++
    if (Math.hypot(p.x - seaX, p.y - seaY) < 1) atSea++
    const h = headingAt(cfg, st, st.s)
    let dh = Math.abs(h - prevHeading) % (2 * Math.PI)
    if (dh > Math.PI) dh = 2 * Math.PI - dh
    if ((dh * 180) / Math.PI > 100) uTurns++
    prevHeading = h
    maxPoints = Math.max(maxPoints, st.px.length)
  }

  check('(a) todas las posiciones caen sobre las calles o en la curva de una esquina', offStreet === 0, `${offStreet} fuera`)
  check('(b) nunca pasa por el cruce (0,0), el mar', atSea === 0, `${atSea} veces`)
  check('(c) nunca da media vuelta (> 100° entre frames)', uTurns === 0, `${uTurns} giros bruscos`)
  const expected = cfg.speed * seconds
  // La distancia en línea recta entre frames es algo menor que el arco en las curvas.
  check('(d) distancia recorrida ≈ SPEED · tiempo', Math.abs(traveled - expected) / expected < 0.02, `${traveled.toFixed(0)} vs ${expected}`)
  check('(e) el camino se recorta y no crece sin límite', maxPoints < 400, `máx. ${maxPoints} puntos`)

  // Velocidad ×2.2 (cargando): recorre 2.2 veces más en el mismo tiempo.
  const rng2 = mulberry32(seed)
  let st2 = createRoam(cfg, rng2)
  let p2 = pointAt(st2, st2.s)
  let fast = 0
  for (let f = 0; f < 600; f++) {
    st2 = step(cfg, st2, dt, 2.2, rng2)
    const q = pointAt(st2, st2.s)
    fast += Math.hypot(q.x - p2.x, q.y - p2.y)
    p2 = q
  }
  const expFast = cfg.speed * 10 * 2.2
  check('(d) a ×2.2 avanza 2.2 veces más', Math.abs(fast - expFast) / expFast < 0.02, `${fast.toFixed(0)} vs ${expFast.toFixed(0)}`)
}

const phone = makeConfig(PHONE_ROAM_BASE, (i, j) => i === 0 && j === 0)
const tablet = makeConfig(TABLET_ROAM_BASE, (i, j) => i === 0 && j === 0)
for (const seed of [1, 7, 42, 2026]) run('teléfono', phone, seed)
for (const seed of [3, 99]) run('tablet', tablet, seed)

// Dos aperturas con semillas distintas no arrancan igual.
const a = createRoam(phone, mulberry32(10))
const b = createRoam(phone, mulberry32(11))
check('cada apertura es distinta', a.seq.join() !== b.seq.join())

console.log(fails ? `\n${fails} prueba(s) fallaron` : '\nTodo bien')
process.exit(fails ? 1 : 0)
