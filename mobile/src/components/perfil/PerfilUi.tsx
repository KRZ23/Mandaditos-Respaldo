import React, { useState } from 'react'
import { View, Text, StyleSheet, TouchableOpacity, TextInput, ActivityIndicator } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { authService } from '../../services'
import { useAuthStore } from '../../store/authStore'
import { Colors } from '../../theme/colors'
import { typography, radius, clayShadow, spacing } from '../../theme/claymorphism'
import { errorDeCelular, normalizarCelular } from '../../utils/identidad'
import { notify } from '../../store/feedbackStore'
import { notifyError } from '../../utils/errorMessage'

// ============================================================
// Piezas del perfil (2026-11-12)
// ============================================================
// Las comparten el perfil del cliente y el del repartidor: tarjetas blancas
// sobre crema, íconos en baldosa, secciones en versalitas. Salieron de
// `screens/client/ProfileScreen.tsx` para que los dos perfiles no diverjan.

/** Baldosa de ícono, la misma del menú lateral. */
export const IconTile = ({ name, tone = 'neutral' }: { name: keyof typeof Ionicons.glyphMap; tone?: 'neutral' | 'brand' | 'warn' }) => (
  <View style={[styles.tile, tone === 'brand' && styles.tileBrand, tone === 'warn' && styles.tileWarn]}>
    <Ionicons
      name={name}
      size={19}
      color={tone === 'brand' ? Colors.primary : tone === 'warn' ? Colors.warningText : Colors.textSecondary}
    />
  </View>
)

/**
 * Teléfono editable (plan 90). Una cuenta creada con Google nace sin teléfono
 * —Google no lo entrega—, y sin él el repartidor no tiene a quién llamar. No es
 * una compuerta: se sugiere aquí y se puede agregar o cambiar cuando quiera.
 */
