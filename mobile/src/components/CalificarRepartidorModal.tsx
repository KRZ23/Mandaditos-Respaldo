import { useTecladoAndroid } from '../hooks/useTecladoAndroid'
import React, { useEffect, useState } from 'react'
import { View, Text, TextInput, TouchableOpacity, Modal, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { orderService } from '../services'
import { notify } from '../store/feedbackStore'
import { notifyError } from '../utils/errorMessage'
import { Colors } from '../theme/colors'
import { typography, radius, clayShadow } from '../theme/claymorphism'

interface Props {
  visible: boolean
  orderId: string
  driverName?: string | null
  /** 2026-11-15: también califica al local de un pedido de Courier. */
  tipo?: 'repartidor' | 'comercio'
  merchantName?: string | null
  onClose: () => void
}

/**
 * Calificar al repartidor (ciclo 34). Lo comparten el seguimiento de mandados
 * y el de Courier: la reseña cuelga del pedido, sea cual sea su rubro.
 */
export function CalificarRepartidorModal({ visible, orderId, driverName, tipo = 'repartidor', merchantName, onClose }: Props) {
  const esComercio = tipo === 'comercio'
  // En Android (de borde a borde) el teclado no achica el modal: se compensa acá.
  const teclado = useTecladoAndroid()
  const [rating, setRating] = useState(5)
  const [comment, setComment] = useState('')
  const [enviando, setEnviando] = useState(false)

  // Cada vez que se abre arranca limpia.
  useEffect(() => {
    if (visible) {
      setRating(5)
      setComment('')
    }
  }, [visible])

  const enviar = async () => {
    setEnviando(true)
    try {
      const datos = { rating, comment: comment.trim() || undefined }
      if (esComercio) await orderService.submitMerchantReview(orderId, datos)
      else await orderService.submitReview(orderId, datos)
      notify.success('¡Gracias por calificar!')
      onClose()
    } catch (err) {
      // 409 con `review_exists` lo traduce el servidor; los 4xx llegan intactos.
      notifyError(err, 'No se pudo guardar la calificación')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView style={[styles.overlay, { paddingBottom: teclado }]}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.card}>
          <Text style={styles.title}>{esComercio ? 'Calificar al local' : 'Calificar al repartidor'}</Text>
          <Text style={styles.body}>
            {esComercio
              ? `¿Qué tal estuvo tu pedido de ${merchantName ?? 'este local'}?`
              : `¿Cómo fue la entrega de ${driverName ?? 'tu repartidor'}?`}
          </Text>

          <View style={styles.stars}>
            {[1, 2, 3, 4, 5].map((star) => (
              <TouchableOpacity accessibilityRole="button"
                key={star}
                onPress={() => setRating(star)}
                accessibilityLabel={star === 1 ? "1 estrella" : `${star} estrellas`}
                accessibilityState={{ selected: star === rating }}
              >
                <Ionicons
                  name={star <= rating ? 'star' : 'star-outline'}
                  size={36}
                  color={Colors.warning}
                />
              </TouchableOpacity>
            ))}
          </View>

          <TextInput
            style={styles.input}
            value={comment}
            onChangeText={setComment}
            placeholder="Cuéntale a otros cómo fue (opcional)"
            placeholderTextColor={Colors.textDisabled}
            maxLength={500}
            multiline
          />

          <View style={styles.buttons}>
            <TouchableOpacity accessibilityRole="button" style={styles.later} onPress={onClose} disabled={enviando}>
              <Text style={styles.laterText}>Después</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={styles.submit} onPress={enviar} disabled={enviando}>
              <Text style={styles.submitText}>{enviando ? 'Enviando...' : 'Calificar'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: Colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  card: {
    width: '100%',
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 20,
    gap: 12,
    ...clayShadow,
  },
  title: {
    ...typography.title,
  },
  body: {
    ...typography.body,
    color: Colors.textSecondary,
  },
  stars: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    marginVertical: 8,
  },
  input: {
    ...typography.body,
    color: Colors.textPrimary,
    backgroundColor: Colors.background,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 12,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  buttons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  later: {
    flex: 1,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.border,
  },
  laterText: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  submit: {
    flex: 1,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.primary,
  },
  submitText: {
    ...typography.bodyBold,
    color: Colors.white,
    textAlign: 'center',
  },
})
