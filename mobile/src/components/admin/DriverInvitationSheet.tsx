import React from 'react'
import { View, Text, Modal, Pressable, TouchableOpacity, StyleSheet, Share } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import * as Clipboard from 'expo-clipboard'
import { notify } from '../../store/feedbackStore'
import { Colors } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'
import type { DriverInvitation } from '../../types/admin'

/**
 * El enlace para que un repartidor nuevo confirme su cuenta (ciclo 85): abre
 * la app en la pantalla de crear contraseña.
 *
 * Sale al terminar el alta y al pedir un enlace nuevo. El correo ya se mandó,
 * pero no siempre llega —o se lee tarde—, y por eso el enlace se muestra para
 * mandarlo por WhatsApp o SMS. Es `https`: un `mandaditos://` pegado en WhatsApp
 * no se puede tocar.
 *
 * Es una credencial de un solo uso. La hoja lo dice, para que no termine en un
 * grupo.
 */

interface Props {
  visible: boolean
  /** A quién va, para el texto del mensaje que se comparte. */
  nombre: string
  invitation: DriverInvitation | null
  /** Nace en revisión: tiene que subir sus papeles antes de poder repartir. */
  enRevision?: boolean
  /**
   * El dueño de un comercio crea su contraseña en el panel web y no en la app:
   * cambian el mensaje y los pasos, el enlace es el mismo tipo de credencial.
   */
  comercio?: string
  onClose: () => void
}

const fechaVence = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  })

export const DriverInvitationSheet = ({ visible, nombre, invitation, enRevision, comercio, onClose }: Props) => {
  const insets = useSafeAreaInsets()
  if (!invitation) return null

  const vence = fechaVence(invitation.expiresAt)
  const mensaje = comercio
    ? `Hola, ${nombre}. Ya está la cuenta de ${comercio} en Mandaditos. ` +
      `Abre este enlace para crear tu contraseña del panel de comercios ` +
      `(sirve una sola vez y vence el ${vence}):\n\n` +
      invitation.link
    : `Hola, ${nombre}. Ya tienes tu cuenta de repartidor en Mandaditos. ` +
      `Ábrela desde tu teléfono para confirmarla: se abre la app y ahí creas tu contraseña ` +
      `(sirve una sola vez y vence el ${vence}):\n\n` +
      invitation.link

  const copiar = async () => {
    await Clipboard.setStringAsync(invitation.link)
    notify.success('Enlace copiado')
  }

  const compartir = async () => {
    try {
      await Share.share({ message: mensaje })
    } catch {
      // Cerró el menú de compartir: no hay nada que avisar.
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessible={false} style={styles.overlay} onPress={onClose}>
        <Pressable accessible={false} style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]} onPress={() => {}}>
          <View style={styles.handle} />
          <Text style={styles.title}>Enlace para {nombre}</Text>

          <View
            style={[styles.estado, { backgroundColor: invitation.emailSent ? Colors.successBg : Colors.warningBg }]}
          >
            <Ionicons
              name={invitation.emailSent ? 'mail-outline' : 'alert-circle-outline'}
              size={18}
              color={invitation.emailSent ? Colors.success : Colors.warning}
            />
            <Text style={styles.estadoTexto}>
              {invitation.emailSent
                ? 'Le mandamos el enlace por correo. Si no le llega, compártelo por aquí.'
                : 'El correo no salió. Compártele el enlace por WhatsApp o SMS.'}
            </Text>
          </View>

          <View style={styles.caja}>
            <Text style={styles.enlace} selectable numberOfLines={3}>
              {invitation.link}
            </Text>
            <Text style={styles.vence}>Vence el {fechaVence(invitation.expiresAt)}</Text>
          </View>

          <View style={styles.acciones}>
            <TouchableOpacity accessibilityRole="button" style={styles.secundario} onPress={copiar}>
              <Ionicons name="copy-outline" size={18} color={Colors.textPrimary} />
              <Text style={styles.secundarioTexto}>Copiar</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={styles.primario} onPress={compartir}>
              <Ionicons name="share-social-outline" size={18} color={Colors.white} />
              <Text style={styles.primarioTexto}>Compartir</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.pasos}>
            <Text style={styles.paso}>• Sirve una sola vez. Mándaselo solo a {nombre}.</Text>
            {comercio ? (
              <Text style={styles.paso}>
                • Con su contraseña entra al panel de comercios con este correo.
              </Text>
            ) : (
              <Text style={styles.paso}>• Asígnale un turno en Turnos: sin turno no puede ponerse en línea.</Text>
            )}
            {enRevision ? (
              <Text style={styles.paso}>
                • Su cuenta está en revisión hasta que suba sus documentos y los apruebes.
              </Text>
            ) : null}
          </View>

          <TouchableOpacity accessibilityRole="button" style={styles.listo} onPress={onClose}>
            <Text style={styles.listoTexto}>Listo</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: Colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 14,
  },
  handle: {
    alignSelf: 'center',
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.border,
    marginBottom: 6,
  },
  title: { ...typography.title, color: Colors.textPrimary },
  estado: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.md, padding: 12 },
  estadoTexto: { ...typography.small, color: Colors.textPrimary, flex: 1 },
  caja: { backgroundColor: Colors.surface, borderRadius: radius.md, padding: 16, gap: 8 },
  enlace: { ...typography.caption, color: Colors.textPrimary },
  vence: { ...typography.small, color: Colors.textSecondary },
  acciones: { flexDirection: 'row', gap: 12 },
  secundario: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: radius.lg,
    backgroundColor: Colors.surface,
  },
  secundarioTexto: { ...typography.bodyBold, color: Colors.textPrimary },
  primario: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: radius.lg,
    backgroundColor: Colors.primary,
    ...clayShadow,
  },
  primarioTexto: { ...typography.bodyBold, color: Colors.white },
  pasos: { gap: 4 },
  paso: { ...typography.small, color: Colors.textSecondary },
  listo: { alignItems: 'center', paddingVertical: 12 },
  listoTexto: { ...typography.bodyBold, color: Colors.textSecondary },
})
