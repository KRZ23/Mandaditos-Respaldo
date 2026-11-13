import { useTecladoAndroid } from '../../hooks/useTecladoAndroid'
import React from 'react'
import {
  View,
  Text,
  Modal,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { adminService } from '../../services'
import { errorMessage } from '../../utils/errorMessage'
import { Colors } from '../../theme/colors'
import { typography, radius } from '../../theme/claymorphism'
import type { AdminUser, DriverInvitation } from '../../types/admin'
import { useBottomSpace, usePageSheetTop } from '../../hooks/useBottomSpace'

/**
 * Alta de un repartidor desde el panel (ciclo 85).
 *
 * No pide contraseña: la crea el repartidor con el enlace que se le manda. El
 * admin nunca la conoce, y por eso tampoco puede entrar por él.
 *
 * Los papeles no se suben acá: los sube él desde su app y se aprueban en
 * Documentos, como siempre. Que el admin suba el DNI de otra persona abriría
 * una vía de suplantación que hoy no existe.
 */

interface Props {
  visible: boolean
  onClose: () => void
  onCreated: (r: {
    nombre: string
    accountStatus: AdminUser['account_status']
    invitation: DriverInvitation
  }) => void
  /** Ciclo 89: el correo era de un cliente y se lo habilitó con su cuenta. */
  onEnabled: (r: { nombre: string; accountStatus: AdminUser['account_status'] }) => void
}

const VACIO = { firstName: '', lastName: '', email: '', phone: '', vehiclePlate: '', reason: '' }
const MIN_MOTIVO = 10

export const NewDriverForm = ({ visible, onClose, onCreated, onEnabled }: Props) => {
  // En Android (de borde a borde) el teclado no achica el modal: se compensa acá.
  const teclado = useTecladoAndroid()
  const sheetTop = usePageSheetTop()
  const bottomSpace = useBottomSpace()
  const [form, setForm] = React.useState(VACIO)
  const [enviando, setEnviando] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  // Ciclo 89: el correo es de alguien que ya usa la app como cliente.
  const [cliente, setCliente] = React.useState<{ userId: string; nombre: string } | null>(null)

  const campo = (k: keyof typeof VACIO) => (t: string) => {
    setForm((f) => ({ ...f, [k]: t }))
    // Otro correo, otra persona: el aviso del cliente ya no corresponde.
    if (k === 'email') setCliente(null)
  }

  const cerrar = () => {
    if (enviando) return
    setForm(VACIO)
    setError(null)
    setCliente(null)
    onClose()
  }

  /** Ciclo 89: el correo era de un cliente; se le habilita la cuenta que ya tiene. */
  const habilitar = async () => {
    if (!cliente) return
    if (form.reason.trim().length < MIN_MOTIVO) {
      setError(`El motivo necesita al menos ${MIN_MOTIVO} caracteres`)
      return
    }
    setEnviando(true)
    setError(null)
    try {
      const r = await adminService.enableDriver(cliente.userId, {
        reason: form.reason.trim(),
        vehiclePlate: form.vehiclePlate.trim() || undefined,
        phone: form.phone.trim().length >= 6 ? form.phone.trim() : undefined,
      })
      const nombre = cliente.nombre
      setForm(VACIO)
      setCliente(null)
      onEnabled({ nombre, accountStatus: r.accountStatus })
    } catch (err) {
      setError(errorMessage(err, 'No se pudo habilitar'))
    } finally {
      setEnviando(false)
    }
  }

  const crear = async () => {
    // Lo obvio se dice acá; lo demás —correo repetido, formato— lo dice el
    // servidor, y su mensaje se muestra tal cual (ciclo 29).
    const faltante = !form.firstName.trim()
      ? 'Falta el nombre'
      : !form.lastName.trim()
        ? 'Falta el apellido'
        : !form.email.trim()
          ? 'Falta el correo'
          : form.phone.trim().length < 6
            ? 'Falta el teléfono'
            : form.reason.trim().length < MIN_MOTIVO
              ? `El motivo necesita al menos ${MIN_MOTIVO} caracteres`
              : null
    if (faltante) {
      setError(faltante)
      return
    }

    setEnviando(true)
    setError(null)
    try {
      const r = await adminService.createDriver({
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        vehiclePlate: form.vehiclePlate.trim() || undefined,
        reason: form.reason.trim(),
      })
      const nombre = form.firstName.trim()
      setForm(VACIO)
      onCreated({ nombre, accountStatus: r.accountStatus, invitation: r.invitation })
    } catch (err) {
      const datos = (err as { code?: string; datos?: { userId?: string; nombre?: string } } | null) ?? {}
      if (datos.code === 'cuenta_cliente' && datos.datos?.userId) {
        // No es un error: se ofrece habilitarlo con su misma cuenta.
        setCliente({ userId: datos.datos.userId, nombre: datos.datos.nombre ?? 'este cliente' })
        return
      }
      setError(errorMessage(err, 'No se pudo crear el repartidor'))
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={cerrar}>
      <KeyboardAvoidingView style={[{ flex: 1 }, { paddingBottom: teclado }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.container, { paddingTop: sheetTop }]}>
          <View style={styles.header}>
            <TouchableOpacity accessibilityRole="button" onPress={cerrar} style={styles.cerrar} accessibilityLabel="Cerrar">
              <Ionicons name="close" size={24} color={Colors.textPrimary} />
            </TouchableOpacity>
            <Text style={styles.titulo}>Nuevo repartidor</Text>
            <View style={{ width: 32 }} />
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={{ paddingBottom: bottomSpace.scroll }}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={styles.nota}>
              Le mandamos un correo para que confirme su cuenta: el botón abre la app y ahí crea su
              contraseña. También te mostramos el enlace al terminar, por si se lo quieres pasar por
              WhatsApp.
            </Text>

            <View style={styles.fila}>
              <View style={styles.mitad}>
                <Text style={styles.label}>Nombre *</Text>
                <TextInput
                  style={styles.input}
                  value={form.firstName}
                  onChangeText={campo('firstName')}
                  placeholder="Carlos"
                  placeholderTextColor={Colors.textDisabled}
                  autoCapitalize="words"
                />
              </View>
              <View style={styles.mitad}>
                <Text style={styles.label}>Apellido *</Text>
                <TextInput
                  style={styles.input}
                  value={form.lastName}
                  onChangeText={campo('lastName')}
                  placeholder="López"
                  placeholderTextColor={Colors.textDisabled}
                  autoCapitalize="words"
                />
              </View>
            </View>

            <Text style={styles.label}>Correo *</Text>
            <TextInput
              style={styles.input}
              value={form.email}
              onChangeText={campo('email')}
              placeholder="carlos@gmail.com"
              placeholderTextColor={Colors.textDisabled}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />

            <Text style={styles.label}>Teléfono *</Text>
            <TextInput
              style={styles.input}
              value={form.phone}
              onChangeText={campo('phone')}
              placeholder="999333444"
              placeholderTextColor={Colors.textDisabled}
              keyboardType="phone-pad"
            />

            <Text style={styles.label}>Placa del vehículo</Text>
            <TextInput
              style={styles.input}
              value={form.vehiclePlate}
              onChangeText={campo('vehiclePlate')}
              placeholder="Opcional. Él puede cambiarla después"
              placeholderTextColor={Colors.textDisabled}
              autoCapitalize="characters"
              maxLength={20}
            />

            <Text style={styles.label}>Motivo *</Text>
            <TextInput
              style={[styles.input, styles.motivo]}
              value={form.reason}
              onChangeText={campo('reason')}
              placeholder="Queda registrado con tu nombre. Ej.: se suma al piloto de Paita"
              placeholderTextColor={Colors.textDisabled}
              multiline
              maxLength={500}
            />

            {/* Ciclo 89. Antes esto era un "ya hay una cuenta con ese correo" y
                había que pedirle otro: terminaba con dos cuentas. */}
            {cliente ? (
              <View style={styles.clienteCaja}>
                <Text style={styles.clienteTitulo}>{cliente.nombre} ya usa la app como cliente</Text>
                <Text style={styles.clienteTexto}>
                  Puedes habilitar su misma cuenta como repartidor: conserva su contraseña y su
                  historial, y no le llega enlace. Pasa a repartir desde su perfil.
                </Text>
                <TouchableOpacity
                  style={[styles.habilitar, enviando && { opacity: 0.6 }]}
                  onPress={habilitar}
                  disabled={enviando}
                  accessibilityRole="button"
                >
                  {enviando ? (
                    <ActivityIndicator color={Colors.primary} />
                  ) : (
                    <Text style={styles.habilitarTexto}>Habilitar como repartidor</Text>
                  )}
                </TouchableOpacity>
              </View>
            ) : null}

            {error ? (
              <View style={styles.errorCaja}>
                <Text style={styles.errorTexto}>{error}</Text>
              </View>
            ) : null}

            <TouchableOpacity accessibilityRole="button"
              style={[styles.enviar, enviando && { opacity: 0.6 }]}
              onPress={crear}
              disabled={enviando}
              activeOpacity={0.8}
            >
              {enviando ? (
                <ActivityIndicator color={Colors.white} />
              ) : (
                <Text style={styles.enviarTexto}>Crear y enviar enlace</Text>
              )}
            </TouchableOpacity>

            <View style={{ height: 40 }} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  cerrar: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  titulo: { ...typography.title, color: Colors.textPrimary, flex: 1, textAlign: 'center' },
  scroll: { flex: 1, padding: 16 },
  nota: { ...typography.caption, color: Colors.textSecondary, marginBottom: 8 },
  fila: { flexDirection: 'row', gap: 12 },
  mitad: { flex: 1 },
  label: { ...typography.small, color: Colors.textSecondary, marginBottom: 4, marginTop: 12 },
  input: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    ...typography.body,
    color: Colors.textPrimary,
  },
  motivo: { minHeight: 80, textAlignVertical: 'top' },
  errorCaja: {
    backgroundColor: Colors.errorBg,
    borderRadius: radius.md,
    padding: 12,
    marginTop: 16,
  },
  errorTexto: { ...typography.small, color: Colors.errorText },
  enviar: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    padding: 16,
    marginTop: 20,
  },
  enviarTexto: { ...typography.bodyBold, color: Colors.white },
  clienteCaja: {
    backgroundColor: Colors.chipBg,
    borderRadius: radius.md,
    padding: 14,
    marginTop: 16,
    gap: 6,
  },
  clienteTitulo: { ...typography.bodyBold, color: Colors.textPrimary },
  clienteTexto: { ...typography.caption, color: Colors.textSecondary },
  habilitar: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderRadius: radius.lg,
    paddingVertical: 12,
    marginTop: 6,
  },
  habilitarTexto: { ...typography.bodyBold, color: Colors.primary },
})
