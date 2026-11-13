// ============================================================
// Sugerir el traspaso al repartidor más cercano (plan 93, fase 3)
// ============================================================
// Cuando un repartidor suelta un mandado, en vez de anunciarlo a toda la flota
// a la vez se le ofrece primero al más cercano que pueda tomarlo, por una
// ventana corta; si no acepta, al siguiente. Si nadie acepta, el mandado pasa a
// la bolsa como URGENTE y los admins pueden asignarlo a mano.
//
// Siempre activo (decisión del 2026-11-12): es cómo funciona el traspaso, no
// una opción. Las variables de abajo solo ajustan cuánto y a cuántos.

const num = (v: string | undefined, def: number) => {
  const n = Number(v)
  return v !== undefined && v !== '' && Number.isFinite(n) && n > 0 ? n : def
}

/** A cuántos repartidores, uno por vez, se le ofrece antes de pasar a urgente. */
export const SUGGEST_MAX_CANDIDATES = Math.floor(num(process.env.SUGGEST_MAX_CANDIDATES, 3))

/** Cuánto tiene cada uno para responder. */
export const SUGGEST_WINDOW_SECONDS = Math.floor(num(process.env.SUGGEST_WINDOW_SECONDS, 60))

/** Hasta qué distancia del punto de recojo se busca. */
export const SUGGEST_RADIUS_KM = num(process.env.SUGGEST_RADIUS_KM, 5)
