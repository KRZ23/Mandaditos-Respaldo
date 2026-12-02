import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  TouchableOpacity,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import * as WebBrowser from 'expo-web-browser'
import { Colors } from '../theme/colors'
import { typography, spacing, radius, clayShadow } from '../theme/claymorphism'
import { useMercadoPago, mensajeDeErrorDePago, montoQueCambio } from '../hooks/useMercadoPago'
import { usePromoPlazo } from '../hooks/usePromoPlazo'
import { PromoPlazoBanner } from './PromoPlazoBanner'
import { notify } from '../store/feedbackStore'
import type { MetodoDePago } from '../hooks/useMercadoPago'
import { formatCurrency } from '../utils'

type Estado = 'idle' | 'processing' | 'checking' | 'success' | 'failed'

interface Props {
  orderId: string
  method: MetodoDePago
  amount?: number
  onSuccess?: (orderId: string) => void
  onError?: (orderId: string, error: string) => void
  /** "Pagar después": el pedido queda creado y sin pagar. */
  onCancel?: () => void
}

/** A dónde vuelve el Checkout Pro (`/pagos/retorno` reenvía a este esquema). */
const RETORNO = 'mandaditos://pago'

/** Tras volver del navegador, cuánto se sigue preguntando antes de ofrecer reintentar. */
const ESPERA_CONFIRMACION_MS = 45_000
/** Cerró la pestaña sin volver por `/pagos/retorno`: casi seguro no pagó. */
const ESPERA_SI_CERRO_MS = 6_000

/**
 * Cobro de la comida con Mercado Pago. El dinero va a la cuenta del comercio
 * (Split 1:1); acá solo se pide lo que hace falta para pagar.
 *
 * Yape: celular + código de aprobación de la app de Yape. Responde al instante.
 * Tarjeta: Checkout Pro en el navegador del sistema —la tarjeta se escribe en
 * la página de Mercado Pago, nunca en la app— y al volver se pregunta el estado.
 */
