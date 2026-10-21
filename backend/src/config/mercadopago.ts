// ============================================================
// Mercado Pago — Split de Pagos 1:1 (cobro de la comida en Courier)
// ============================================================
// Cada comercio conecta SU cuenta de Mercado Pago por OAuth y los cobros se
// crean con SU access token: el dinero entra a la cuenta del comercio y nunca a
// la de Mandaditos. Docs: /developers/es/docs/split-payments/split-1-1

export const mpConfig = {
  /** Número de la aplicación (APP_ID) creada en "Tus integraciones" con el modelo Marketplace. */
  clientId: process.env.MP_CLIENT_ID ?? '',
  clientSecret: process.env.MP_CLIENT_SECRET ?? '',

  /**
   * Debe ser IDÉNTICA a la "Redirect URL" de la aplicación: Mercado Pago
   * rechaza la autorización si no coincide carácter por carácter.
   */
  redirectUri: process.env.MP_REDIRECT_URI ?? '',

  /** Clave de firma de los webhooks ("Webhooks > Configurar notificaciones"). */
  webhookSecret: process.env.MP_WEBHOOK_SECRET ?? '',

  /**
   * Sandbox: el canje del `code` pide credenciales de prueba (`test_token`) y el
   * Checkout Pro se abre en `sandbox_init_point`. En producción va en false.
   */
  testMode: process.env.MP_TEST_MODE === 'true',

  /**
   * PKCE. Si se activa en la aplicación ("Detalles de aplicación > Editar"),
   * Mercado Pago lo EXIGE; si no está activo allá, mandarlo sobra. Se deja
   * encendido por defecto porque es lo recomendado y se activa una vez.
   */
  pkce: process.env.MP_OAUTH_PKCE !== 'false',

  apiBase: 'https://api.mercadopago.com',
  authorizeUrl: 'https://auth.mercadopago.com.pe/authorization',
  currency: 'PEN' as const,
  timeout: 15_000,

  /** Lo que vive el Checkout Pro de un pedido antes de no aceptar más pagos. */
  checkoutTtlMinutes: 30,

  /** Se renueva el token cuando le quedan menos de estos días (vive 180). */
  refreshBeforeDays: 30,
} as const

/** URL pública del backend: la de las notificaciones y la vuelta del Checkout Pro. */
export function publicApiUrl(): string {
  return (process.env.APP_URL ?? '').replace(/\/$/, '')
}

/** ¿Hay con qué conectar comercios y cobrar? */
export function isMercadoPagoConfigured(): boolean {
  return !!(mpConfig.clientId && mpConfig.clientSecret && mpConfig.redirectUri && publicApiUrl())
}
