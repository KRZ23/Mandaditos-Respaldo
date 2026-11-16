import { useCallback, useState } from 'react'
import { useFocusEffect } from '@react-navigation/native'
import { merchantService } from '../services'
import type { CheckoutPreview } from '../services/merchantService'
import { useCartStore, type CartItem } from '../store/cartStore'

/** La vista previa y el pedido usan el mismo cálculo del servidor. */
export function useCheckoutPreview(merchantId: string | null, menuVersion: number | null, items: CartItem[]) {
  const [result, setResult] = useState<{ key: string; value: CheckoutPreview } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const reload = useCallback(() => setRevision(n => n + 1), [])
  const lines = JSON.stringify(items.map(i => ({
    itemId: i.id, quantity: i.quantity, note: i.note?.trim().slice(0, 300) || undefined,
    options: i.options.map(o => ({ groupId: o.groupId, optionId: o.optionId })),
  })))

  const key = `${merchantId}:${menuVersion}:${revision}:${lines}`

  useFocusEffect(useCallback(() => {
    let active = true
    setResult(null)
    setError(null)
    if (!merchantId || !JSON.parse(lines).length) return () => { active = false }
    const timer = setTimeout(async () => {
      try {
        const version = menuVersion ?? (await merchantService.getMerchant(merchantId)).menuVersion
        const value = await merchantService.checkoutPreview(merchantId, {
          menuVersion: version, paymentMethod: 'YAPE', items: JSON.parse(lines),
          // Plan 84: mismo precio que cobrará el checkout.
          menuListId: useCartStore.getState().listId ?? undefined,
        })
        if (active) setResult({ key, value })
      } catch (err) {
        const failure = err as { message?: string; status?: number }
        if (active) setError(failure?.status === 404 || failure?.status === 0
          ? 'No pudimos calcular el pedido. Inténtalo de nuevo en unos momentos.'
          : failure?.message || 'No pudimos calcular el pedido. Inténtalo de nuevo.')
      }
    }, 250)
    return () => { active = false; clearTimeout(timer) }
  }, [merchantId, menuVersion, lines, revision, key]))
  return { preview: result?.key === key ? result.value : null, error, reload }
}