export function MercadoPagoPayment({ orderId, method, amount: montoInicial, onSuccess, onError, onCancel }: Props) {
  const { pagarConYape, prepararPagoConTarjeta, estadoDelPago } = useMercadoPago()
  // Plan 92: el monto puede cambiar mientras se paga (vence la promo). Se
  // muestra y se cobra el vigente, nunca el que traía la pantalla anterior.
  const promo = usePromoPlazo(orderId)
  const amount = promo.monto ?? montoInicial
  const [estado, setEstado] = useState<Estado>('idle')
  const [error, setError] = useState<string | null>(null)
  const [celular, setCelular] = useState('')
  const [codigo, setCodigo] = useState('')
  const montado = useRef(true)

  useEffect(() => {
    montado.current = true
    return () => {
      montado.current = false
    }
  }, [])

  const exito = useCallback(() => {
    setEstado('success')
    onSuccess?.(orderId)
  }, [orderId, onSuccess])

  const fallo = useCallback(
    (mensaje: string) => {
      setError(mensaje)
      setEstado('failed')
      onError?.(orderId, mensaje)
    },
    [orderId, onError],
  )

  /** Pregunta el estado hasta que se resuelva o venza la espera. */
  const esperarConfirmacion = useCallback(async (esperaMs: number = ESPERA_CONFIRMACION_MS) => {
    setEstado('checking')
    const limite = Date.now() + esperaMs
    while (montado.current && Date.now() < limite) {
      const r = await estadoDelPago(orderId)
      if (r === 'paid') return exito()
      if (r === 'failed') return fallo('El pago fue rechazado. Prueba con otro medio de pago.')
      await new Promise((ok) => setTimeout(ok, 2_000))
    }
    // Sigue pendiente: no es un rechazo. El cliente puede haber cerrado la
    // página sin pagar, o el aviso puede tardar. Se le deja elegir.
    if (montado.current) setEstado('idle')
  }, [orderId, estadoDelPago, exito, fallo])

  /**
   * El servidor no cobró: la promo venció y el precio cambió. Se muestra el
   * nuevo y se vuelve al formulario; pagar queda en manos del cliente.
   */
  const montoCambiado = useCallback(
    (err: unknown): boolean => {
      const nuevo = montoQueCambio(err)
      if (nuevo === null) return false
      promo.sincronizar(null, nuevo)
      setEstado('idle')
      notify.warning('La promoción venció', `Tu pedido ahora cuesta ${formatCurrency(nuevo)}. Revisa y vuelve a pagar.`)
      return true
    },
    [promo],
  )

  const pagarYape = useCallback(async () => {
    const tel = celular.replace(/\D/g, '')
    const otp = codigo.replace(/\D/g, '')
    if (tel.length !== 9) return setError('El celular de Yape tiene 9 dígitos.')
    if (otp.length !== 6) return setError('El código de aprobación tiene 6 dígitos.')
    setError(null)
    setEstado('processing')
    try {
      const r = await pagarConYape(orderId, tel, otp, amount)
      if (r.status === 'paid') return exito()
      await esperarConfirmacion()
    } catch (err) {
      setCodigo('')
      if (montoCambiado(err)) return
      fallo(mensajeDeErrorDePago(err, 'No pudimos cobrar con Yape. Inténtalo de nuevo.'))
    }
  }, [celular, codigo, orderId, pagarConYape, exito, esperarConfirmacion, fallo, amount, montoCambiado])

  const pagarTarjeta = useCallback(async () => {
    setError(null)
    setEstado('processing')
    try {
      const url = await prepararPagoConTarjeta(orderId, amount)
      // Navegador del sistema (Custom Tabs). Mercado Pago deshabilitó el pago
      // dentro de un WebView.
      const r = await WebBrowser.openAuthSessionAsync(url, RETORNO)
      // Volvió —pagando, cancelando o cerrando la pestaña—: lo que cuenta es lo
      // que diga el servidor, no cómo se cerró el navegador. Solo cambia cuánto
      // se espera: si cerró la pestaña a mano no se le tiene 45 s mirando.
      await esperarConfirmacion(r.type === 'success' ? ESPERA_CONFIRMACION_MS : ESPERA_SI_CERRO_MS)
    } catch (err) {
      if (montoCambiado(err)) return
      fallo(mensajeDeErrorDePago(err, 'No pudimos abrir el pago con tarjeta.'))
    }
  }, [orderId, prepararPagoConTarjeta, esperarConfirmacion, fallo, amount, montoCambiado])

  const reintentar = useCallback(() => {
    setError(null)
    setEstado('idle')
  }, [])

  if (estado === 'success') {
    return (
      <View style={styles.center}>
        <Ionicons name="checkmark-circle" size={64} color={Colors.success} />
        <Text style={styles.title}>¡Pago exitoso!</Text>
        {amount !== undefined && <Text style={styles.text}>Pagaste {formatCurrency(amount)}.</Text>}
      </View>
    )
  }

  if (estado === 'processing' || estado === 'checking') {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={Colors.primary} />
        <Text style={styles.text}>
          {estado === 'processing'
            ? method === 'YAPE'
              ? 'Cobrando con Yape…'
              : 'Abriendo Mercado Pago…'
            : 'Confirmando el pago…'}
        </Text>
      </View>
    )
  }

  if (estado === 'failed') {
    return (
      <View style={styles.center}>
        <Ionicons name="close-circle" size={64} color={Colors.error} />
        <Text style={styles.title}>El pago no se completó</Text>
        <Text style={styles.text}>{error ?? 'Inténtalo de nuevo.'}</Text>
        <TouchableOpacity accessibilityRole="button" style={styles.primary} onPress={reintentar}>
          <Ionicons name="refresh" size={18} color={Colors.white} />
          <Text style={styles.primaryText}>Reintentar</Text>
        </TouchableOpacity>
        {onCancel && (
          <TouchableOpacity accessibilityRole="button" style={styles.secondary} onPress={onCancel}>
            <Text style={styles.secondaryText}>Pagar después</Text>
          </TouchableOpacity>
        )}
      </View>
    )
  }

  return (
    <View style={styles.container}>
      {promo.hasta !== null && <PromoPlazoBanner segundos={promo.segundos} />}
      {amount !== undefined && (
        <View style={[styles.amountCard, clayShadow]}>
          <Text style={styles.amountLabel}>Pagas ahora</Text>
          <Text style={styles.amountValue}>{formatCurrency(amount)}</Text>
          <Text style={styles.amountHint}>Va directo al comercio, por Mercado Pago</Text>
        </View>
      )}

      {method === 'YAPE' ? (
        <View style={[styles.card, clayShadow]}>
          <Text style={styles.cardTitle}>Paga con Yape</Text>
          <Text style={styles.text}>
            En tu app de Yape abre el menú y toca «Código de aprobación». Escríbelo aquí junto a tu
            celular. El código dura pocos minutos.
          </Text>
          <TextInput
            style={styles.input}
            value={celular}
            onChangeText={setCelular}
            placeholder="Celular de Yape (9 dígitos)"
            placeholderTextColor={Colors.textDisabled}
            keyboardType="number-pad"
            maxLength={9}
            autoComplete="tel"
          />
          <TextInput
            style={styles.input}
            value={codigo}
            onChangeText={setCodigo}
            placeholder="Código de aprobación (6 dígitos)"
            placeholderTextColor={Colors.textDisabled}
            keyboardType="number-pad"
            maxLength={6}
            autoComplete="one-time-code"
          />
          {error && <Text style={styles.error}>{error}</Text>}
          <TouchableOpacity accessibilityRole="button" style={styles.primary} onPress={pagarYape}>
            <Ionicons name="phone-portrait-outline" size={18} color={Colors.white} />
            <Text style={styles.primaryText}>Pagar con Yape</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={[styles.card, clayShadow]}>
          <Text style={styles.cardTitle}>Paga con tarjeta</Text>
          <Text style={styles.text}>
            Se abre la página segura de Mercado Pago. Tu tarjeta no pasa por Mandaditos. Al terminar
            vuelves solo a la app.
          </Text>
          {error && <Text style={styles.error}>{error}</Text>}
          <TouchableOpacity accessibilityRole="button" style={styles.primary} onPress={pagarTarjeta}>
            <Ionicons name="card-outline" size={18} color={Colors.white} />
            <Text style={styles.primaryText}>Ir a pagar</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" style={styles.secondary} onPress={() => esperarConfirmacion()}>
            <Text style={styles.secondaryText}>Ya pagué, revisar</Text>
          </TouchableOpacity>
        </View>
      )}

      {onCancel && (
        <TouchableOpacity accessibilityRole="button" style={styles.secondary} onPress={onCancel}>
          <Text style={styles.secondaryText}>Pagar después</Text>
        </TouchableOpacity>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.md,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.sm,
  },
  title: {
    ...typography.title,
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  text: {
    ...typography.caption,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  amountCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    alignItems: 'center',
  },
  amountLabel: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  amountValue: {
    ...typography.metric,
    color: Colors.textPrimary,
  },
  amountHint: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  cardTitle: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  input: {
    ...typography.body,
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: Colors.textPrimary,
  },
  error: {
    ...typography.caption,
    color: Colors.errorText,
  },
  primary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    marginTop: spacing.xs,
  },
  primaryText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
  secondary: {
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  secondaryText: {
    ...typography.bodyBold,
    color: Colors.textSecondary,
  },
})
