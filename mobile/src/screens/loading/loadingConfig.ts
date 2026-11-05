// Pantalla de carga posterior a la autenticación (docs/carga_handoff/SPEC.md).
//
// Un solo archivo con todo lo ajustable: los tiempos del orquestador y las
// medidas del diseño. Las medidas son las de la referencia (1 px = 1 dp) y la
// pantalla las escala a cada teléfono. La justificación de cada tiempo está en
// docs/loading_states_policy.md §5.

/** La pantalla se ve al menos esto: si todo responde al instante, no parpadea. */
export const LOADING_MIN_VISIBLE_MS = 800
/** Fundido de salida hacia el mapa. */
export const LOADING_FADE_MS = 250
/** Desde aquí pasa al estado "tarda más de lo normal" (las tareas siguen). */
export const SLOW_LOAD_THRESHOLD_MS = 8_000
/** Techo de cada intento de una tarea: un cuelgue se vuelve un fallo reintentable. */
export const TASK_TIMEOUT_MS = 20_000
/** Esperas entre reintentos automáticos de una tarea que falló por red. */
export const TASK_RETRY_DELAYS_MS = [1_000, 2_000, 4_000] as const

/** Desde este ancho se usa el diseño de tablet horizontal. */
export const TABLET_MIN_WIDTH = 840
/** Entre 600 y 839 dp se usa el de teléfono, con este ancho máximo centrado. */
export const PHONE_MAX_CONTENT_WIDTH = 480

export type LoadingMode = 'normal' | 'slow'
export type LoadingDevice = 'phone' | 'tablet'

/** Geometría de referencia por dispositivo (SPEC §3). */
export const LOADING_GEOMETRY = {
  phone: {
    refWidth: 402,
    refHeight: 874,
    tileWidth: 402,
    tileHeight: 400,
    logo: { width: 112, top: 64 },
    rider: { width: 38, height: 71, top: 394, sway: 3 },
    streak: { width: 3, height: 34, xs: [9, 17.5, 26], top: 76, from: -14, to: 54 },
    title: { top: 632, size: 32, line: 36, gap: 8 },
    phrase: { size: 16, line: 22 },
    dots: { top: 726, size: 11, gap: 10 },
    fadeTop: { height: 300 },
    fadeBottom: { normal: { top: 540, solidAt: 0.24 }, slow: { top: 520, solidAt: 0.22 } },
    waves: { height: 64 },
    slow: { top: 596, width: 300, titleSize: 27, titleLine: 31, gap: 10 },
  },
  tablet: {
    refWidth: 1180,
    refHeight: 820,
    tileWidth: 1180,
    tileHeight: 480,
    logo: { width: 150, top: 52 },
    rider: { width: 52, height: 97, top: 347, sway: 4 },
    streak: { width: 4, height: 46, xs: [12, 24, 36], top: 104, from: -18, to: 74 },
    title: { top: 612, size: 40, line: 44, gap: 10 },
    phrase: { size: 20, line: 28 },
    dots: { top: 722, size: 13, gap: 12 },
    fadeTop: { height: 340 },
    fadeBottom: { normal: { top: 500, solidAt: 0.3 }, slow: { top: 500, solidAt: 0.3 } },
    waves: { height: 80 },
    slow: { top: 560, width: 420, titleSize: 34, titleLine: 38, gap: 12 },
  },
} as const

/** Tiempos del movimiento (SPEC §3 y §5). Lo "lento" es el estado 2. */
export const LOADING_TIMING = {
  roadSeconds: { normal: 3.4, slow: 7.4 }, // lo que tarda en bajar un tile entero
  swayPeriod: { normal: 2.2, slow: 3.6 },
  swayTiltDeg: 1.2,
  streakPeriod: { normal: 0.9, slow: 1.8 },
  streakDelays: { normal: [0, 0.3, 0.6], slow: [0, 0.6, 1.2] },
  dotPeriod: 1.2,
  dotDelays: [0, 0.15, 0.3],
  phraseCycle: 7.2,
  phraseStep: 2.4,
} as const

export const LOADING_PHRASES = [
  'Calentando motores…',
  'Revisando las calles de Paita…',
  'Ya casi llegamos…',
] as const

export const LOADING_TEXT = {
  title: 'Cargando',
  slowTitle: 'Esto está tardando más de lo normal',
  slowBody: 'Revisa tu conexión. Seguimos intentando.',
  // Lo que la referencia logra con `text-wrap: balance`, que React Native no
  // tiene en iOS: el corte de línea, fijo. El lector anuncia los de arriba.
  slowTitleLines: 'Esto está tardando\nmás de lo normal',
  slowBodyLines: 'Revisa tu conexión.\nSeguimos intentando.',
  retry: 'Reintentar',
} as const
