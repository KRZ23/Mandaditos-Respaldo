// ============================================================
// Tarifa de servicio: la comisión de la pasarela, a cargo de quien paga
// ============================================================
// En Split 1:1 el cobro entra a la cuenta del comercio y Mercado Pago le
// descuenta su comisión ANTES de acreditarle (`fee_details[].fee_payer =
// 'collector'`). Sin más, el comercio recibe menos que el precio de su carta.
//
// Para que reciba el precio completo se le cobra al cliente un poco más, y ese
// poco más es exactamente la comisión. Medido en el sandbox (pagos de S/8, S/16
// y S/20, tarjeta y Yape): comisión = S/1.00 fijo + 3.5 %, ambos con IGV (18 %),
// o sea S/1.18 + 4.13 %. Como el porcentaje se aplica sobre el TOTAL cobrado y
// no sobre la comida, el total se despeja así:
//
//     total = (comida + fijo) / (1 − tasa)
//
// Sumar `comida × tasa` no alcanza: la comisión también cobraría sobre sí misma.
//
// Es UNA sola tarifa para tarjeta y Yape (en el sandbox valen lo mismo) y no
// depende de qué eligió el cliente: un recargo distinto por medio de pago es lo
// que Indecopi sanciona. Los valores son los del sandbox; al pasar a producción
// se confirman con un cobro real y se corrigen por variable de entorno.

const num = (v: string | undefined, def: number) => {
  const n = Number(v)
  return v !== undefined && v !== '' && Number.isFinite(n) ? n : def
}

export const GATEWAY_FEE_ENABLED = process.env.GATEWAY_FEE_ENABLED !== 'false'
/** Tasa efectiva con IGV incluido: 3.5 % × 1.18. */
export const GATEWAY_FEE_RATE = num(process.env.GATEWAY_FEE_RATE, 0.0413)
/** Parte fija con IGV incluido: S/1.00 × 1.18. */
export const GATEWAY_FEE_FIXED = num(process.env.GATEWAY_FEE_FIXED, 1.18)

const redondear = (n: number) => Math.round(n * 100) / 100

export interface CargoConPasarela {
  /** Lo que se le cobra al cliente: comida + tarifa de servicio. */
  total: number
  /** La tarifa de servicio. */
  fee: number
}

/**
 * Cuánto cobrar para que, descontada la comisión de la pasarela, al comercio le
 * llegue `comida`. Con `aplica = false` (QR manual: no hay pasarela) o la
 * tarifa apagada, el total es la comida y la tarifa 0.
 */
/**
 * La fórmula que la app necesita para mostrar precios y desglose (2026-11-15):
 * la carta muestra cada producto con la parte porcentual incluida y el
 * desglose agrega la parte fija por pedido. `null` = sin pasarela (QR manual o
 * tarifa apagada): los precios se muestran tal cual. Quien cobra sigue siendo
 * `cargoConPasarela`, sobre el precio guardado en la base.
 */
export function configTarifa(paymentMode: string | null | undefined): { rate: number; fixed: number } | null {
  return paymentMode === 'QR_MANUAL' || !GATEWAY_FEE_ENABLED
    ? null
    : { rate: GATEWAY_FEE_RATE, fixed: GATEWAY_FEE_FIXED }
}

export function cargoConPasarela(comida: number, aplica = true): CargoConPasarela {
  const neto = redondear(comida)
  if (!aplica || !GATEWAY_FEE_ENABLED || !(neto > 0)) return { total: neto, fee: 0 }
  const total = redondear((neto + GATEWAY_FEE_FIXED) / (1 - GATEWAY_FEE_RATE))
  return { total, fee: redondear(total - neto) }
}
