import React, { useCallback, useEffect, useState } from 'react'
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  Linking,
} from 'react-native'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import { API_BASE_URL } from '../../services'
import { NavAppSheet } from '../../components/NavAppSheet'
import {
  getPreferredNavApp,
  setPreferredNavApp,
  type NavApp,
} from '../../utils/externalNavigation'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Ionicons } from '@expo/vector-icons'
import { useAuthStore } from '../../store/authStore'
import { authService, driverService } from '../../services'
import { notify } from '../../store/feedbackStore'
import { notifyError } from '../../utils/errorMessage'
import { CambiarModoButton } from '../../components/CambiarModoButton'
import { AppHeader } from '../../components/AppHeader'
import { UserAvatar } from '../../components/UserAvatar'
import { useProfilePhoto } from '../../hooks/useProfilePhoto'
import { useDeleteAccount } from '../../hooks/useDeleteAccount'
import { Colors } from '../../theme/colors'
import { clay, typography, spacing, radius, clayShadow, clayPrimaryShadow } from '../../theme/claymorphism'
import type { RootStackParamList } from '../../types/navigation'
import { useBottomSpace } from '../../hooks/useBottomSpace'

type ProfileNavProp = NativeStackNavigationProp<RootStackParamList, 'DriverTabs'>

export const ProfileScreen = () => {
  const bottomSpace = useBottomSpace()
  const { user, updateUser, logout } = useAuthStore()
  const navigation = useNavigation<ProfileNavProp>()
  const { ocupado: subiendoFoto, elegirOrigen } = useProfilePhoto()
  const { ocupado: borrando, pedirBorrado } = useDeleteAccount()

  // Ciclo 40: la app con la que navega. `null` = todavía no eligió.
  const [navApp, setNavApp] = React.useState<NavApp | null>(null)
  const [eligiendoNav, setEligiendoNav] = React.useState(false)
  React.useEffect(() => {
    getPreferredNavApp().then(setNavApp)
  }, [])

  // Ciclo 34: las tarjetas mostraban "--" fijo — no había fetch ni endpoint.
  const [stats, setStats] = useState<{ deliveriesCount: number; ratingAvg: number | null; activeDays: number } | null>(null)
  const [plate, setPlate] = useState(user?.vehiclePlate ?? '')
  const [savingPlate, setSavingPlate] = useState(false)

  // Entregas y calificación cambian con cada viaje: se releen al entrar, no
  // una sola vez en la vida de la pantalla.
  useFocusEffect(
    useCallback(() => {
    let cancelled = false
    driverService
      .getMyStats()
      .then((s) => {
        if (!cancelled) {
          setStats(s)
          setPlate(s.vehiclePlate ?? '')
        }
      })
      .catch((err) => {
        if (!cancelled) notifyError(err, 'No se pudieron cargar las estadísticas')
      })
      return () => {
        cancelled = true
      }
    }, []),
  )

  if (!user) return null

  const savePlate = async () => {
    setSavingPlate(true)
    try {
      const updated = await authService.updateProfile({ vehiclePlate: plate.trim() })
      updateUser({ vehiclePlate: updated.vehiclePlate })
      notify.success('Matrícula guardada')
    } catch (err) {
      notifyError(err, 'No se pudo guardar la matrícula')
    } finally {
      setSavingPlate(false)
    }
  }

  return (
    <View style={styles.pantalla}>
      <AppHeader title="Perfil" />
      <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: bottomSpace.scroll }}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.avatarBoton}
          onPress={elegirOrigen}
          disabled={subiendoFoto}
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
            {subiendoFoto ? (
              <ActivityIndicator size="small" color={Colors.surface} />
            ) : (
              <Ionicons name="camera" size={15} color={Colors.surface} />
            )}
          </View>
        </TouchableOpacity>
        <Text style={styles.name}>{user.firstName} {user.lastName}</Text>
        <View style={styles.roleBadge}>
          <Ionicons name="bicycle-outline" size={14} color={Colors.warning} />
          <Text style={styles.roleText}>Repartidor</Text>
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
          <View style={styles.infoRow}>
            <Ionicons name="call-outline" size={20} color={Colors.textSecondary} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>Teléfono</Text>
              <Text style={styles.infoValue}>{user.phone}</Text>
            </View>
          </View>
        </View>
      </View>

      <View style={styles.statsSection}>
        <Text style={styles.statsTitle}>Estadísticas</Text>
        <View style={styles.statsGrid}>
          <View style={styles.statCard}>
            <Text style={styles.statValue}>{stats?.deliveriesCount ?? '—'}</Text>
            <Text style={styles.statLabel}>Entregas</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statValue}>
              {stats?.ratingAvg != null ? stats.ratingAvg.toFixed(1) : '—'}
            </Text>
            <Text style={styles.statLabel}>Calificación</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statValue}>{stats?.activeDays ?? '—'}</Text>
            <Text style={styles.statLabel}>Días activo</Text>
          </View>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Mi perfil público</Text>
        <View style={styles.infoCard}>
          <View style={styles.infoRow}>
            <Ionicons name="car-outline" size={20} color={Colors.textSecondary} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>Matrícula del vehículo</Text>
              <TextInput
                style={styles.plateInput}
                value={plate}
                onChangeText={setPlate}
                placeholder="Ej. ABC-123"
                placeholderTextColor={Colors.textDisabled}
                maxLength={20}
                autoCapitalize="characters"
              />
            </View>
          </View>
          <View style={styles.plateActions}>
            <TouchableOpacity accessibilityRole="button"
              style={[styles.actionButton, styles.saveButton]}
              onPress={savePlate}
              disabled={savingPlate}
            >
              <Text style={styles.saveButtonText}>
                {savingPlate ? 'Guardando...' : 'Guardar matrícula'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button"
              style={[styles.actionButton, styles.viewButton]}
              onPress={() => navigation.navigate('DriverProfile', { driverId: user.id })}
            >
              <Ionicons name="eye-outline" size={16} color={Colors.primary} />
              <Text style={styles.viewButtonText}>Ver cómo me ven</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Ciclo 89: solo para quien el admin habilitó como repartidor. Sin la
          condición acá, la sección vacía dejaría su margen en el perfil de
          cualquier cliente. */}
      {user?.isDriver ? (
        <View style={styles.section}>
          <CambiarModoButton hacia="CLIENT" />
        </View>
      ) : null}

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Cuenta</Text>
        {/* Ciclo 40: cambiar la app de navegación. Se elige la primera vez al
            tocar "Navegar"; acá se puede corregir sin tener que reinstalar. */}
        <TouchableOpacity accessibilityRole="button" style={styles.documentosButton} onPress={() => setEligiendoNav(true)}>
          <Ionicons name="navigate-outline" size={20} color={Colors.textPrimary} />
          <Text style={styles.documentosText}>App de navegación</Text>
          <Text style={styles.navActual}>
            {navApp === 'waze' ? 'Waze' : navApp === 'google' ? 'Google Maps' : 'Preguntar'}
          </Text>
          <Ionicons name="chevron-forward" size={20} color={Colors.textSecondary} />
        </TouchableOpacity>

        {/* Ciclo 39: sin este acceso, un repartidor al que le falta un papel no
            tendría dónde subirlo — solo un interruptor que le devuelve un 403
            sin más explicación. */}
        <TouchableOpacity accessibilityRole="button"
          style={styles.documentosButton}
          onPress={() => navigation.navigate('MisDocumentos')}
        >
          <Ionicons name="document-text-outline" size={20} color={Colors.textPrimary} />
          <Text style={styles.documentosText}>Mis documentos</Text>
          {user?.accountStatus === 'PENDING_REVIEW' && <View style={styles.punto} />}
          <Ionicons name="chevron-forward" size={20} color={Colors.textSecondary} />
        </TouchableOpacity>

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

      <NavAppSheet
        visible={eligiendoNav}
        onClose={() => setEligiendoNav(false)}
        onSelect={async (app) => {
          setEligiendoNav(false)
          await setPreferredNavApp(app)
          setNavApp(app)
        }}
      />
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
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
    color: Colors.warningText,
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
  documentosButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.surface,
    marginHorizontal: 20,
    marginBottom: 12,
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderRadius: radius.md,
  },
  documentosText: { ...typography.body, color: Colors.textPrimary, flex: 1 },
  navActual: { ...typography.small, color: Colors.textSecondary },
  // Un punto ámbar cuando le falta algo: es lo que hace que entre a mirar.
  punto: { width: 9, height: 9, borderRadius: 5, backgroundColor: Colors.warning },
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
  statsSection: {
    marginTop: 20,
    paddingHorizontal: 20,
  },
  statsTitle: {
    ...typography.bodyBold,
    marginBottom: 12,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  statCard: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    padding: 12,
    alignItems: 'center',
    ...clayShadow,
  },
  statValue: {
    ...typography.metric,
    fontSize: 20,
    color: Colors.primaryText,
  },
  statLabel: {
    fontFamily: 'NunitoSans_400Regular',
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 4,
  },
  plateInput: {
    ...typography.body,
    color: Colors.textPrimary,
    backgroundColor: Colors.background,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 4,
  },
  plateActions: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  saveButton: {
    backgroundColor: Colors.primary,
    ...clayPrimaryShadow,
  },
  saveButtonText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
  viewButton: {
    backgroundColor: Colors.primary + '22',
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  viewButtonText: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.primaryText,
  },
})
