import React, { useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Linking,
} from 'react-native'
import { useNavigation } from '@react-navigation/native'
import { API_BASE_URL } from '../../services'
import { Ionicons } from '@expo/vector-icons'
import { useAuthStore } from '../../store/authStore'
import { useOrderStore } from '../../store/orderStore'
import { OrderStatusBadge } from '../../components/OrderStatusBadge'
import { formatCurrency } from '../../utils'
import { AppHeader } from '../../components/AppHeader'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { UserAvatar } from '../../components/UserAvatar'
import { useProfilePhoto } from '../../hooks/useProfilePhoto'
import { useDeleteAccount } from '../../hooks/useDeleteAccount'
import { Colors } from '../../theme/colors'
import { typography, radius, clayShadow, spacing } from '../../theme/claymorphism'
import { CambiarModoButton } from '../../components/CambiarModoButton'
import { authService } from '../../services'
import { isValidPeruPhone } from '../../config/errandDetails'
import { notify } from '../../store/feedbackStore'
import { notifyError } from '../../utils/errorMessage'

/**
 * Teléfono editable (plan 90). Una cuenta creada con Google nace sin teléfono
 * —Google no lo entrega—, y sin él el repartidor no tiene a quién llamar. No es
 * una compuerta: se sugiere aquí y se puede agregar o cambiar cuando quiera.
 */
