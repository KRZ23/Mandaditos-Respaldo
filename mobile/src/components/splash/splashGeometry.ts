// ============================================================
// Splash animado: geometría, mapa y línea de tiempo
// ============================================================
// Traducción de `docs/splash/splash_mandaditos.html`, que es la referencia
// exacta. Todo vive en un lienzo lógico de 430×932; la pantalla lo escala con
// una sola escala uniforme (`viewportFor`).
//
// Las funciones marcadas con 'worklet' corren en el hilo de UI cada frame:
// la animación no depende de que el hilo de JS esté libre, y al arrancar no
// lo está (restaurar sesión, sockets, push).

export const CANVAS_W = 430
export const CANVAS_H = 932
const MAX_SCALE = 1.35

// --- Paleta del splash (es una pantalla de marca: no sigue al tema) ---
export const SPLASH_COLORS = {
  white: '#FFFFFF',
  cream: '#FFF1EA',
  navy: '#1A1853',
  orange: '#F15A24',
  b1: '#ECE7E2',
  b2: '#F2EEEA',
  b3: '#E6E0DA',
  park: '#DDF1EC',
  tree: '#BFE3DA',
  sea: '#D3ECF9',
  sand: '#F4E8D8',
  edge: '#DCD5CF',
  dash: '#E9E3DE',
} as const

// --- Ruta ---
// La misma avenida de la referencia, con 80 px más de recta en cada punta:
// en una tablet con la escala topada se ve algo más que el lienzo y la moto
// tiene que nacer y morir fuera de pantalla con margen.
const START_Y = 1090
const END_Y = -170
const EXTRA = 80 + 80 // lo que se agregó respecto de la referencia (1010 → -90)
const FINAL_STRAIGHT = 310 - END_Y // la recta final: de y=310 a la salida

export const ROUTE_D =
  `M215 ${START_Y} L215 850 C215 760 150 760 150 670 C150 580 280 580 280 490 ` +
  `C280 400 215 400 215 310 L215 ${END_Y}`

type Pt = [number, number]
const SEGMENTS: Pt[][] = [
  [[215, START_Y], [215, 850]],
  [[215, 850], [215, 760], [150, 760], [150, 670]],
  [[150, 670], [150, 580], [280, 580], [280, 490]],
  [[280, 490], [280, 400], [215, 400], [215, 310]],
  [[215, 310], [215, END_Y]],
]

const ROUTE_STEP = 2 // px de lienzo entre muestras

export interface RouteTable {
  xs: number[]
  ys: number[]
  length: number
  step: number
}

/** Muestrea la ruta a paso de arco constante: el equivalente de `getPointAtLength`. */
function buildRoute(): RouteTable {
  const dense: Pt[] = [[215, START_Y]]
  for (const seg of SEGMENTS) {
    if (seg.length === 2) {
      const [a, b] = seg
      const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]))
      for (let i = 1; i <= n; i++) {
        const u = i / n
        dense.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u])
      }
    } else {
      const [p0, p1, p2, p3] = seg
      const n = 600
      for (let i = 1; i <= n; i++) {
        const u = i / n
        const v = 1 - u
        const w0 = v * v * v
        const w1 = 3 * v * v * u
        const w2 = 3 * v * u * u
        const w3 = u * u * u
        dense.push([
          w0 * p0[0] + w1 * p1[0] + w2 * p2[0] + w3 * p3[0],
          w0 * p0[1] + w1 * p1[1] + w2 * p2[1] + w3 * p3[1],
        ])
      }
    }
  }
  const cum = [0]
  for (let i = 1; i < dense.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]))
  }
  const length = cum[cum.length - 1]
  const xs: number[] = []
  const ys: number[] = []
  let j = 0
  for (let s = 0; s <= length + ROUTE_STEP; s += ROUTE_STEP) {
    const target = Math.min(s, length)
    while (j < cum.length - 2 && cum[j + 1] < target) j++
    const span = cum[j + 1] - cum[j] || 1
    const f = (target - cum[j]) / span
    xs.push(dense[j][0] + (dense[j + 1][0] - dense[j][0]) * f)
    ys.push(dense[j][1] + (dense[j + 1][1] - dense[j][1]) * f)
  }
  return { xs, ys, length, step: ROUTE_STEP }
}

export const ROUTE = buildRoute()

// --- Easing (worklets) ---
export function clamp01(x: number): number {
  'worklet'
  return Math.min(1, Math.max(0, x))
}
export function smooth(u: number): number {
  'worklet'
  return u * u * (3 - 2 * u)
}
export function easeOutBack(x: number): number {
  'worklet'
  const c1 = 1.70158
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2)
}
function easeInOutQuad(x: number): number {
  'worklet'
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2
}

// --- La moto: acelera al arrancar y sigue a velocidad constante ---
const RA = 0.2
const REN = 1 - RA / 2
function ride(u: number): number {
  'worklet'
  return (u < RA ? (u * u) / (2 * RA) : RA / 2 + (u - RA)) / REN
}
function rideV(u: number): number {
  'worklet'
  return u < RA ? u / RA : 1
}

