// ============================================================
// Configuración de Culqi (pasarela de pagos para Perú)
// ============================================================
// Soporta: tarjeta, Yape, Plin, PagoEfectivo
// Docs: https://docs.culqi.com | API: https://apidocs.culqi.com

export const culqiConfig = {
  /** Llave pública — va al frontend (CulqiJS). */
  publicKey: process.env.CULQI_PUBLIC_KEY ?? '',

  /** Llave privada — solo backend. Nunca exponer. */
  secretKey: process.env.CULQI_SECRET_KEY ?? '',

  /** Secret del webhook — para verificar firma HMAC de Culqi. */
  webhookSecret: process.env.CULQI_WEBHOOK_SECRET ?? '',

  /** URL base de la API Culqi. Sandbox y producción usan el mismo host. */
  apiBase: 'https://api.culqi.com/v2',

  /** Moneda por defecto (solo PEN funciona en Perú). */
  currency: 'PEN' as const,

  /** Timeout para requests a Culqi (ms). */
  timeout: 15_000,

  /** Monto mínimo para billeteras móviles (Yape/Plin QR). */
  minWalletAmount: 6,

  /** Monto máximo para billeteras móviles (Yape/Plin QR). */
  maxWalletAmount: 500,

  /** Monto máximo para Yape directo (token). */
  maxYapeDirectAmount: 2000,
} as const

/** Headers comunes para requests a Culqi. */
export function culqiHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${culqiConfig.secretKey}`,
  }
}

/** ¿Está configurado Culqi? */
export function isCulqiConfigured(): boolean {
  return !!(culqiConfig.publicKey && culqiConfig.secretKey)
}