export const TelefonoEditable = ({ phone }: { phone?: string | null }) => {
  const updateUser = useAuthStore((s) => s.updateUser)
  const [editando, setEditando] = useState(false)
  const [valor, setValor] = useState(phone ?? '')
  const [guardando, setGuardando] = useState(false)

  const guardar = async () => {
    const limpio = normalizarCelular(valor)
    const motivo = errorDeCelular(limpio)
    if (motivo) {
      notify.warning(motivo)
      return
    }
    setGuardando(true)
    try {
      const actualizado = await authService.updateProfile({ phone: limpio })
      updateUser({ phone: actualizado.phone ?? limpio })
      setEditando(false)
      notify.success('Teléfono guardado')
    } catch (err) {
      notifyError(err, 'No se pudo guardar el teléfono')
    } finally {
      setGuardando(false)
    }
  }

  if (!editando && phone) {
    return (
      <View style={styles.row}>
        <IconTile name="call-outline" />
        <View style={styles.rowText}>
          <Text style={styles.rowLabel}>Celular</Text>
          <Text style={styles.rowValue}>{phone}</Text>
        </View>
        <TouchableOpacity
          onPress={() => {
            setValor(phone)
            setEditando(true)
          }}
          accessibilityRole="button"
          accessibilityLabel="Cambiar celular"
          style={styles.rowAction}
        >
          <Text style={styles.rowActionText}>Cambiar</Text>
        </TouchableOpacity>
      </View>
    )
  }

  return (
    <View style={styles.row}>
      <IconTile name="call-outline" tone={phone ? 'neutral' : 'warn'} />
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>Celular</Text>
        {!phone && <Text style={styles.telefonoAviso}>Agrégalo para que el repartidor pueda llamarte.</Text>}
        <View style={styles.telefonoFila}>
          <TextInput
            style={styles.telefonoInput}
            value={valor}
            onChangeText={(v) => setValor(v.replace(/\D/g, '').slice(0, 9))}
            placeholder="987654321"
            placeholderTextColor={Colors.textDisabled}
            keyboardType="phone-pad"
            maxLength={9}
            accessibilityLabel="Celular"
            autoFocus={Boolean(phone)}
          />
          <TouchableOpacity
            style={styles.telefonoGuardar}
            onPress={guardar}
            disabled={guardando}
            accessibilityRole="button"
            accessibilityLabel="Guardar celular"
          >
            {guardando ? (
              <ActivityIndicator size="small" color={Colors.white} />
            ) : (
              <Text style={styles.telefonoGuardarTexto}>Guardar</Text>
            )}
          </TouchableOpacity>
        </View>
        {phone ? (
          <TouchableOpacity onPress={() => setEditando(false)} accessibilityRole="button" style={styles.cancelarEdicion}>
            <Text style={styles.cancelarEdicionTexto}>Cancelar</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  )
}

export const perfilStyles = StyleSheet.create({
  pantalla: { flex: 1, backgroundColor: Colors.background },
  scroll: { padding: spacing.md + 4, gap: 0 },
  flex: { flex: 1 },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    overflow: 'hidden',
    ...clayShadow,
  },
  identidad: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md + 2,
  },
  camara: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: Colors.surface,
  },
  identidadTexto: { flex: 1, gap: 2 },
  nombre: {
    ...typography.title,
    fontFamily: 'NunitoSans_800ExtraBold',
  },
  email: {
    ...typography.caption,
    color: Colors.textSecondary,
  },
  rolChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: Colors.chipBg,
  },
  rolTexto: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.primaryText,
  },
  stats: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    backgroundColor: Colors.background,
  },
  stat: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.md - 2,
  },
  statValor: {
    ...typography.title,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textPrimary,
  },
  statLabel: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  statDivisor: {
    width: 1,
    backgroundColor: Colors.border,
    marginVertical: spacing.sm,
  },
  seccion: {
    ...typography.small,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
    marginLeft: 4,
  },
  seccionFila: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  seccionSinMargen: { marginTop: 0, marginBottom: 0 },
  verTodos: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 4 },
  verTodosTexto: {
    ...typography.caption,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.primaryText,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
  },
  rowText: { flex: 1, gap: 1 },
  rowLabel: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  rowValue: {
    ...typography.body,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.textPrimary,
  },
  rowAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  rowActionText: {
    ...typography.caption,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.primaryText,
  },
  tile: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.background,
  },
  tileBrand: { backgroundColor: Colors.chipBg },
  tileWarn: { backgroundColor: Colors.warningBg },
  tileError: { backgroundColor: Colors.errorBg },
  divisor: {
    height: 1,
    backgroundColor: Colors.border,
    marginLeft: spacing.md + 38 + 12,
  },
  monto: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.primaryText,
  },
  paginacion: { borderTopWidth: 1, borderTopColor: Colors.border, padding: spacing.sm },
  paginaIndicador: { ...typography.small, color: Colors.textSecondary, textAlign: 'center', marginBottom: 4 },
  paginas: { flexDirection: 'row', justifyContent: 'center', gap: 4 },
  paginaBoton: { flex: 1, maxWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
  paginaActiva: { backgroundColor: Colors.primary },
  paginaNumero: { ...typography.bodyBold, color: Colors.primaryText },
  paginaNumeroActivo: { color: Colors.white },
  vacio: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.md,
  },
  vacioTexto: {
    ...typography.caption,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  modos: { gap: spacing.sm },
  salirTexto: { color: Colors.errorText },
  borrar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 44,
    marginTop: spacing.md,
  },
  borrarTexto: {
    ...typography.caption,
    fontFamily: 'NunitoSans_500Medium',
    color: Colors.textSecondary,
  },
  version: {
    ...typography.small,
    color: Colors.textDisabled,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  telefonoAviso: {
    ...typography.small,
    color: Colors.warningText,
    marginTop: 2,
  },
  telefonoFila: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  telefonoInput: {
    ...typography.body,
    flex: 1,
    backgroundColor: Colors.background,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.borderWarm,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  telefonoGuardar: {
    backgroundColor: Colors.primary,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    minHeight: 44,
    justifyContent: 'center',
  },
  telefonoGuardarTexto: {
    ...typography.bodyBold,
    color: Colors.white,
  },
  cancelarEdicion: { alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center' },
  cancelarEdicionTexto: {
    ...typography.caption,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.textSecondary,
  },
})
const styles = perfilStyles