// --- Tiempos fijos de la referencia ---
const T0 = 0.1
// 3.1 s para la ruta de la referencia; con la ruta alargada se estira lo mismo
// para que la moto vaya a la misma velocidad.
const DUR = 3.1 * (ROUTE.length / (ROUTE.length - EXTRA))
const ZDUR = 1.3
const KMAX = 7.5
const FOCUS_Y = 190
const CAM_CX = 215
const CAM_CY = 466
export const LOGO_D = 0.6
export const TAG_D = 0.5
const MIN_END = 4.3
export const HOLD = 0.9

export interface Timeline {
  zt0: number
  logoT0: number
  tagT0: number
  /** Fin de la animación (sin la pausa). */
  end: number
  /** Fin con la pausa: cuándo se puede pasar a la app. */
  total: number
}

export interface Sample {
  s: number
  x: number
  y: number
  /** Ángulo de la moto en radianes: 0 = mirando hacia arriba. */
  angle: number
  v: number
  k: number
  fy: number
  wash: number
}

function pointAt(route: RouteTable, s: number): Pt {
  'worklet'
  const last = route.xs.length - 1
  const f = Math.min(last, Math.max(0, s / route.step))
  const i = Math.min(last - 1, Math.floor(f))
  const r = f - i
  return [
    route.xs[i] + (route.xs[i + 1] - route.xs[i]) * r,
    route.ys[i] + (route.ys[i + 1] - route.ys[i]) * r,
  ]
}

/** Estado de la escena en el instante `t`. Igual que `sample()` de la referencia. */
export function sampleAt(route: RouteTable, zt0: number, t: number): Sample {
  'worklet'
  const L = route.length
  const u = clamp01((t - T0) / DUR)
  const s = ride(u) * L
  const p = pointAt(route, s)
  const a = pointAt(route, Math.max(0, s - 6))
  const b = pointAt(route, Math.min(L, s + 6))
  // atan2(dx, -dy): el sprite mira hacia arriba, así que 0 rad es "hacia -y".
  const angle = Math.atan2(b[0] - a[0], -(b[1] - a[1]))
  const zt = clamp01((t - zt0) / ZDUR)
  const ze = easeInOutQuad(zt)
  return {
    s,
    x: p[0],
    y: p[1],
    angle,
    v: rideV(u),
    k: Math.pow(KMAX, ze),
    fy: CAM_CY + (FOCUS_Y - CAM_CY) * ze,
    wash: smooth(clamp01((zt - 0.45) / 0.35)),
  }
}

/** Matriz SVG [a b c d e f] de la cámara: translate(215 466) scale(k) translate(-215 -fy). */
export function cameraMatrix(k: number, fy: number): number[] {
  'worklet'
  return [k, 0, 0, k, CAM_CX - CAM_CX * k, CAM_CY - k * fy]
}

// --- Escala de pantalla ---
export interface Viewport {
  scale: number
  ox: number
  oy: number
}

/** Una sola escala uniforme: min(max(ancho/430, alto/932), 1.35), centrada. */
export function viewportFor(width: number, height: number): Viewport {
  const scale = Math.min(Math.max(width / CANVAS_W, height / CANVAS_H), MAX_SCALE)
  return {
    scale,
    ox: (width - CANVAS_W * scale) / 2,
    oy: (height - CANVAS_H * scale) / 2,
  }
}

/**
 * Los instantes que dependen de la ruta y de la pantalla, calculados al cargar.
 * El zoom arranca cuando la moto toma la recta final; el logo entra 0.4 s
 * después del instante exacto en que la moto deja de verse EN ESTA pantalla.
 */
export function buildTimeline(vp: Viewport): Timeline {
  const L = ROUTE.length
  const sStraight = L - FINAL_STRAIGHT
  const zt0 = T0 + ((sStraight / L) * REN + RA / 2) * DUR

  const tExit = T0 + DUR // la moto llega al final de la ruta, fuera de todo
  let te = tExit
  for (let tt = zt0; tt < tExit + 0.6; tt += 0.005) {
    const q = sampleAt(ROUTE, zt0, tt)
    // 58 = la cola del sprite (rueda trasera). Coordenada de pantalla.
    const screenY = vp.oy + vp.scale * (CAM_CY + q.k * (q.y + 58 - q.fy))
    if (screenY < 0) {
      te = tt
      break
    }
  }
  const logoT0 = te + 0.4
  const tagT0 = logoT0 + 0.3
  const end = Math.max(MIN_END, tagT0 + TAG_D)
  return { zt0, logoT0, tagT0, end, total: end + HOLD }
}

// --- Puntos de entrega ---
export const PIN_SCALE = 1.2
export const PINS: { x: number; y: number; t: number }[] = [
  { x: 58, y: 790, t: 0.6 },
  { x: 372, y: 690, t: 1.2 },
  { x: 62, y: 170, t: 1.9 },
]

