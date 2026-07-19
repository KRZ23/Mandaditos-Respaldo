import { initStripe, presentPaymentSheet, initPaymentSheet } from '@stripe/stripe-react-native'
import { apiService } from './index'

interface PaymentIntentResponse {
  clientSecret: string
  paymentIntentId: string
  amount: number
}

class StripeService {
  private initialized = false

  async initialize(publishableKey: string) {
    if (this.initialized) return

    await initStripe({
      publishableKey,
      merchantIdentifier: 'merchant.mandaditos.pe',
    })

    this.initialized = true
  }

  async createPaymentIntent(orderId: string, amount: number): Promise<PaymentIntentResponse> {
    return apiService.post<PaymentIntentResponse>('/payments/create-intent', {
      orderId,
      amount: Math.round(amount * 100),
      currency: 'pen',
    })
  }

  async presentPaymentSheet(): Promise<'succeeded' | 'canceled' | 'failed'> {
    const { error } = await presentPaymentSheet()

    if (error) {
      if (error.code === 'Canceled') return 'canceled'
      return 'failed'
    }

    return 'succeeded'
  }

  async preparePaymentSheet(clientSecret: string, merchantDisplayName: string) {
    const { error } = await initPaymentSheet({
      paymentIntentClientSecret: clientSecret,
      merchantDisplayName,
      defaultBillingDetails: {
        address: { country: 'PE' },
      },
    })

    if (error) {
      console.error('[Stripe] initPaymentSheet error:', error)
      throw error
    }
  }

  async confirmDelivery(orderId: string): Promise<void> {
    await apiService.post(`/payments/capture/${orderId}`, {})
  }
}

export const stripeService = new StripeService()
