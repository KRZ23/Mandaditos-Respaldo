import React, { useCallback, useEffect, useRef, useState } from 'react'
import { View, Text, Image, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { elegirImagen } from '../store/elegirImagenStore'
import * as Clipboard from 'expo-clipboard'
import { File } from 'expo-file-system'
import { Colors } from '../theme/colors'
import { typography, spacing, radius, clayShadow } from '../theme/claymorphism'
import { apiService } from '../services'
import { API_BASE_URL } from '../config/api'
import { notify } from '../store/feedbackStore'
import { mensajeDeErrorDePago } from '../hooks/useMercadoPago'
import { usePromoPlazo } from '../hooks/usePromoPlazo'
import { PromoPlazoBanner } from './PromoPlazoBanner'

/**
 * Pago al QR de Yape del propio comercio (ciclo 81).
 *
 * El comercio no está afiliado a Mercado Pago: el cliente le paga directo desde
 * Yape o Plin, sube la captura —obligatoria, queda para auditoría— y espera a
 * que el local confirme en su panel que el dinero le llegó. El local tiene 20
 * minutos; si no confirma, el pedido se cancela solo.
 */

interface ConfigQr {
  qrUrl: string
  holder: string | null
  phone: string | null
  amount: number
  code: string
  confirmMinutes: number
  /** Plan 92: hasta cuándo se mantiene la promo (abrir el QR abre la gracia). */
  promoPayUntil?: string | null
}

type Estado = 'cargando' | 'pagar' | 'subiendo' | 'esperando' | 'pagado' | 'rechazado'

interface Props {
  orderId: string
  onSuccess?: (orderId: string) => void
  /** Volver sin esperar: el pedido queda como está y se retoma desde "Mis pedidos". */
  onCancel?: () => void
  /**
   * Si el cliente todavía puede desistir: solo antes de mandar la captura. Con
   * la captura en manos del local, o ya resuelto, cancelar no corresponde.
   */
  onPuedeCancelar?: (puede: boolean) => void
}

const SONDEO_MS = 5_000

function cuentaRegresiva(hasta: number): string {
  const s = Math.max(0, Math.round((hasta - Date.now()) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function PagoQrManual({ orderId, onSuccess, onCancel, onPuedeCancelar }: Props) {
  const [estado, setEstado] = useState<Estado>('cargando')
  const [cfg, setCfg] = useState<ConfigQr | null>(null)
  // Plan 92: si la promo vence mientras está en esta pantalla, el monto del QR
  // cambia en el acto: nadie tiene que yapear el precio viejo.
  const promo = usePromoPlazo(orderId)
  const sincronizarPromo = promo.sincronizar
  const monto = promo.monto ?? cfg?.amount ?? 0
  const [captura, setCaptura] = useState<string | null>(null)
  const [plazo, setPlazo] = useState<number | null>(null)
  const [, setTic] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const montado = useRef(true)

  useEffect(() => {
    onPuedeCancelar?.(estado === 'pagar')
  }, [estado, onPuedeCancelar])

  useEffect(() => {
    montado.current = true
    return () => {
      montado.current = false
    }
  }, [])

  /** Estado real del cobro: decide en qué pantalla arranca y cuándo termina. */
  const leerEstado = useCallback(async () => {
    const r = await apiService.get<{
      paymentStatus?: string | null
      payment?: { status?: string; confirmDeadline?: string | null } | null
    }>(`/payments/${orderId}/status`)
    return r
  }, [orderId])

  useEffect(() => {
    ;(async () => {
      try {
        const [config, actual] = await Promise.all([
          apiService.get<ConfigQr>(`/payments/config?orderId=${encodeURIComponent(orderId)}`),
          leerEstado(),
        ])
        if (!montado.current) return
        setCfg(config)
        sincronizarPromo(config.promoPayUntil, config.amount)
        if (actual.paymentStatus === 'paid') {
          setEstado('pagado')
          onSuccess?.(orderId)
        } else if (actual.paymentStatus === 'awaiting_confirmation') {
          setPlazo(actual.payment?.confirmDeadline ? new Date(actual.payment.confirmDeadline).getTime() : null)
          setEstado('esperando')
        } else {
          setEstado('pagar')
        }
      } catch (err) {
        if (!montado.current) return
        setError(mensajeDeErrorDePago(err, 'No se pudo cargar el QR del local.'))
        setEstado('pagar')
      }
    })()
  }, [orderId, leerEstado, onSuccess, sincronizarPromo])

  // Esperando al local: se pregunta cada pocos segundos y se cuenta hacia atrás.
  useEffect(() => {
    if (estado !== 'esperando') return
    const reloj = setInterval(() => setTic((t) => t + 1), 1000)
    const sondeo = setInterval(async () => {
      try {
        const r = await leerEstado()
        if (!montado.current) return
        if (r.paymentStatus === 'paid') {
          setEstado('pagado')
          onSuccess?.(orderId)
        } else if (r.payment?.status === 'FAILED' || r.paymentStatus === 'payment_failed') {
          setEstado('rechazado')
        }
      } catch {
        // Un sondeo que falla no dice nada del pago: se reintenta en el siguiente.
      }
    }, SONDEO_MS)
    return () => {
      clearInterval(reloj)
      clearInterval(sondeo)
    }
  }, [estado, leerEstado, orderId, onSuccess])

  const copiar = useCallback(async (texto: string, que: string) => {
    await Clipboard.setStringAsync(texto)
    notify.success(`${que} copiado`)
  }, [])

  const elegirCaptura = useCallback(async () => {
    const uri = await elegirImagen({
      titulo: 'Captura de tu pago',
      descripcion: 'La captura de pantalla del yapeo, donde se vean el monto y la fecha.',
      galeria: true,
      camara: true,
    })
    if (!uri) return
    setCaptura(uri)
    setError(null)
  }, [])

  const enviar = useCallback(async () => {
    if (!captura) return
    setEstado('subiendo')
    setError(null)
    try {
      // multipart con `File` de expo-file-system, igual que la foto de perfil:
      // el fetch de Expo no acepta el `{ uri, name, type }` de React Native.
      const fd = new FormData()
      fd.append('file', new File(captura) as unknown as Blob)
      const token = await apiService.getValidToken()
      const res = await fetch(`${API_BASE_URL}/payments/${orderId}/manual-proof`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string; deadline?: string }
      if (!res.ok) throw new Error(data.error || 'No se pudo subir la captura')
      setPlazo(data.deadline ? new Date(data.deadline).getTime() : null)
      setEstado('esperando')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo subir la captura')
      setEstado('pagar')
    }
  }, [captura, orderId])

  if (estado === 'cargando') {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    )
  }

  if (estado === 'pagado') {
    return (
      <View style={styles.center}>
        <Ionicons name="checkmark-circle" size={64} color={Colors.success} />
        <Text style={styles.titulo}>¡El local confirmó tu pago!</Text>
      </View>
    )
  }

  if (estado === 'rechazado') {
    return (
      <View style={styles.center}>
        <Ionicons name="alert-circle" size={64} color={Colors.error} />
        <Text style={styles.titulo}>El pedido se canceló</Text>
        <Text style={styles.texto}>
          El local no confirmó tu pago. Si sí pagaste, escríbenos desde Ayuda: tenemos la captura que subiste.
        </Text>
        {onCancel && (
          <TouchableOpacity accessibilityRole="button" style={styles.secundario} onPress={onCancel}>
            <Text style={styles.secundarioTexto}>Volver</Text>
          </TouchableOpacity>
        )}
      </View>
    )
  }

  if (estado === 'esperando') {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={Colors.primary} />
        <Text style={styles.titulo}>El local está revisando tu pago</Text>
        <Text style={styles.texto}>
          Confirma en su Yape que el dinero le llegó y recién ahí empieza a preparar tu pedido.
        </Text>
        {plazo && <Text style={styles.plazo}>Le quedan {cuentaRegresiva(plazo)} min para confirmar</Text>}
        {onCancel && (
          <TouchableOpacity accessibilityRole="button" style={styles.secundario} onPress={onCancel}>
            <Text style={styles.secundarioTexto}>Seguir esperando en "Mis pedidos"</Text>
          </TouchableOpacity>
        )}
      </View>
    )
  }

  return (
    <View style={styles.container}>
      {estado === 'pagar' && promo.hasta !== null && <PromoPlazoBanner segundos={promo.segundos} />}
      {cfg && (
        <View style={[styles.card, clayShadow]}>
          <Text style={styles.monto}>S/ {monto.toFixed(2)}</Text>
          <Text style={styles.texto}>Paga este monto exacto desde Yape o Plin al QR del local</Text>
          <Image source={{ uri: cfg.qrUrl }} style={styles.qr} resizeMode="contain" />
          {cfg.holder && <Text style={styles.titular}>{cfg.holder}</Text>}
          {cfg.phone && (
            <TouchableOpacity accessibilityRole="button" style={styles.fila} onPress={() => copiar(cfg.phone!, 'Número')}>
              <Text style={styles.dato}>{cfg.phone}</Text>
              <Ionicons name="copy-outline" size={16} color={Colors.primary} />
            </TouchableOpacity>
          )}
          <TouchableOpacity accessibilityRole="button" style={styles.fila} onPress={() => copiar(cfg.code, 'Código')}>
            <Text style={styles.texto}>En el mensaje del yapeo escribe: </Text>
            <Text style={styles.dato}>{cfg.code}</Text>
            <Ionicons name="copy-outline" size={16} color={Colors.primary} />
          </TouchableOpacity>
        </View>
      )}

      <View style={[styles.card, clayShadow]}>
        <Text style={styles.subtitulo}>Sube la captura de tu pago</Text>
        <Text style={styles.texto}>
          Es obligatoria: con ella el local busca tu pago, y queda guardada por si hay algún reclamo.
        </Text>
        {captura ? (
          <Image source={{ uri: captura }} style={styles.preview} resizeMode="contain" />
        ) : null}
        <TouchableOpacity accessibilityRole="button" style={styles.secundarioBorde} onPress={elegirCaptura}>
          <Ionicons name="image-outline" size={18} color={Colors.primary} />
          <Text style={styles.secundarioBordeTexto}>{captura ? 'Cambiar captura' : 'Elegir captura'}</Text>
        </TouchableOpacity>
        {error && <Text style={styles.error}>{error}</Text>}
        <TouchableOpacity accessibilityRole="button"
          style={[styles.primario, (!captura || estado === 'subiendo') && styles.deshabilitado]}
          onPress={enviar}
          disabled={!captura || estado === 'subiendo'}
        >
          {estado === 'subiendo' ? (
            <ActivityIndicator color={Colors.white} />
          ) : (
            <Text style={styles.primarioTexto}>Ya pagué, enviar captura</Text>
          )}
        </TouchableOpacity>
      </View>

      {onCancel && (
        <TouchableOpacity accessibilityRole="button" style={styles.secundario} onPress={onCancel}>
          <Text style={styles.secundarioTexto}>Pagar después</Text>
        </TouchableOpacity>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { gap: spacing.md },
  center: { alignItems: 'center', padding: spacing.lg, gap: spacing.sm },
  card: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm, alignItems: 'center' },
  monto: { ...typography.metric, color: Colors.textPrimary },
  titulo: { ...typography.title, color: Colors.textPrimary, textAlign: 'center' },
  subtitulo: { ...typography.bodyBold, color: Colors.textPrimary, alignSelf: 'flex-start' },
  texto: { ...typography.caption, color: Colors.textSecondary, textAlign: 'center' },
  plazo: { ...typography.bodyBold, color: Colors.warningText },
  qr: { width: 220, height: 220, borderRadius: radius.md },
  preview: { width: '100%', height: 220, borderRadius: radius.md, backgroundColor: Colors.background },
  titular: { ...typography.bodyBold, color: Colors.textPrimary },
  fila: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap', justifyContent: 'center' },
  dato: { ...typography.bodyBold, color: Colors.primaryText },
  error: { ...typography.caption, color: Colors.errorText },
  primario: {
    alignSelf: 'stretch',
    alignItems: 'center',
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
  },
  primarioTexto: { ...typography.bodyBold, color: Colors.white },
  deshabilitado: { opacity: 0.5 },
  secundarioBorde: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderWidth: 1,
    borderColor: Colors.primary,
    borderRadius: radius.lg,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  secundarioBordeTexto: { ...typography.bodyBold, color: Colors.primaryText },
  secundario: { alignItems: 'center', paddingVertical: spacing.sm },
  secundarioTexto: { ...typography.bodyBold, color: Colors.textSecondary },
})
