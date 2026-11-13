import React, { useRef, useState } from 'react'
import { StyleSheet, Text, TouchableOpacity } from 'react-native'
import { CancelarMandadoSheet } from '../CancelarMandadoSheet'
import type { Order } from '../../types'
import type { CancelMotivo } from '../../services/orderService'
import { orderService } from '../../services'
import { useCourierStore } from '../../store/courierStore'
import { notify } from '../../store/feedbackStore'
import { errorMessage } from '../../utils/errorMessage'
import { Colors } from '../../theme/colors'
import { typography } from '../../theme/claymorphism'

const CANCELABLES = ['PREPARING', 'PENDING_ASSIGNMENT', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT']

/** La misma confirmación en la lista, el seguimiento y la espera de ofertas. */
export function CancelarCourierButton({ order, onCancelled }: { order: Order; onCancelled: () => void }) {
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pending = useRef(false)
  const pagado = order.paymentStatus === 'paid'

  const cancelar = async (motivo: CancelMotivo, notas: string) => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError(null)
    try {
      await orderService.updateStatus(order.id, {
        status: 'CANCELLED', cancelMotivo: motivo, cancelNotas: notas,
        ...(pagado ? { noRefundAck: true, cancelConfirm: 'CANCELAR' } : {}),
      })
      // La lista cacheada también deja de ofrecer un pedido recién cancelado.
      useCourierStore.setState((s) => ({ orders: s.orders.map((o) => o.id === order.id
        ? { ...o, status: 'CANCELLED', cancelReasonCode: ['PICKED_UP', 'IN_TRANSIT'].includes(order.status)
          ? 'CLIENTE_DESISTIO_CON_ENCARGO' : 'CLIENTE_DESISTIO' }
        : o) }))
      setVisible(false)
      notify.info('Pedido cancelado', pagado ? 'El dinero pagado por la comida no será reembolsado.' : 'No se te cobró nada.')
    } catch (err) {
      setError(errorMessage(err, 'No se pudo cancelar el pedido. Inténtalo nuevamente.'))
      return
    } finally {
      pending.current = false
      setBusy(false)
    }
    onCancelled()
  }

  // 2026-11-12: con el código de entrega validado ya lo recibió; el servidor tampoco lo deja.
  if (order.orderKind !== 'MERCHANT' || !CANCELABLES.includes(order.status) || order.paymentStatus === 'awaiting_confirmation' || order.deliveryCodeRequired === false) return null

  return <>
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`Cancelar pedido de ${order.merchantName || 'comercio'}`}
      style={styles.boton}
      disabled={busy}
      onPress={() => { setError(null); setVisible(true) }}
    >
      <Text style={styles.texto}>Cancelar pedido</Text>
    </TouchableOpacity>
    <CancelarMandadoSheet
      visible={visible}
      onClose={() => { if (!pending.current) setVisible(false) }}
      onConfirm={(motivo, notas) => { void cancelar(motivo, notas) }}
      courier
      sinReembolso={pagado}
      busy={busy}
      error={error}
    />
  </>
}

const styles = StyleSheet.create({
  boton: { alignSelf: 'center', marginTop: 12, minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' },
  texto: { ...typography.caption, fontFamily: 'NunitoSans_700Bold', color: Colors.errorText },
})
