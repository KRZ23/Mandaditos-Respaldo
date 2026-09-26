import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { requireAuth } from '../middleware/auth'
import { haversineM } from '../services/geofence'
import { bandaDeTarifa, kmCobrables } from '../config/pricing'
import { AVERAGE_SPEED_KMH } from '../config/bids'

// ============================================================
// Precio sugerido (ciclo 70)
// ============================================================
// La app pregunta ANTES de que el pedido exista: el cliente todavía está
// moviendo el mapa y necesita ver con qué número arranca.
//
// La distancia la calcula el servidor a propósito. El piso depende de los
// kilómetros, así que si el km lo mandara la app, cualquiera podría bajarlo
// enviando una distancia menor. Se devuelve el `km` que se usó para que el
// badge muestre ese mismo y no haya dos verdades.

const router = Router()

const punto = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
})

const quoteSchema = z.object({
  pickup: punto,
  delivery: punto,
  /**
   * Ciclo 73: los kilómetros de la ruta real que la app ya dibujó.
   *
   * Opcional: sin ella se estima con la línea recta por un factor. Cuando
   * llega, el servidor la acota contra la recta antes de usarla — ver
   * `kmCobrables`.
   */
  routeKm: z.number().positive().max(200).optional(),
})

/** Kilómetros de calle entre dos puntos, y los minutos que toma recorrerlos. */
export function recorrido(
  pickup: { lat: number; lng: number },
  delivery: { lat: number; lng: number },
  kmDeclarado?: number | null,
): { km: number; min: number } {
  const km = kmCobrables(haversineM(pickup, delivery) / 1000, kmDeclarado)
  return {
    km,
    min: Math.max(1, Math.round((km / AVERAGE_SPEED_KMH) * 60)),
  }
}

router.post('/pricing/quote', requireAuth, (req: Request, res: Response) => {
  const parsed = quoteSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.errors[0].message })
    return
  }

  const { km, min } = recorrido(parsed.data.pickup, parsed.data.delivery, parsed.data.routeKm)
  res.json({ ...bandaDeTarifa(km), minutos: min })
})

export default router
