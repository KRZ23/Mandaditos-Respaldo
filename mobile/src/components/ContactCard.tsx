// Tarjeta de contacto de la contraparte (Ciclo 15, Parte 1 y 2).
// Reemplaza a DriverInfoCard (código muerto). Se auto-sirve de
// GET /orders/:id/contact — el servidor decide quién ve a quién.
//
// Solo se muestra en pedidos activos (ASSIGNED…IN_TRANSIT): en DELIVERED y
// terminales el teléfono y el chat quedan ocultos (ciclo de vida del plan).
// Sin contacto (sin repartidor asignado, 403, sin red) → no renderiza nada.

import React, { useEffect, useState } from 'react'
import { View, Text, TouchableOpacity, Linking, StyleSheet } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Ionicons } from '@expo/vector-icons'
import { orderService } from '../services'
import { notify } from '../store/feedbackStore'
import { Colors, tint } from '../theme/colors'
import { clay, typography, radius, clayShadow, clayPrimaryShadow } from '../theme/claymorphism'
import { toE164Peru, toWhatsappNumber } from '../utils'
import { UserAvatar } from './UserAvatar'
import type { OrderContact, OrderStatus } from '../types'
import type { RootStackParamList } from '../types/navigation'

const ACTIVE_STATUSES: OrderStatus[] = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT']

interface ContactCardProps {
  orderId: string
  status: OrderStatus
  /**
   * Aclaración bajo el nombre. La usa la entrega activa cuando el mandado es
   * para un tercero: ahí "Tu cliente" es correcto pero se confunde con quien
   * abre la puerta, y son dos personas distintas.
   */
  hint?: string
}

export const ContactCard = ({ orderId, status, hint }: ContactCardProps) => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const [contact, setContact] = useState<OrderContact | null>(null)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let cancelled = false
    orderService
      .getContact(orderId)
      .then((c) => {
        if (!cancelled) setContact(c)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [orderId])

  // Oculto en estados cerrados y cuando el servidor no dio contraparte.
  if (!ACTIVE_STATUSES.includes(status) || !loaded || !contact) {
    return null
  }

  const handleCall = async () => {
    try {
      await Linking.openURL(`tel:${toE164Peru(contact.phone)}`)
    } catch {
      notify.error('No se pudo llamar', 'Abre el marcador e ingresa el número a mano')
    }
  }

  const handleWhatsApp = async () => {
    try {
      await Linking.openURL(`https://wa.me/${toWhatsappNumber(contact.phone)}`)
    } catch {
      notify.error('WhatsApp no disponible', 'Abre la conversación desde la app de WhatsApp')
    }
  }

  const handleChat = () => {
    navigation.navigate('Chat', { orderId, counterpartName: contact.name })
  }

  const handleProfile = () => {
    navigation.navigate('DriverProfile', { driverId: contact.counterpartId })
  }

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <UserAvatar
          userId={contact.counterpartId}
          photoFileName={contact.photoFileName ?? null}
          firstName={contact.name.split(' ')[0]}
          lastName={contact.name.split(' ')[1]}
          size={48}
        />
        <View style={styles.info}>
          <Text style={styles.name}>{contact.name}</Text>
          <Text style={styles.roleLabel}>
            {contact.counterpartRole === 'DRIVER' ? 'Tu repartidor' : 'Tu cliente'}
          </Text>
          {hint ? <Text style={styles.hint}>{hint}</Text> : null}
        </View>
      </View>

      <View style={styles.actions}>
        {contact.canCall && (
          <>
            <TouchableOpacity accessibilityRole="button" style={[styles.actionButton, styles.callButton]} onPress={handleCall}>
              <Ionicons name="call-outline" size={20} color={Colors.white} />
              <Text style={styles.actionText}>Llamar</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={[styles.actionButton, styles.waButton]} onPress={handleWhatsApp}>
              <Ionicons name="logo-whatsapp" size={20} color={Colors.white} />
              <Text style={styles.actionText}>WhatsApp</Text>
            </TouchableOpacity>
          </>
        )}
        <TouchableOpacity accessibilityRole="button" style={[styles.actionButton, styles.chatButton]} onPress={handleChat}>
          <Ionicons name="chatbubble-ellipses-outline" size={20} color={Colors.textPrimary} />
          <Text style={[styles.actionText, styles.chatText]}>Chat</Text>
        </TouchableOpacity>
        {contact.counterpartRole === 'DRIVER' && (
          <TouchableOpacity accessibilityRole="button" style={[styles.actionButton, styles.profileButton]} onPress={handleProfile}>
            <Ionicons name="person-circle-outline" size={20} color={Colors.textPrimary} />
            <Text style={[styles.actionText, styles.profileText]}>Perfil</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    marginHorizontal: 16,
    marginTop: 8,
    padding: 16,
    borderRadius: radius.lg,
    ...clayShadow,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  info: {
    flex: 1,
  },
  name: {
    ...typography.bodyBold,
  },
  roleLabel: {
    ...typography.small,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  hint: {
    ...typography.small,
    color: Colors.textDisabled,
    marginTop: 2,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
  // 2026-11-09: ícono arriba y texto abajo. En fila los cuatro no cabían y
  // "WhatsApp" salía cortado.
  actionButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 60,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: radius.md,
  },
  // El verde oscuro (`successText`): con el teal de relleno la letra blanca
  // chica daba 2.3:1 y no se leía al sol.
  callButton: {
    backgroundColor: Colors.successText,
    ...clayShadow,
  },
  waButton: {
    backgroundColor: Colors.successText,
    ...clayShadow,
  },
  chatButton: {
    // Opaco por el mismo motivo que `onlineBg`: con alfa se cuela la sombra.
    backgroundColor: tint(Colors.primary, 0x22 / 255),
    borderWidth: 1,
    borderColor: Colors.primary,
    ...clayShadow,
  },
  actionText: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.white,
  },
  chatText: {
    color: Colors.primaryText,
  },
  profileButton: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    ...clayShadow,
  },
  profileText: {
    color: Colors.textPrimary,
  },
})
