// ============================================================
// MANDADITOS SAC - Precio del mandado (ciclo 19)
// ============================================================
// Modelo de recojo: el cliente paga una sola cosa, la tarifa del repartidor.
// No hay presupuesto de producto ni dinero adelantado, así que
// `delivery_fee` es el precio total del servicio.
//
// Fuente única del rango y de la fórmula. Antes el rango vivía duplicado
// entre `errandDraftStore.ts` y un literal en `PUT /orders/:id/fee`, y la
// fórmula del pago estaba copiada en cuatro sitios (dos acá, dos en SQL).

/**
 * D1 — la comisión se acuerda y se cobra fuera de la app. La plataforma no
 * retiene nada hoy (el cobro es 100% externo: efectivo, Yape o Plin directo
 * al repartidor), así que registrar una comisión sería anotar una deuda que
 * nadie cobra. Queda parametrizada para el día que sí se cobre por dentro.
 */
export const PLATFORM_COMMISSION_RATE = Number(process.env.PLATFORM_COMMISSION_RATE ?? 0)

/**
 * D2 — mínimo S/3, sin tope. El techo de S/50 tenía sentido cuando la tarifa
 * era el extra sobre una compra; como precio del servicio solo impediría que
 * alguien pague más por un encargo urgente o pesado.
 */
export const MIN_FEE = Number(process.env.MIN_FEE ?? 3)
export const DEFAULT_FEE = Number(process.env.DEFAULT_FEE ?? 5)

/** El stepper del cliente se mueve de S/0.50 en S/0.50. */
export function roundFee(fee: number): number {
  return Math.round(fee * 2) / 2
}

export interface OrderPricing {
  totalAmount: number
  platformCommission: number
  driverEarnings: number
}

/**
 * Con `PLATFORM_COMMISSION_RATE = 0`: total = ganancia = tarifa, comisión 0.
 * La identidad `comisión + ganancia === total` se cumple para cualquier tasa
 * — la fórmula vieja no la cumplía (sumaba el presupuesto al total pero
 * dejaba la ganancia en la tarifa sola).
 */
export function priceOrder(deliveryFee: number): OrderPricing {
  const platformCommission = Math.round(deliveryFee * PLATFORM_COMMISSION_RATE * 100) / 100
  return {
    totalAmount: deliveryFee,
    platformCommission,
    driverEarnings: Math.round((deliveryFee - platformCommission) * 100) / 100,
  }
}
