/**
 * Monto en soles. El espacio es de no separación (U+00A0): en algunos Android
 * el texto se mide unos píxeles más angosto de lo que se dibuja, la línea se
 * parte después de "S/" y la segunda queda escondida —se veía "S/" sin monto—.
 * Sin punto de corte, "S/" y el número van siempre juntos.
 */
export function formatCurrency(amount: number, opts?: { compacto?: boolean }): string {
  // `compacto`: sin céntimos cuando es entero ("+S/ 2" en los botones de pasos).
  const texto = opts?.compacto && Number.isInteger(amount) ? amount.toFixed(0) : amount.toFixed(2)
  return `S/\u00A0${texto}`
}

export function formatDate(dateString: string): string {
  const date = new Date(dateString)
  const day = date.getDate().toString().padStart(2, '0')
  const month = (date.getMonth() + 1).toString().padStart(2, '0')
  const year = date.getFullYear()
  const hours = date.getHours().toString().padStart(2, '0')
  const minutes = date.getMinutes().toString().padStart(2, '0')
  return `${day}/${month}/${year} ${hours}:${minutes}`
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

export function isValidPeruPhone(phone: string): boolean {
  // Accept: +51999999999, +51 999 999 999, 999999999, 999 999 999, 51999999999
  const digits = phone.replace(/\s|-/g, '')
  return /^(\+51)?9\d{8}$/.test(digits)
}

/** Normaliza a E.164 con código de Perú: 999999999 → +51999999999 */
export function toE164Peru(phone: string): string {
  const digits = phone.replace(/\s|-|\./g, '')
  if (digits.startsWith('+')) return digits
  if (digits.startsWith('51')) return `+${digits}`
  return `+51${digits}`
}

/** Para wa.me: 999999999 → 51999999999 (sin +) */
export function toWhatsappNumber(phone: string): string {
  return toE164Peru(phone).replace('+', '')
}

export function formatDistance(meters: number): string {
  if (meters < 1000) {
    return `${Math.round(meters)} m`
  }
  return `${(meters / 1000).toFixed(1)} km`
}

export function formatDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) {
    return `${minutes} min`
  }
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`
}

/**
 * Tarifa de servicio de un pedido de comercio (ciclo 92): la comisión de la
 * pasarela, que se suma a la comida para que al comercio le llegue su precio
 * completo. Misma fórmula que `config/gatewayFee.ts` del backend:
 * `total = (comida + fijo) / (1 − tasa)`. Es solo para MOSTRAR el desglose; el
 * importe que se cobra lo calcula el servidor.
 */
export function tarifaDeServicio(
  comida: number,
  cfg: { rate: number; fixed: number } | null | undefined,
): { total: number; fee: number } {
  const neto = Math.round(comida * 100) / 100
  if (!cfg || !(neto > 0)) return { total: neto, fee: 0 }
  const total = Math.round(((neto + cfg.fixed) / (1 - cfg.rate)) * 100) / 100
  return { total, fee: Math.round((total - neto) * 100) / 100 }
}

type ConfigTarifa = { rate: number; fixed: number } | null | undefined

/**
 * Precio de carta con la parte porcentual de la comisión incluida (2026-11-15).
 * La base guarda el precio del local y quien cobra es el servidor; esto es solo
 * lo que se MUESTRA, para que la carta no esconda la comisión hasta el pago. La
 * parte fija va aparte, por pedido (`comisionPorPedido`). Sin pasarela (QR
 * manual), el precio tal cual.
 */
export function precioConComision(precio: number, cfg: ConfigTarifa): number {
  if (!cfg || precio === 0) return precio
  return Math.round((precio / (1 - cfg.rate)) * 100) / 100
}

/** Suma los importes anunciados de producto y opciones, redondeados por separado. */
export function precioConOpciones(precio: number, opciones: number[], cfg: ConfigTarifa): number {
  const centimos = [precio, ...opciones].reduce((s, importe) => s + Math.round(precioConComision(importe, cfg) * 100), 0)
  return centimos / 100
}

/** La parte fija de la comisión, por pedido, como se anuncia en la ficha del local. */
export function comisionPorPedido(cfg: ConfigTarifa): number {
  if (!cfg) return 0
  return Math.round((cfg.fixed / (1 - cfg.rate)) * 100) / 100
}

/**
 * Desglose del pago con los productos al precio de la carta: la suma de las
 * líneas (cada una con su comisión porcentual) más la comisión por pasarela
 * que falta para llegar al total que cobra el servidor. Así lo que se vio en
 * la carta coincide línea por línea con lo que se paga.
 */
export function desgloseConComision(
  lineas: Array<{ unitario: number; cantidad: number; opciones?: number[] }>,
  cfg: ConfigTarifa,
): { comida: number; comision: number; total: number } {
  const base = lineas.reduce((s, l) => s + (l.unitario + (l.opciones ?? []).reduce((a, b) => a + b, 0)) * l.cantidad, 0)
  const { total } = tarifaDeServicio(base, cfg)
  const comida =
    Math.round(lineas.reduce((s, l) => s + precioConOpciones(l.unitario, l.opciones ?? [], cfg) * l.cantidad, 0) * 100) / 100
  return { comida, comision: Math.round((total - comida) * 100) / 100, total }
}

/**
 * El tiempo de preparación como se muestra en el catálogo (plan 93). Un comercio
 * sin cocina llega con 0 —su pedido queda listo al pagarse— y decir "0 min"
 * parecería un error: se dice "Sin espera".
 */
export function etiquetaPreparacion(minutos: number): string {
  return minutos > 0 ? `${minutos} min` : 'Sin espera'
}
