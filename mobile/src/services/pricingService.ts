import type { ApiService } from './api'

/**
 * Precio sugerido por distancia y hora (ciclo 70).
 *
 * La distancia la calcula el servidor: el piso depende de los kilómetros, así
 * que si la mandara la app, cualquiera podría bajarlo enviando una distancia
 * menor. El `km` que vuelve es el que se usó, y es el que pinta el badge — la
 * línea del mapa puede medir un poco distinto y no importa.
 */

export type BandaHoraria = 'DIURNO' | 'NOCTURNO' | 'MADRUGADA'

export interface BandaDeTarifa {
  km: number
  /** Debajo de esto es difícil que alguien lo tome. */
  piso: number
  sugerido: number
  /** Desde acá se avisa que está ofreciendo más de lo normal. */
  alto: number
  banda: BandaHoraria
  factor: number
  minutos: number
}

interface Punto {
  latitude: number
  longitude: number
}

export class PricingService {
  constructor(private api: ApiService) {}

  async quote(pickup: Punto, delivery: Punto, routeKm?: number): Promise<BandaDeTarifa> {
    return this.api.post<BandaDeTarifa>('/pricing/quote', {
      pickup: { lat: pickup.latitude, lng: pickup.longitude },
      delivery: { lat: delivery.latitude, lng: delivery.longitude },
      routeKm,
    })
  }
}

/** Cómo se lee la oferta actual contra la banda. */
export type EstadoDeOferta = 'bajo' | 'justo' | 'alto'

export function estadoDeOferta(fee: number, banda: BandaDeTarifa | null): EstadoDeOferta {
  if (!banda) return 'justo'
  if (fee < banda.piso) return 'bajo'
  if (fee > banda.alto) return 'alto'
  return 'justo'
}

/** "S/ 1.83 por km". `null` cuando la distancia es demasiado corta para dividir. */
export function porKm(fee: number, banda: BandaDeTarifa | null): number | null {
  if (!banda || banda.km < 0.2) return null
  return Math.round((fee / banda.km) * 100) / 100
}
