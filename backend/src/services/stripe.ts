import Stripe from 'stripe'
import { queryOne } from '../db'

let stripeClient: Stripe | null = null

async function getStripeClient(): Promise<Stripe> {
  if (stripeClient) return stripeClient

  const secret = await queryOne<{ decrypted_secret: string }>(
    "SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'stripe_secret_key'"
  )
  const key = secret?.decrypted_secret ?? process.env.STRIPE_SECRET_KEY
  if (!key) throw new Error('Stripe secret key not configured (Supabase Vault or STRIPE_SECRET_KEY)')

  stripeClient = new Stripe(key, { apiVersion: '2026-06-24.dahlia', typescript: true })
  return stripeClient
}

export async function createPaymentIntent(
  amount: number,
  currency: string,
  metadata: Record<string, string>,
): Promise<Stripe.PaymentIntent> {
  const stripe = await getStripeClient()
  return stripe.paymentIntents.create({
    amount: Math.round(amount * 100),
    currency,
    automatic_payment_methods: { enabled: true },
    metadata,
  })
}

export async function capturePaymentIntent(paymentIntentId: string): Promise<Stripe.PaymentIntent> {
  const stripe = await getStripeClient()
  return stripe.paymentIntents.capture(paymentIntentId)
}

export async function cancelPaymentIntent(paymentIntentId: string): Promise<Stripe.PaymentIntent> {
  const stripe = await getStripeClient()
  return stripe.paymentIntents.cancel(paymentIntentId)
}

export async function constructWebhookEvent(
  body: Buffer,
  signature: string,
): Promise<Stripe.Event> {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET
  if (!webhookSecret) throw new Error('STRIPE_WEBHOOK_SECRET not set')
  const stripe = await getStripeClient()
  return stripe.webhooks.constructEvent(body, signature, webhookSecret)
}
