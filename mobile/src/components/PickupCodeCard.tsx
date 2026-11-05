import React, { useEffect, useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { orderService } from '../services'
import { useOrderStore } from '../store/orderStore'
import { notifyError } from '../utils/errorMessage'
import { Colors } from '../theme/colors'
import { typography, radius, clayShadow } from '../theme/claymorphism'
import type { Order } from '../types'

/** Cada cuánto se pregunta si el local ya ingresó el código. */
const SONDEO_MS = 4_000

/**
 * Códigos de recojo de esta sesión, por pedido: salir y volver a la pantalla
 * no obliga a generar otro (y generar otro invalida el que el local ya vio).
 */
const codigosDeRecojo = new Map<string, { code: string; expiresAt: number }>()

/**
 * Courier: el código que el repartidor le muestra al local para que le
 * entregue la comida. El local lo ingresa en su panel; con eso el pedido pasa
 * a recogido solo y aquí queda salir "en camino".
 */
export function PickupCodeCard({ order }: { order: Order }) {
  const guardado = codigosDeRecojo.get(order.id)
  const [codigo, setCodigo] = useState<string | null>(guardado?.code ?? null)
  const [vence, setVence] = useState<number | null>(guardado?.expiresAt ?? null)
  const [restante, setRestante] = useState<number | null>(null)
  const [generando, setGenerando] = useState(false)

  useEffect(() => {
    if (!vence) return
    const tick = () => setRestante(Math.max(0, Math.round((vence - Date.now()) / 1000)))
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [vence])

  // Con el código a la vista, se pregunta si el local ya lo ingresó: el
  // cambio a recogido lo hace el servidor y esta pantalla tiene que enterarse.
  useEffect(() => {
    if (!codigo) return
    const id = setInterval(() => {
      orderService
        .getById(order.id)
        .then((fresh) => {
          if (fresh.status !== order.status) useOrderStore.getState().setActiveOrder(fresh)
        })
        .catch(() => {})
    }, SONDEO_MS)
    return () => clearInterval(id)
  }, [codigo, order.id, order.status])

  const vencido = restante === 0
  const visible = codigo && !vencido

  const generar = async () => {
    setGenerando(true)
    try {
      const r = await orderService.generatePickupCode(order.id)
      const expiresAt = new Date(r.expiresAt).getTime()
      codigosDeRecojo.set(order.id, { code: r.code, expiresAt })
      setCodigo(r.code)
      setVence(expiresAt)
    } catch (err) {
      notifyError(err, 'No se pudo generar el código de recojo')
    } finally {
      setGenerando(false)
    }
  }

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Ionicons name="storefront-outline" size={18} color={Colors.primary} />
        <Text style={styles.title}>Código de recojo</Text>
        {visible && restante != null && (
          <Text style={styles.countdown}>
            vence en {Math.floor(restante / 60)}:{String(restante % 60).padStart(2, '0')}
          </Text>
        )}
      </View>

      {visible ? (
        <>
          <Text style={styles.code}>{codigo}</Text>
          <Text style={styles.hint}>
            Muéstraselo al local. Lo ingresan en su panel y te entregan el pedido; aquí se actualiza solo.
          </Text>
        </>
      ) : (
        <>
          <Text style={styles.hint}>
            Al llegar a {order.merchantName || 'el local'}, abre tu código: el local lo ingresa para
            entregarte el pedido.
          </Text>
          <TouchableOpacity accessibilityRole="button" style={styles.button} onPress={generar} disabled={generando}>
            <Ionicons name="keypad-outline" size={20} color={Colors.white} />
            <Text style={styles.buttonText}>
              {generando ? 'Generando...' : vencido ? 'El código venció — generar otro' : 'Mostrar mi código'}
            </Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    gap: 12,
    ...clayShadow,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    ...typography.bodyBold,
  },
  countdown: {
    ...typography.small,
    color: Colors.textSecondary,
    marginLeft: 'auto',
  },
  code: {
    fontFamily: typography.metric.fontFamily,
    fontSize: 40,
    fontWeight: '800',
    color: Colors.textPrimary,
    letterSpacing: 10,
    textAlign: 'center',
  },
  hint: {
    ...typography.caption,
    color: Colors.textSecondary,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingVertical: 14,
  },
  buttonText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
})
