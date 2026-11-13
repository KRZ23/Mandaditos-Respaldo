// Entrada de mensaje (Ciclo 15). El servidor es el que corta el chat; la UI
// solo deshabilita el botón (y el campo) en estados cerrados.

import React, { useState } from 'react'
import { View, TextInput, TouchableOpacity, StyleSheet } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { useKeyboardVisible } from '../../hooks/useKeyboardVisible'
import { Colors } from '../../theme/colors'
import { typography, radius, clayShadow, clayPrimaryShadow } from '../../theme/claymorphism'

interface ChatInputProps {
  /** Ciclo 41: mandar una foto. Sin él, el botón no aparece. */
  onSendPhoto?: () => void
  disabled?: boolean
  onSend: (text: string) => void | Promise<boolean | void>
}

export const ChatInput = ({ disabled, onSend, onSendPhoto }: ChatInputProps) => {
  const [text, setText] = useState('')
  const insets = useSafeAreaInsets()
  const tecladoAbierto = useKeyboardVisible()
  const canSend = !disabled && text.trim().length > 0

  const handleSend = async () => {
    if (!canSend) return
    const sent = await onSend(text)
    if (sent !== false) setText('')
  }

  // El teclado lo maneja el `KeyboardAvoidingView` de `ChatScreen`, que conoce
  // el alto del header. Tener uno acá también desplazaba el contenido doble.
  return (
    <View
      style={[
        styles.container,
        // Con el teclado cerrado la fila queda pegada al borde: sin este
        // margen, la barra de gestos de Android y el home indicator de iOS
        // tapan el campo. Con el teclado abierto esa barra queda debajo de él,
        // y sumarla dejaba un hueco entre el campo y el teclado.
        { paddingBottom: 10 + (tecladoAbierto ? 0 : insets.bottom) },
        disabled && styles.containerDisabled,
      ]}
    >
      {/* A la izquierda del campo, no al lado de Enviar: adjuntar es una
          acción previa a escribir, no una alternativa a mandar. */}
      {onSendPhoto && (
        <TouchableOpacity accessibilityLabel="Enviar una foto" accessibilityRole="button" style={styles.adjuntar} onPress={onSendPhoto} disabled={disabled}>
          <Ionicons name="camera-outline" size={22} color={Colors.textSecondary} />
        </TouchableOpacity>
      )}

      <TextInput
        style={styles.input}
        value={text}
        onChangeText={setText}
        placeholder={disabled ? 'Conversación cerrada' : 'Escribe un mensaje…'}
        placeholderTextColor={Colors.textDisabled}
        editable={!disabled}
        multiline
        maxLength={2000}
        onSubmitEditing={handleSend}
      />
      <TouchableOpacity accessibilityRole="button"
        style={[styles.sendButton, !canSend && styles.sendButtonDisabled]}
        onPress={handleSend}
        disabled={!canSend}
        accessibilityLabel="Enviar mensaje"
      >
        <Ionicons name="send" size={18} color={Colors.white} />
      </TouchableOpacity>
    </View>
  )
}

const styles = StyleSheet.create({
  adjuntar: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  container: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: Colors.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  containerDisabled: {
    opacity: 0.6,
  },
  input: {
    flex: 1,
    maxHeight: 120,
    minHeight: 42,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.background,
    paddingHorizontal: 14,
    paddingVertical: 10,
    ...typography.body,
    fontSize: 15,
    color: Colors.textPrimary,
  },
  sendButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...clayPrimaryShadow,
  },
  sendButtonDisabled: {
    backgroundColor: Colors.border,
    ...clayShadow,
  },
})
