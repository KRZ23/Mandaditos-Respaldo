// ============================================================
// RoamEngine: el repartidor que pasea por las calles del login
// ============================================================
// Lógica pura, sin UI (SPEC §3). Traducción de `boot()` en
// `docs/login_handoff/reference/01_login.html`, que es la versión probada:
// nunca sale de las calles y nunca da media vuelta.
//
// Todas las funciones son worklets: corren en el hilo de UI cada frame, así
// el repartidor no se traba mientras el usuario escribe. También corren en JS
// normal, que es como las prueba `scripts/probar-roam-engine.ts`.
//
// El estado es inmutable: cada paso devuelve un objeto nuevo y solo copia los
// arreglos cuando el camino se extiende o se recorta (≈ una vez por cuadra).
// Así no hay sorpresas con objetos congelados al cruzar de hilo.

export interface RoamConfig {
  /** x de las calles verticales. */
  V: number[]
  /** y de las calles horizontales. */
  H: number[]
  /** `allowed[i * H.length + j]`: si el cruce (i, j) existe. */
  allowed: boolean[]
  /** Radio de las esquinas. */
  R: number
  /** px/s a velocidad ×1. */
  speed: number
  /** Camino que tiene que haber siempre por delante. */
  lookahead: number
  /** Distancia inicial sobre el camino. */
  startS: number
  /** Distancia hacia atrás y hacia adelante para medir el rumbo. */
  headingSpan: number
}

export interface RoamState {
  /** Puntos del camino (x e y por separado: arreglos planos). */
  px: number[]
  py: number[]
  /** Longitud acumulada hasta cada punto. */
  L: number[]
  /** Cruces visitados, aplanados: [i0, j0, i1, j1, …]. Como mucho 40. */
  seq: number[]
  /** Distancia recorrida sobre el camino. */
  s: number
}

export type Rng = () => number

const MAX_SEQ = 40
/** Puntos que se pueden quedar atrás antes de recortar (como la referencia). */
const TRIM_AT = 160
const TRIM_KEEP = 50
/** Paso de muestreo de la estela. */
const TRAIL_STEP = 6

// ---------- Configuración ----------

/**
 * Arma la configuración del grafo. `exclude` recibe el cruce y dice si sobra
 * (el mar, o lo que queda fuera de la pantalla en tablet).
 */
export function makeConfig(
  base: Omit<RoamConfig, 'allowed'>,
  exclude: (i: number, j: number, x: number, y: number) => boolean,
): RoamConfig {
  const allowed: boolean[] = []
  for (let i = 0; i < base.V.length; i++) {
    for (let j = 0; j < base.H.length; j++) {
      allowed.push(!exclude(i, j, base.V[i], base.H[j]))
    }
  }
  return { ...base, allowed }
}

function ok(cfg: RoamConfig, i: number, j: number): boolean {
  'worklet'
  return i >= 0 && i < cfg.V.length && j >= 0 && j < cfg.H.length && cfg.allowed[i * cfg.H.length + j]
}

function neighbors(cfg: RoamConfig, i: number, j: number): number[] {
  'worklet'
  const out: number[] = []
  const cand = [i + 1, j, i - 1, j, i, j + 1, i, j - 1]
  for (let k = 0; k < 8; k += 2) {
    if (ok(cfg, cand[k], cand[k + 1])) out.push(cand[k], cand[k + 1])
  }
  return out
}

function rand(rng?: Rng): number {
  'worklet'
  return rng ? rng() : Math.random()
}

// ---------- Construcción del camino ----------

function pushPoint(px: number[], py: number[], L: number[], x: number, y: number): void {
  'worklet'
  const n = px.length
  if (n) {
    const dx = x - px[n - 1]
    const dy = y - py[n - 1]
    const d = Math.sqrt(dx * dx + dy * dy)
    if (d < 0.01) return
    L.push(L[n - 1] + d)
  } else {
    L.push(0)
  }
  px.push(x)
  py.push(y)
}

/**
 * En cada cruce, una calle al azar: nunca la de vuelta (salvo que sea la única
 * salida) y seguir recto pesa el doble.
 */
function pickNext(cfg: RoamConfig, seq: number[], rng?: Rng): number[] {
  'worklet'
  const n = seq.length
  const li = seq[n - 2]
  const lj = seq[n - 1]
  const hasBefore = n >= 4
  const bi = hasBefore ? seq[n - 4] : -99
  const bj = hasBefore ? seq[n - 3] : -99
  const c = neighbors(cfg, li, lj)
  const pool: number[] = []
  for (let k = 0; k < c.length; k += 2) {
    const pi = c[k]
    const pj = c[k + 1]
    if (hasBefore && pi === bi && pj === bj) continue
    pool.push(pi, pj)
    if (hasBefore && pi - li === li - bi && pj - lj === lj - bj) pool.push(pi, pj)
  }
  const from = pool.length ? pool : c
  const pick = Math.floor(rand(rng) * (from.length / 2)) * 2
  return [from[pick], from[pick + 1]]
}