// --- Mapa ---
// Mismo generador y misma semilla que la referencia: dentro del lienzo las
// manzanas salen idénticas. El área se amplía a x -400..830, y -400..1330
// para que al escalar (tablets) o al hacer zoom no aparezcan bordes vacíos;
// esas manzanas extra se generan DESPUÉS, así no corren la secuencia original.
export const MAP_BOUNDS = { x: -400, y: -400, w: 1230, h: 1730 }

const XS = [-40, 40, 132, 214, 300, 378, 470]
const YS = [-40, 52, 150, 250, 350, 438, 546, 648, 742, 846, 950, 1060]
const XS_EXT = [-400, -310, -220, -130, ...XS, 560, 650, 740, 830]
const YS_EXT = [-400, -310, -220, -130, ...YS, 1160, 1250, 1340]

export interface MapPaths {
  b1: string
  b2: string
  b3: string
  park: string
  tree: string
}

function roundRect(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h / 2)
  const f = (n: number) => n.toFixed(1)
  return (
    `M${f(x + rr)} ${f(y)}H${f(x + w - rr)}A${rr} ${rr} 0 0 1 ${f(x + w)} ${f(y + rr)}` +
    `V${f(y + h - rr)}A${rr} ${rr} 0 0 1 ${f(x + w - rr)} ${f(y + h)}` +
    `H${f(x + rr)}A${rr} ${rr} 0 0 1 ${f(x)} ${f(y + h - rr)}` +
    `V${f(y + rr)}A${rr} ${rr} 0 0 1 ${f(x + rr)} ${f(y)}Z`
  )
}

function circle(cx: number, cy: number, r: number): string {
  return `M${(cx - r).toFixed(1)} ${cy.toFixed(1)}a${r.toFixed(1)} ${r.toFixed(1)} 0 1 0 ${(2 * r).toFixed(1)} 0a${r.toFixed(1)} ${r.toFixed(1)} 0 1 0 ${(-2 * r).toFixed(1)} 0Z`
}

/**
 * Todas las manzanas de un mismo tono van en UN solo path: cinco nodos en vez
 * de cientos de rectángulos, que es lo que hay que redibujar en cada frame del
 * zoom. Sigue siendo vector, así que no se pixela a 7.5×.
 */
function buildMap(): MapPaths {
  let seed = 11
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const out: Record<keyof MapPaths, string[]> = { b1: [], b2: [], b3: [], park: [], tree: [] }
  const tones = ['b1', 'b2', 'b3'] as const
  const G = 12

  const cell = (x0: number, x1: number, y0: number, y1: number) => {
    const x = x0 + G / 2
    const y = y0 + G / 2
    const w = x1 - x0 - G
    const h = y1 - y0 - G
    const r = rnd()
    if (r < 0.12) {
      out.park.push(roundRect(x, y, w, h, 8))
      for (let k = 0; k < 4; k++) {
        const cx = x + 10 + rnd() * (w - 20)
        const cy = y + 10 + rnd() * (h - 20)
        out.tree.push(circle(cx, cy, 5 + rnd() * 4))
      }
    } else if (rnd() < 0.6) {
      const n = rnd() < 0.4 ? 3 : 2
      const gap = 3
      const along = w >= h
      const len = ((along ? w : h) - (n - 1) * gap) / n
      for (let q = 0; q < n; q++) {
        const c = tones[Math.floor(rnd() * 3)]
        if (along) out[c].push(roundRect(x + q * (len + gap), y, len, h, 4))
        else out[c].push(roundRect(x, y + q * (len + gap), w, len, 4))
      }
    } else {
      out[tones[Math.floor(rnd() * 3)]].push(roundRect(x, y, w, h, 6))
    }
  }

  // 1) Las manzanas de la referencia, en su orden.
  for (let i = 0; i < XS.length - 1; i++) {
    for (let j = 0; j < YS.length - 1; j++) cell(XS[i], XS[i + 1], YS[j], YS[j + 1])
  }
  // 2) La ampliación, saltando las celdas que ya existen.
  const inside = (x0: number, y0: number) =>
    x0 >= XS[0] && x0 < XS[XS.length - 1] && y0 >= YS[0] && y0 < YS[YS.length - 1]
  for (let i = 0; i < XS_EXT.length - 1; i++) {
    for (let j = 0; j < YS_EXT.length - 1; j++) {
      if (inside(XS_EXT[i], YS_EXT[j])) continue
      cell(XS_EXT[i], XS_EXT[i + 1], YS_EXT[j], YS_EXT[j + 1])
    }
  }

  return {
    b1: out.b1.join(''),
    b2: out.b2.join(''),
    b3: out.b3.join(''),
    park: out.park.join(''),
    tree: out.tree.join(''),
  }
}

export const MAP = buildMap()

// El mar de la esquina (guiño a Paita), ampliado hasta el borde del mapa.
export const SEA_D =
  'M840 -410 L296 -410 L296 -20 C318 40 296 96 338 142 C372 180 402 196 430 236 L470 250 L840 300 Z'
export const WAVES_D = [
  'M330 26 q14 -8 28 0 t28 0 t28 0',
  'M352 74 q14 -8 28 0 t28 0 t28 0',
  'M392 122 q12 -7 24 0 t24 0',
]
