// Medidas del banner del login, en coordenadas del lienzo de referencia
// (SPEC §3 teléfono, §4 tablet). 1 px de la referencia = 1 dp antes de escalar.

import type { RoamConfig } from './roamEngine'

export interface BannerGeometry {
  /** Lienzo del banner. */
  w: number
  h: number
  roam: Omit<RoamConfig, 'allowed'>
  /** Punta de cada pin. */
  pins: { x: number; y: number }[]
  pinScale: number
  /** Pulsos: centro = punta + (0, 2); radios de inicio y fin. */
  pulse: { rx0: number; ry0: number; rx1: number; ry1: number }
  rider: { w: number; h: number }
  trail: { width: number; lens: [number, number, number] }
  halo: { x: number; y: number; w: number; h: number }
  logo: { x: number; y: number; w: number }
  tagline: { y: number; size: number; line: number }
  /** Olas al pie del banner (solo tablet; en teléfono van al pie de la hoja). */
  waves?: { h: number }
}

const TRAIL_OPACITY = [0.18, 0.28, 0.5] as const
export { TRAIL_OPACITY }

export const PHONE_ROAM_BASE: Omit<RoamConfig, 'allowed'> = {
  V: [22, 112, 205, 292, 384],
  H: [40, 120, 198, 272],
  R: 13,
  speed: 72,
  lookahead: 260,
  startS: 20,
  headingSpan: 7,
}

export const TABLET_ROAM_BASE: Omit<RoamConfig, 'allowed'> = {
  V: [70, 190, 310, 430, 550],
  H: [60, 180, 300, 420, 540, 660],
  R: 18,
  speed: 96,
  lookahead: 340,
  startS: 28,
  headingSpan: 9,
}

export const PHONE_BANNER: BannerGeometry = {
  w: 402,
  h: 330,
  roam: PHONE_ROAM_BASE,
  pins: [
    { x: 67, y: 172 },
    { x: 338, y: 176 },
    { x: 338, y: 256 },
  ],
  pinScale: 1,
  pulse: { rx0: 8, ry0: 3, rx1: 26, ry1: 10 },
  rider: { w: 30, h: 56 },
  trail: { width: 5, lens: [150, 90, 40] },
  halo: { x: 96, y: 24, w: 210, h: 232 },
  logo: { x: 139, y: 58, w: 123 },
  tagline: { y: 222, size: 15.5, line: 22 },
}

export const TABLET_BANNER: BannerGeometry = {
  w: 620,
  h: 820,
  roam: TABLET_ROAM_BASE,
  pins: [
    { x: 130, y: 272 },
    { x: 490, y: 392 },
    { x: 490, y: 632 },
  ],
  pinScale: 1.21,
  pulse: { rx0: 10, ry0: 4, rx1: 32, ry1: 12 },
  rider: { w: 38, h: 71 },
  trail: { width: 7, lens: [200, 120, 55] },
  halo: { x: 140, y: 60, w: 340, h: 460 },
  logo: { x: 195, y: 130, w: 230 },
  tagline: { y: 442, size: 20, line: 28 },
  waves: { h: 80 },
}

/** Proporción del logo del handoff (782×993). */
export const LOGO_RATIO = 993 / 782

/** Por debajo de esto el reposo del repartidor con "reducir movimiento". */
export const REDUCED_MOTION_S = 60

/** Ciclo de los pulsos y retraso de cada uno (SPEC §3). */
export const PULSE_PERIOD = 2.4
export const PULSE_DELAYS = [0, 0.8, 1.6]
