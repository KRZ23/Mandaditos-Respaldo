// Burbuja de mensaje (Ciclo 15). Míos a la derecha (coral), del otro a la
// izquierda (blanco). Si el descifrado falló (clave rotada tras reinstalar)
// se muestra un placeholder, nunca se rompe la pantalla.

import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'
import type { ChatMessage } from '../../ws/types'
import type { MessageStatus } from '../../store/chatStore'

interface MessageBubbleProps {
  message: ChatMessage
  isMine: boolean
  plaintext?: string
  status?: MessageStatus
}

const STATUS_ICON: Record<MessageStatus, { name: keyof typeof Ionicons.glyphMap; color: string }> = {
  sending: { name: 'time-outline', color: Colors.textSecondary },
  sent: { name: 'checkmark', color: Colors.textSecondary },
  queued: { name: 'cloud-upload-outline', color: Colors.warning },
  failed: { name: 'alert-circle-outline', color: Colors.error },
}

function formatTime(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export const MessageBubble = ({ message, isMine, plaintext, status }: MessageBubbleProps) => {
  const showPlain = plaintext !== undefined && plaintext !== null
  const statusInfo = isMine && status ? STATUS_ICON[status] : null
  const isRead = isMine && !!message.readAt

  return (
    <View style={[styles.row, isMine ? styles.rowMine : styles.rowOther]}>
      <View style={[styles.bubble, isMine ? styles.bubbleMine : styles.bubbleOther]}>
        {showPlain ? (
          <Text style={[styles.text, isMine ? styles.textMine : styles.textOther]}>{plaintext}</Text>
        ) : (
          <Text style={[styles.text, styles.placeholder]}>Mensaje no disponible</Text>
        )}
        <View style={styles.meta}>
          {statusInfo && (
            <Ionicons name={statusInfo.name} size={12} color={statusInfo.color} />
          )}
          {isRead && (
            <Ionicons name="checkmark-done" size={12} color={Colors.success} />
          )}
          <Text style={[styles.time, isMine ? styles.timeMine : styles.timeOther]}>
            {formatTime(message.createdAt)}
          </Text>
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    marginVertical: 2,
    paddingHorizontal: 12,
  },
  rowMine: {
    justifyContent: 'flex-end',
  },
  rowOther: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '78%',
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  bubbleMine: {
    backgroundColor: Colors.primary,
    borderBottomRightRadius: radius.sm,
    ...clayShadow,
  },
  bubbleOther: {
    backgroundColor: Colors.surface,
    borderBottomLeftRadius: radius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  text: {
    ...typography.body,
    fontSize: 15,
  },
  textMine: {
    color: Colors.white,
  },
  textOther: {
    color: Colors.textPrimary,
  },
  placeholder: {
    color: Colors.textDisabled,
    fontStyle: 'italic',
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 3,
    marginTop: 3,
  },
  time: {
    fontFamily: 'NunitoSans_400Regular',
    fontSize: 10,
  },
  timeMine: {
    color: Colors.onPrimaryMuted,
  },
  timeOther: {
    color: Colors.textSecondary,
  },
})
