import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BidRow } from './BidRow'
import { bidService } from '../services'
import { notify } from '../store/feedbackStore'
import { notifyError } from '../utils/errorMessage'
import { pedidoConOfertasVisible, useOfertasStore } from '../store/ofertasStore'
import { navegar } from '../navigation/navigationRef'
import { useOrderStore } from '../store/orderStore'
import { useErrandDraftStore } from '../store/errandDraftStore'
import { Colors } from '../theme/colors'
import { typography, radius, spacing, clayShadow } from '../theme/claymorphism'

/** Cuántas ofertas caben antes de mandar a la pantalla completa. */
const MAX_VISIBLES = 3

/**
 * La oferta que acaba de llegar, encima de todo (ciclo 69).
 *
 * Una oferta dura dos minutos. Hasta acá, para verla había que estar en la
 * pantalla del pedido: quien pagaba y se iba a mirar otra cosa la perdía. El
 * ciclo 68 hizo que el evento llegara a toda la app; esto es lo que hace algo
 * con él.
 *
 * Va sobre el navegador y no dentro de una pantalla porque el punto es
 * exactamente ese: aparece donde sea que esté el usuario. Se puede elegir al
 * repartidor desde acá sin ir a ningún lado, que es lo que la hace útil.
 */
export const OfertaEntranteSheet = () => {
  const insets = useSafeAreaInsets()

  // Cada trozo por separado y el cálculo en un `useMemo`.
  //
  // `pedidoConOfertasVisible` arma un objeto nuevo en cada llamada, y zustand
  // v5 compara por identidad: pasarlo como selector hacía que cada render
  // produjera "otro" estado y el componente se re-renderizara sin parar hasta
  // reventar con "Maximum update depth exceeded". Estos tres selectores
  // devuelven la misma referencia mientras nadie los toque.
  const porPedido = useOfertasStore((s) => s.porPedido)
  const silenciados = useOfertasStore((s) => s.silenciados)
  const descartados = useOfertasStore((s) => s.descartados)
  const rubroPorPedido = useOfertasStore((s) => s.rubroPorPedido)
  const descartar = useOfertasStore((s) => s.descartar)

  const visible = useMemo(
    () => pedidoConOfertasVisible({ porPedido, silenciados, descartados }),
    [porPedido, silenciados, descartados],
  )
  const rubro = visible ? rubroPorPedido[visible.orderId] : undefined

  const [eligiendo, setEligiendo] = useState(false)
  const desliz = useRef(new Animated.Value(0)).current
  const hay = visible !== null

  useEffect(() => {
    Animated.timing(desliz, {
      toValue: hay ? 1 : 0,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start()
  }, [hay, desliz])

  const irAlSeguimiento = useCallback(
    (orderId: string) => {
      if (rubro === 'MERCHANT') {
        navegar('CourierModule', {
          screen: 'Main',
          params: { screen: 'CourierTracking', params: { orderId } },
        })
      } else {
        navegar('ClientTabs', { screen: 'Tracking', params: { orderId } })
      }
    },
    [rubro],
  )

  const elegir = useCallback(
    async (bidId: string) => {
      if (!visible) return
      const orderId = visible.orderId
      setEligiendo(true)
      try {
        await bidService.accept(orderId, bidId)
        // Elegida: las ofertas de este pedido se borran aquí mismo, sin esperar
        // a que el servidor avise por cada una (antes quedaban y reaparecían).
        useOfertasStore.getState().olvidarPedido(orderId)
        notify.success('Repartidor asignado', 'Ya va en camino a recoger tu pedido.')
        // Al seguimiento: ahí está el repartidor en el mapa, el chat y el
        // código de confirmación de la entrega.
        irAlSeguimiento(orderId)
      } catch (err) {
        notify.error('No se pudo elegir', notifyError(err, 'Prueba con otra oferta.'))
      } finally {
        setEligiendo(false)
      }
    },
    [visible, descartar, irAlSeguimiento],
  )

  const verTodas = useCallback(() => {
    if (!visible) return
    const orderId = visible.orderId
    descartar(orderId)
    // 2026-11-12: un mandado que todavía busca repartidor no se ve en el
    // Seguimiento (eso es para cuando ya tiene repartidor): se vuelve a su espera
    // en el mapa, donde están sus ofertas y su tarifa. Con varios mandados vivos,
    // este puede no ser el que el mapa estaba mostrando.
    const order = useOrderStore.getState().orders.find((o) => o.id === orderId)
    if (rubro !== 'MERCHANT' && order?.status === 'PENDING_ASSIGNMENT') {
      useErrandDraftStore.getState().retomarEspera(order)
      navegar('ClientTabs', { screen: 'Main', params: { screen: 'Home' } })
      return
    }
    irAlSeguimiento(orderId)
  }, [visible, descartar, irAlSeguimiento, rubro])

  // Se desmonta del todo cuando no hay nada: mientras la animación corre sigue
  // en pantalla, y después deja de existir para no comerse toques.
  const [montada, setMontada] = useState(false)
  useEffect(() => {
    if (hay) setMontada(true)
    else {
      const id = setTimeout(() => setMontada(false), 240)
      return () => clearTimeout(id)
    }
  }, [hay])

  if (!montada || !visible) return null

  const { bids, orderId } = visible
  const sobran = bids.length - MAX_VISIBLES

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.capa,
        {
          opacity: desliz,
          transform: [{ translateY: desliz.interpolate({ inputRange: [0, 1], outputRange: [280, 0] }) }],
        },
      ]}
    >
      <View style={[styles.hoja, { paddingBottom: insets.bottom + spacing.md }]}>
        <View style={styles.agarre} />

        <View style={styles.encabezado}>
          <View style={styles.titulo}>
            <Ionicons name="pricetag" size={18} color={Colors.primary} />
            <Text style={styles.tituloText}>
              {bids.length === 1 ? 'Tienes una oferta' : `Tienes ${bids.length} ofertas`}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => descartar(orderId)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel="Cerrar"
          >
            <Ionicons name="close" size={22} color={Colors.textSecondary} />
          </TouchableOpacity>
        </View>

        {bids.slice(0, MAX_VISIBLES).map((bid) => (
          <BidRow key={bid.id} bid={bid} onChoose={elegir} busy={eligiendo} />
        ))}

        <TouchableOpacity accessibilityRole="button" style={styles.verTodas} onPress={verTodas}>
          <Text style={styles.verTodasText}>
            {sobran > 0 ? `Ver las ${bids.length} en el pedido` : 'Ver el pedido'}
          </Text>
          <Ionicons name="chevron-forward" size={16} color={Colors.primary} />
        </TouchableOpacity>
      </View>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  capa: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  hoja: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.margin,
    paddingTop: spacing.sm,
    gap: spacing.sm,
    ...clayShadow,
  },
  agarre: {
    alignSelf: 'center',
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.border,
    marginBottom: spacing.sm,
  },
  encabezado: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titulo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tituloText: {
    ...typography.bodyBold,
  },
  verTodas: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: spacing.sm,
  },
  verTodasText: {
    ...typography.small,
    color: Colors.primaryText,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
  },
})
