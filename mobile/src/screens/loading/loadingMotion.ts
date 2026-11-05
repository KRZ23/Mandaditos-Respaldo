// Motor de movimiento de la pantalla de carga (SPEC §5): funciones puras de
// tiempo → posición, sin interfaz. Son worklets para correr en el hilo de UI
// con Reanimated, y siguen siendo funciones normales en Node, donde las prueba
// `scripts/probar-carga.ts`.
//
// Un solo reloj. La calle, la oscilación y las rayitas no usan `t` directo
// sino una FASE que avanza con el tiempo (`advance`): así pasar al estado lento
// cambia la velocidad sin que nada salte, porque la posición sigue desde donde
// estaba. Los puntos y las frases sí usan `t`: solo existen en el estado normal.

/** Lo que el reloj acumula frame a frame. */
export interface MotionClock {
  /** Segundos desde que arrancó la pantalla. */
  t: number
  /** Cuánto bajó la calle, en dp, ya reducido a un tile. */
  road: number
  /** Fase de la oscilación, en ciclos (0..1). */
  sway: number
  /** Fase global de las rayitas, en segundos del periodo NORMAL equivalente. */
  streak: number
}

export const initialClock = (): MotionClock => ({ t: 0, road: 0, sway: 0, streak: 0 })

/** Módulo que siempre devuelve un valor en [0, m). */
export function mod(a: number, m: number): number {
  'worklet'
  return ((a % m) + m) % m
}

function lerp(a: number, b: number, p: number): number {
  'worklet'
  return a + (b - a) * p
}

/** Curva CSS `ease-in-out` (cubic-bezier .42,0,.58,1) resuelta por bisección. */
export function easeInOut(x: number): number {
  'worklet'
  if (x <= 0) return 0
  if (x >= 1) return 1
  let lo = 0
  let hi = 1
  let u = x
  for (let i = 0; i < 20; i++) {
    u = (lo + hi) / 2
    const bx = 3 * (1 - u) * (1 - u) * u * 0.42 + 3 * (1 - u) * u * u * 0.58 + u * u * u
    if (bx < x) lo = u
    else hi = u
  }
  return 3 * (1 - u) * u * u + u * u * u
}

/**
 * Avanza el reloj `dt` segundos.
 * @param roadSpeed  dp por segundo de la calle (tileH / roadSeconds)
 * @param swayPeriod periodo de la oscilación, en segundos
 * @param streakRate velocidad de las rayitas relativa a la normal (1 o .5)
 */
export function advance(
  c: MotionClock,
  dt: number,
  roadSpeed: number,
  tileHeight: number,
  swayPeriod: number,
  streakRate: number,
): MotionClock {
  'worklet'
  return {
    t: c.t + dt,
    road: mod(c.road + dt * roadSpeed, tileHeight),
    sway: mod(c.sway + dt / swayPeriod, 1),
    streak: c.streak + dt * streakRate,
  }
}

/** Calle: `(t·v) mod tileH`. Con velocidad constante, igual a lo que acumula `advance`. */
export function roadOffset(t: number, speed: number, tileHeight: number): number {
  'worklet'
  return mod(t * speed, tileHeight)
}

/**
 * Oscilación de la moto. La referencia CSS va de −A (0 %) a +A (50 %) con
 * ease-in-out; `−A·cos(2π·fase)` es la misma curva en forma cerrada.
 * Devuelve desplazamiento en dp y giro en grados.
 */
export function swayAt(phase: number, amplitude: number, tiltDeg: number): { x: number; rotate: number } {
  'worklet'
  const c = Math.cos(2 * Math.PI * phase)
  return { x: -amplitude * c, rotate: -tiltDeg * c }
}

/**
 * Una rayita de velocidad. `phaseSeconds` es la fase global medida en segundos
 * del periodo normal (0.9 s), y `delay` también: así el estado lento (que
 * avanza a la mitad) conserva el escalonado 0 / ⅓ / ⅔ del periodo.
 */
export function streakAt(
  phaseSeconds: number,
  delay: number,
  period: number,
  from: number,
  to: number,
): { y: number; opacity: number } {
  'worklet'
  if (phaseSeconds < delay) return { y: from, opacity: 0 }
  const p = mod(phaseSeconds - delay, period) / period
  const opacity = p < 0.25 ? lerp(0, 0.5, p / 0.25) : lerp(0.5, 0, (p - 0.25) / 0.75)
  return { y: lerp(from, to, p), opacity }
}

/** Un punto que pulsa: escala .55 → 1 (40 %) → .55 (80 %) y opacidad .35 → 1 → .35. */
export function dotAt(t: number, delay: number, period: number): { scale: number; opacity: number } {
  'worklet'
  if (t < delay) return { scale: 0.55, opacity: 0.35 }
  const q = mod(t - delay, period) / period
  let k = 0
  if (q < 0.4) k = easeInOut(q / 0.4)
  else if (q < 0.8) k = 1 - easeInOut((q - 0.4) / 0.4)
  return { scale: lerp(0.55, 1, k), opacity: lerp(0.35, 1, k) }
}

/**
 * Una frase que rota. La `k` arranca en `k·step` y se ve ~2.2 s de cada ciclo:
 * entra (0–5 %), se queda (hasta 30 %), sale (30–36 %) y desaparece.
 */
export function phraseAt(t: number, index: number, step: number, cycle: number): { opacity: number; y: number } {
  'worklet'
  const start = index * step
  if (t < start) return { opacity: 0, y: 6 }
  const u = mod(t - start, cycle) / cycle
  if (u < 0.05) {
    const p = u / 0.05
    return { opacity: p, y: lerp(6, 0, p) }
  }
  if (u < 0.3) return { opacity: 1, y: 0 }
  if (u < 0.36) {
    const p = (u - 0.3) / 0.06
    return { opacity: 1 - p, y: lerp(0, -6, p) }
  }
  return { opacity: 0, y: -6 }
}

/** Modo "reducir movimiento" (SPEC §5): todo quieto y legible. */
export const STATIC_POSE = {
  road: 0,
  sway: { x: 0, rotate: 0 },
  streakOpacity: 0.3,
  dot: { scale: 1, opacity: 0.7 },
} as const