const TelefonoEditable = ({ phone }: { phone?: string | null }) => {
  const updateUser = useAuthStore((s) => s.updateUser)
  const [editando, setEditando] = useState(false)
  const [valor, setValor] = useState(phone ?? '')
  const [guardando, setGuardando] = useState(false)

  const guardar = async () => {
    const limpio = valor.trim()
    if (!limpio || !isValidPeruPhone(limpio)) {
      notify.warning('Escribe un celular peruano de 9 dígitos')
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
      <View style={styles.infoRow}>
        <Ionicons name="call-outline" size={20} color={Colors.textSecondary} />
        <View style={styles.infoContent}>
          <Text style={styles.infoLabel}>Teléfono</Text>
          <Text style={styles.infoValue}>{phone}</Text>
        </View>
        <TouchableOpacity
          onPress={() => setEditando(true)}
          accessibilityRole="button"
          accessibilityLabel="Cambiar teléfono"
          hitSlop={12}
        >
          <Ionicons name="create-outline" size={20} color={Colors.textSecondary} />
        </TouchableOpacity>
      </View>
    )
  }

  return (
    <View style={styles.infoRow}>
      <Ionicons name="call-outline" size={20} color={phone ? Colors.textSecondary : Colors.warning} />
      <View style={styles.infoContent}>
        <Text style={styles.infoLabel}>Teléfono</Text>
        {!phone && (
          <Text style={styles.telefonoAviso}>Agrégalo para que el repartidor pueda llamarte.</Text>
        )}
        <View style={styles.telefonoFila}>
          <TextInput
            style={styles.telefonoInput}
            value={valor}
            onChangeText={setValor}
            placeholder="987654321"
            placeholderTextColor={Colors.textDisabled}
            keyboardType="phone-pad"
            maxLength={15}
            accessibilityLabel="Teléfono"
          />
          <TouchableOpacity
            style={styles.telefonoGuardar}
            onPress={guardar}
            disabled={guardando}
            accessibilityRole="button"
            accessibilityLabel="Guardar teléfono"
          >
            {guardando ? (
              <ActivityIndicator size="small" color={Colors.white} />
            ) : (
              <Text style={styles.telefonoGuardarTexto}>Guardar</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </View>
  )
}

export const ProfileScreen = () => {
  const navigation = useNavigation<any>()
  const { user, logout } = useAuthStore()
  const { orders } = useOrderStore()
  const { ocupado, elegirOrigen } = useProfilePhoto()
  const { ocupado: borrando, pedirBorrado } = useDeleteAccount()
  // El FAB de Courier tapaba "Política de privacidad", y con tres botones
  // también la barra del sistema.
  const bottomSpace = useBottomSpace()
  // Historial solo con pedidos completados (y pagados): las canceladas se
  // borran de la BD y nunca aparecen acá.
  const completedOrders = orders.filter((o) => o.status === 'COMPLETED_CONFIRMED')

  if (!user) return null

  return (
    <View style={styles.pantalla}>
      <AppHeader title="Perfil" />
      <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: bottomSpace.scrollWithFab }}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.avatarBoton}
          onPress={elegirOrigen}
          disabled={ocupado}
          accessibilityRole="button"
          accessibilityLabel={user.photoFileName ? 'Cambiar mi foto' : 'Agregar mi foto'}
        >
          <UserAvatar
            userId={user.id}
            photoFileName={user.photoFileName}
            firstName={user.firstName}
            lastName={user.lastName}
            size={80}
            style={styles.avatar}
          />
          <View style={styles.camara}>
            {ocupado ? (
              <ActivityIndicator size="small" color={Colors.surface} />
            ) : (
              <Ionicons name="camera" size={15} color={Colors.surface} />
            )}
          </View>
        </TouchableOpacity>
        <Text style={styles.name}>{user.firstName} {user.lastName}</Text>
        <View style={styles.roleBadge}>
          <Ionicons name="person-outline" size={14} color={Colors.textSecondary} />
          <Text style={styles.roleText}>Cliente</Text>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Información Personal</Text>
        <View style={styles.infoCard}>
          <View style={styles.infoRow}>
            <Ionicons name="mail-outline" size={20} color={Colors.textSecondary} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>Email</Text>
              <Text style={styles.infoValue}>{user.email}</Text>
            </View>
          </View>
          <View style={styles.divider} />
          <TelefonoEditable phone={user.phone} />
        </View>
      </View>

      <View style={styles.historySection}>
        <Text style={styles.historyTitle}>Historial reciente</Text>
        {completedOrders.length === 0 ? (
          <Text style={styles.emptyText}>No tienes pedidos recientes</Text>
        ) : (
          completedOrders.slice(0, 5).map((order) => (
            <View key={order.id} style={styles.historyItem}>
              <View style={styles.historyRow}>
                <Text style={styles.historyAddress} numberOfLines={1}>
                  {order.deliveryAddress}
                </Text>
                <Text style={styles.historyAmount}>
                  {formatCurrency(order.deliveryFee)}
                </Text>
              </View>
              <OrderStatusBadge status={order.status} />
            </View>
          ))
        )}
      </View>

      {/* Ciclo 89: solo para quien el admin habilitó como repartidor o
          vinculó a un comercio. Sin la condición acá, la sección vacía dejaría
          su margen en el perfil de cualquier cliente. */}
      {user?.isDriver || user?.isMerchant ? (
        <View style={[styles.section, styles.modos]}>
          <CambiarModoButton hacia="DRIVER" />
          <CambiarModoButton hacia="MERCHANT" />
        </View>
      ) : null}

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Cuenta</Text>
        <TouchableOpacity accessibilityRole="button" style={styles.logoutButton} onPress={logout}>
          <Ionicons name="log-out-outline" size={20} color={Colors.error} />
          <Text style={styles.logoutText}>Cerrar Sesión</Text>
          <Ionicons name="chevron-forward" size={20} color={Colors.error} />
        </TouchableOpacity>

        {/* Ciclo 66. Play exige un camino de borrado dentro de la app desde que
            se puede crear una cuenta. Va debajo de "Cerrar sesión", en gris y
            no en rojo: el rojo ya lo tiene la salida, y dos botones rojos
            pegados es la forma de que alguien toque el que no era. */}
        <TouchableOpacity
          style={styles.borrarCuentaButton}
          onPress={pedirBorrado}
          disabled={borrando}
          accessibilityRole="button"
          accessibilityLabel="Eliminar mi cuenta"
        >
          {borrando ? (
            <ActivityIndicator size="small" color={Colors.textSecondary} />
          ) : (
            <Ionicons name="trash-outline" size={18} color={Colors.textSecondary} />
          )}
          <Text style={styles.borrarCuentaText}>Eliminar mi cuenta</Text>
        </TouchableOpacity>

        {/* Ciclo 67. Play espera que la política sea alcanzable desde la app y
            no solo desde la ficha de la tienda. Abre la misma URL pública que
            se declara en Play Console, así que nunca se desincronizan. */}
        <TouchableOpacity
          style={styles.enlaceLegal}
          onPress={() => void Linking.openURL(`${API_BASE_URL}/privacidad`)}
          accessibilityRole="link"
          accessibilityLabel="Política de privacidad"
        >
          <Ionicons name="shield-checkmark-outline" size={16} color={Colors.textSecondary} />
          <Text style={styles.enlaceLegalText}>Política de privacidad</Text>
        </TouchableOpacity>
      </View>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  modos: {
    gap: spacing.sm,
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
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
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
  pantalla: { flex: 1, backgroundColor: Colors.background },
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    alignItems: 'center',
    paddingBottom: 24,
    backgroundColor: Colors.surface,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    ...clayShadow,
  },
  avatarBoton: {
    marginBottom: 12,
  },
  avatar: {
    ...clayShadow,
  },
  camara: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: Colors.surface,
  },
  name: {
    ...typography.title,
  },
  roleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
    backgroundColor: Colors.chipBg,
    borderRadius: radius.full,
    ...clayShadow,
  },
  roleText: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  section: {
    paddingHorizontal: 20,
    paddingTop: 24,
  },
  sectionTitle: {
    ...typography.small,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 12,
  },
  infoCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    overflow: 'hidden',
    ...clayShadow,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  infoContent: {
    flex: 1,
    gap: 2,
  },
  infoLabel: {
    ...typography.small,
    color: Colors.textDisabled,
  },
  infoValue: {
    fontSize: 15,
    color: Colors.textPrimary,
    fontFamily: 'NunitoSans_500Medium',
    fontWeight: '500',
  },
  divider: {
    height: 1,
    backgroundColor: Colors.border,
    marginLeft: 48,
  },
  enlaceLegal: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
    paddingVertical: 12,
  },
  enlaceLegalText: {
    fontFamily: 'NunitoSans_400Regular',
    fontSize: 14,
    color: Colors.textSecondary,
  },
  borrarCuentaButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 12,
    paddingVertical: 12,
  },
  borrarCuentaText: {
    fontSize: 14,
    color: Colors.textSecondary,
    fontFamily: 'NunitoSans_500Medium',
    fontWeight: '500',
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    paddingVertical: 14,
    paddingHorizontal: 16,
    ...clayShadow,
  },
  logoutText: {
    fontSize: 15,
    color: Colors.errorText,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
    flex: 1,
  },
  historySection: {
    marginTop: 20,
    paddingHorizontal: 20,
  },
  historyTitle: {
    ...typography.bodyBold,
    marginBottom: 12,
  },
  historyItem: {
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    padding: 12,
    marginBottom: 8,
    ...clayShadow,
  },
  historyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  historyAddress: {
    flex: 1,
    fontFamily: 'NunitoSans_400Regular',
    fontSize: 13,
    color: Colors.textPrimary,
  },
  historyAmount: {
    fontSize: 13,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
    color: Colors.primaryText,
    marginLeft: 8,
  },
  emptyText: {
    fontFamily: 'NunitoSans_400Regular',
    fontSize: 13,
    color: Colors.textSecondary,
    textAlign: 'center',
    paddingVertical: 16,
  },
})
