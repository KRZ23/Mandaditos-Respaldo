export const STRIPE_CONFIG = {
  publishableKey: process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? '',
  merchantIdentifier: 'merchant.mandaditos.pe',
  urlScheme: 'mandaditos',
} as const
