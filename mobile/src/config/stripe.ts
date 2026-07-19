// Stripe configuration constants
// In production, these should come from environment variables
export const STRIPE_CONFIG = {
  publishableKey: 'pk_test_REDACTADO', // TODO: Replace with real Stripe publishable key
  merchantIdentifier: 'merchant.mandaditos.pe',
  urlScheme: 'mandaditos',
} as const