/** Agrega el siguiente cruce al camino, con la esquina redondeada si dobla. */
function extend(cfg: RoamConfig, st: RoamState, rng?: Rng): RoamState {
  'worklet'
  const px = st.px.slice()
  const py = st.py.slice()
  const L = st.L.slice()
  const seq = st.seq.slice()
  const next = pickNext(cfg, seq, rng)
  seq.push(next[0], next[1])
  const n = seq.length
  // a → b → c: los tres últimos cruces; se dibuja hasta b.
  const ax0 = cfg.V[seq[n - 6]]
  const ay0 = cfg.H[seq[n - 5]]
  const bx = cfg.V[seq[n - 4]]
  const by = cfg.H[seq[n - 3]]
  const cx = cfg.V[seq[n - 2]]
  const cy = cfg.H[seq[n - 1]]
  const d1x = Math.sign(bx - ax0)
  const d1y = Math.sign(by - ay0)
  const d2x = Math.sign(cx - bx)
  const d2y = Math.sign(cy - by)
  while (seq.length > MAX_SEQ * 2) seq.splice(0, 2)

  if (d1x === d2x && d1y === d2y) {
    pushPoint(px, py, L, bx, by)
  } else {
    const ax = bx - d1x * cfg.R
    const ay = by - d1y * cfg.R
    const ex = bx + d2x * cfg.R
    const ey = by + d2y * cfg.R
    pushPoint(px, py, L, ax, ay)
    for (let t = 1; t <= 8; t++) {
      const u = t / 8
      const w = 1 - u
      pushPoint(px, py, L, w * w * ax + 2 * w * u * bx + u * u * ex, w * w * ay + 2 * w * u * by + u * u * ey)
    }
  }
  return { px, py, L, seq, s: st.s }
}

/** Estado inicial: un cruce cualquiera y un vecino cualquiera. Cada apertura es distinta. */
export function createRoam(cfg: RoamConfig, rng?: Rng): RoamState {
  'worklet'
  const all: number[] = []
  for (let i = 0; i < cfg.V.length; i++) {
    for (let j = 0; j < cfg.H.length; j++) if (ok(cfg, i, j)) all.push(i, j)
  }
  const k = Math.floor(rand(rng) * (all.length / 2)) * 2
  const i0 = all[k]
  const j0 = all[k + 1]
  const nb = neighbors(cfg, i0, j0)
  const m = Math.floor(rand(rng) * (nb.length / 2)) * 2
  let st: RoamState = { px: [], py: [], L: [], seq: [i0, j0, nb[m], nb[m + 1]], s: cfg.startS }
  pushPoint(st.px, st.py, st.L, cfg.V[i0], cfg.H[j0])
  const minLen = Math.max(400, cfg.lookahead + cfg.startS + 60)
  while (st.L[st.L.length - 1] < minLen) st = extend(cfg, st, rng)
  return st
}

// ---------- Avance ----------

/** Índice del último punto con L ≤ q (búsqueda binaria). */
function indexAt(L: number[], q: number): number {
  'worklet'
  let lo = 0
  let hi = L.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (L[mid] <= q) lo = mid
    else hi = mid - 1
  }
  return lo
}

/**
 * Avanza `dt` segundos (limitado a 50 ms, como la referencia) a la velocidad
 * por `factor`. Mantiene camino por delante y recorta lo viejo.
 */
export function step(cfg: RoamConfig, st: RoamState, dt: number, factor: number, rng?: Rng): RoamState {
  'worklet'
  const d = Math.min(0.05, Math.max(0, dt))
  let next: RoamState = { px: st.px, py: st.py, L: st.L, seq: st.seq, s: st.s + d * cfg.speed * factor }
  while (next.L[next.L.length - 1] - next.s < cfg.lookahead) next = extend(cfg, next, rng)

  const idx = indexAt(next.L, next.s)
  if (idx > TRIM_AT) {
    const cut = idx - TRIM_KEEP
    const base = next.L[cut]
    const L = next.L.slice(cut)
    for (let j = 0; j < L.length; j++) L[j] -= base
    next = { px: next.px.slice(cut), py: next.py.slice(cut), L, seq: next.seq, s: next.s - base }
  }
  return next
}

// ---------- Lectura ----------

/** Punto del camino a la distancia `q`. */
export function pointAt(st: RoamState, q: number): { x: number; y: number } {
  'worklet'
  const n = st.px.length
  if (q <= 0) return { x: st.px[0], y: st.py[0] }
  if (q >= st.L[n - 1]) return { x: st.px[n - 1], y: st.py[n - 1] }
  const i = Math.min(indexAt(st.L, q), n - 2)
  const f = (q - st.L[i]) / (st.L[i + 1] - st.L[i])
  return { x: st.px[i] + (st.px[i + 1] - st.px[i]) * f, y: st.py[i] + (st.py[i + 1] - st.py[i]) * f }
}

/**
 * Rotación del sprite en radianes. El dibujo mira hacia arriba, así que es el
 * ángulo del rumbo más 90°.
 */
export function headingAt(cfg: RoamConfig, st: RoamState, q: number): number {
  'worklet'
  const a = pointAt(st, q - cfg.headingSpan)
  const b = pointAt(st, q + cfg.headingSpan)
  return Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2
}

/** La estela: una polilínea desde `len` px atrás hasta el repartidor. */
export function trailPath(st: RoamState, len: number): string {
  'worklet'
  const q1 = st.s
  const q0 = Math.max(0, q1 - len)
  let d = ''
  for (let q = q0; q < q1; q += TRAIL_STEP) {
    const t = pointAt(st, q)
    d += (d ? 'L' : 'M') + t.x.toFixed(1) + ' ' + t.y.toFixed(1)
  }
  const e = pointAt(st, q1)
  return d + (d ? 'L' : 'M') + e.x.toFixed(1) + ' ' + e.y.toFixed(1)
}
