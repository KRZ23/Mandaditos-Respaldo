import React, { useEffect, useState } from 'react'
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Share,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import * as Clipboard from 'expo-clipboard'
import { orderService } from '../services'
import { notify } from '../store/feedbackStore'
import { notifyError } from '../utils/errorMessage'
import { Colors } from '../theme/colors'
import { typography, radius, clayShadow, clayPrimaryShadow } from '../theme/claymorphism'
import type { Order } from '../types'

/**
 * Códigos de entrega generados en esta sesión de la app, por pedido.
 * Sobrevive a la navegación entre pantallas y pestañas sin tocar disco.
 */
const codigosDeEntrega = new Map<string, { code: string; expiresAt: number }>()

export interface DeliveryCodeCardProps {
  order: Order
  style?: StyleProp<ViewStyle>
}

export const DeliveryCodeCard: React.FC<DeliveryCodeCardProps> = ({ order, style }) => {
  const guardado = codigosDeEntrega.get(order.id)
  const [deliveryCode, setDeliveryCode] = useState<string | null>(guardado?.code ?? null)
  const [codeExpiresAt, setCodeExpiresAt] = useState<number | null>(guardado?.expiresAt ?? null)
  const [codeSecondsLeft, setCodeSecondsLeft] = useState<number | null>(null)
  const [generatingCode, setGeneratingCode] = useState(false)
  const [copied, setCopied] = useState(false)

  // Sincronizar estado si el pedido cambia
  useEffect(() => {
    const g = codigosDeEntrega.get(order.id)
    setDeliveryCode(g?.code ?? null)
    setCodeExpiresAt(g?.expiresAt ?? null)
  }, [order.id])

  // Cuenta regresiva del TTL (15 minutos)
  useEffect(() => {
    if (!codeExpiresAt) {
      setCodeSecondsLeft(null)
      return
    }
    const tick = () => setCodeSecondsLeft(Math.max(0, Math.round((codeExpiresAt - Date.now()) / 1000)))
    tick()
    const interval = setInterval(tick, 1000)
    return () => clearInterval(interval)
  }, [codeExpiresAt])

  const hasDriver =
    Boolean(order.driverId) || ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(order.status)
  const isFinished =
    order.status === 'DELIVERED' ||
    order.status === 'COMPLETED_CONFIRMED' ||
    order.status === 'CANCELLED'

  if (!hasDriver || isFinished) {
    return null
  }

  // 2026-11-12: el repartidor validó el código. Eso ya es la confirmación de
  // que lo recibiste: no hay otro botón que tocar. La entrega se cierra cuando
  // el repartidor la termina, o sola a los pocos minutos.
  if (order.status === 'IN_TRANSIT' && order.deliveryCodeRequired === false) {
    return (
      <View style={[styles.codeCard, styles.validadoCard, style]} accessibilityLiveRegion="polite">
        <View style={styles.codeHeaderRow}>
          <View style={styles.validadoIcono}>
            <Ionicons name="checkmark" size={18} color={Colors.white} />
          </View>
          <Text style={[styles.codeTitle, styles.validadoTitulo]}>Código correcto</Text>
        </View>
        <Text style={styles.validadoTexto}>
          {order.recipientType === 'OTHER' && order.recipientName
            ? `${order.recipientName} recibió el encargo. Tu repartidor está cerrando la entrega.`
            : 'Recibiste tu encargo. Tu repartidor está cerrando la entrega; no tienes que hacer nada más.'}
        </Text>
      </View>
    )
  }

  const codeExpired = codeSecondsLeft === 0
  const hasActiveCode = Boolean(deliveryCode && !codeExpired)
  // 2026-11-09: el código se genera cuando el repartidor dice "llegué" en la
  // puerta, no antes. Generado de camino, vencía (15 min) antes de usarse o
  // circulaba sin que hiciera falta.
  const puedeGenerar = Boolean(order.driverAtDropoff)

  const handleGenerateCode = async () => {
    setGeneratingCode(true)
    try {
      const res = await orderService.generateDeliveryCode(order.id)
      const expiresAt = new Date(res.expiresAt).getTime()
      codigosDeEntrega.set(order.id, { code: res.code, expiresAt })
      setDeliveryCode(res.code)
      setCodeExpiresAt(expiresAt)
      notify.success('Código generado. Dictáselo al repartidor en persona.')
    } catch (err) {
      notifyError(err, 'No se pudo generar el código')
    } finally {
      setGeneratingCode(false)
    }
  }

  const handleCopyCode = async () => {
    if (!deliveryCode) return
    await Clipboard.setStringAsync(deliveryCode)
    setCopied(true)
    notify.success('Código copiado al portapapeles')
    setTimeout(() => setCopied(false), 2000)
  }

  const handleShareCode = async () => {
    if (!deliveryCode) return
    const recipient = order.recipientName?.trim()
    const shareMessage = recipient
      ? `¡Hola, ${recipient}! Tu código de entrega en Mandaditos es ${deliveryCode}. Dictáselo al repartidor al recibir el encargo.`
      : `Tu código de entrega en Mandaditos es ${deliveryCode}. Dictáselo al repartidor cuando llegue con el encargo.`

    try {
      await Share.share({
        message: shareMessage,
      })
    } catch {
      // Ignorar si el usuario descarta el menú de compartir
    }
  }

  return (
    <View style={[styles.codeCard, style]}>
      {hasActiveCode ? (
        <>
          <View style={styles.codeHeaderRow}>
            <Ionicons name="keypad" size={18} color={Colors.primary} />
            <Text style={styles.codeTitle}>Código de entrega</Text>
            {codeSecondsLeft != null && (
              <Text style={styles.codeCountdown}>
                vence en {Math.floor(codeSecondsLeft / 60)}:
                {String(codeSecondsLeft % 60).padStart(2, '0')}
              </Text>
            )}
          </View>
          <View style={styles.codeValueRow}>
            <Text style={styles.codeValue}>{deliveryCode}</Text>
            <View style={styles.codeActionsRow}>
              <TouchableOpacity accessibilityRole="button"
                style={styles.codeCopyButton}
                onPress={handleCopyCode}
                accessibilityLabel="Copiar código de entrega"
              >
                <Ionicons
                  name={copied ? 'checkmark' : 'copy-outline'}
                  size={14}
                  color={Colors.white}
                />
                <Text style={styles.codeButtonText}>{copied ? 'Copiado' : 'Copiar'}</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button"
                style={styles.codeShareButton}
                onPress={handleShareCode}
                accessibilityLabel="Compartir código de entrega"
              >
                <Ionicons name="share-social-outline" size={14} color={Colors.white} />
                <Text style={styles.codeButtonText}>Compartir</Text>
              </TouchableOpacity>
            </View>
          </View>
          <View style={styles.codeTooltip}>
            <Ionicons name="information-circle" size={16} color={Colors.warning} />
            <Text style={styles.codeTooltipText}>
              {order.recipientType === 'OTHER' || order.recipientName
                ? `Este código es obligatorio para validar la entrega. Compártele este código a ${order.recipientName || 'la persona que recibe'} para que se lo dicte al repartidor en persona.`
                : 'Sin este código el repartidor no puede cerrar la entrega: díctaselo cara a cara. Si el encargo lo recibe otra persona, compártele el código.'}
            </Text>
          </View>
        </>
      ) : !puedeGenerar ? (
        <>
          <View style={styles.codeHeaderRow}>
            <Ionicons name="keypad" size={18} color={Colors.textSecondary} />
            <Text style={styles.codeTitle}>Código de entrega</Text>
          </View>
          <View style={styles.codeWaitingBox}>
            <Ionicons name="time-outline" size={18} color={Colors.textSecondary} />
            <Text style={styles.codeWaitingText}>
              {order.status === 'IN_TRANSIT'
                ? 'Tu repartidor va en camino. Cuando llegue a la puerta te avisamos y aquí aparece el botón para generar el código.'
                : 'Podrás generar el código de entrega cuando el repartidor llegue a la puerta con tu encargo.'}
            </Text>
          </View>
        </>
      ) : (
        <TouchableOpacity accessibilityRole="button"
          style={styles.codeGenerateButton}
          onPress={handleGenerateCode}
          disabled={generatingCode}
        >
          <Ionicons name="keypad-outline" size={22} color={Colors.textPrimary} />
          <Text style={styles.codeGenerateText}>
            {generatingCode
              ? 'Generando...'
              : codeExpired
                ? 'El código venció — generar otro'
                : 'Generar código de confirmación'}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  // Fondo sólido: el `successBg` es translúcido y dejaba ver la sombra (gris).
  validadoCard: {
    backgroundColor: Colors.surface,
    borderWidth: 1.5,
    borderColor: Colors.successBorder,
  },
  validadoIcono: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Colors.success,
    alignItems: 'center',
    justifyContent: 'center',
  },
  validadoTitulo: {
    color: Colors.successText,
  },
  validadoTexto: {
    ...typography.caption,
    color: Colors.textPrimary,
  },
  codeCard: {
    backgroundColor: Colors.surface,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 16,
    borderRadius: radius.lg,
    gap: 12,
    ...clayShadow,
  },
  codeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  codeCountdown: {
    ...typography.small,
    color: Colors.textSecondary,
    marginLeft: 'auto',
  },
  codeTitle: {
    ...typography.bodyBold,
  },
  codeValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  codeValue: {
    fontFamily: typography.metric.fontFamily,
    fontSize: 30,
    fontWeight: '800',
    color: Colors.textPrimary,
    letterSpacing: 6,
  },
  codeActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  codeCopyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.md,
    ...clayPrimaryShadow,
  },
  codeShareButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.textPrimary,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.md,
    ...clayShadow,
  },
  codeButtonText: {
    ...typography.caption,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.white,
  },
  codeTooltip: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: Colors.warning + '1A',
  },
  codeTooltipText: {
    ...typography.small,
    flex: 1,
    color: Colors.textPrimary,
  },
  codeWaitingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    backgroundColor: Colors.chipBg,
  },
  codeWaitingText: {
    ...typography.small,
    color: Colors.textSecondary,
    flex: 1,
  },
  codeGenerateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: radius.lg,
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  codeGenerateText: {
    ...typography.bodyBold,
  },
})
