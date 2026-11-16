import React, { useCallback, useEffect, useState } from 'react'
import { View, Text, TouchableOpacity, ScrollView, TextInput, StyleSheet, ActivityIndicator, Linking, useWindowDimensions } from 'react-native'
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
import { NotificacionesCard } from '../../components/perfil/NotificacionesCard'
import { CambiarModoButton } from '../../components/CambiarModoButton'
import { AppHeader } from '../../components/AppHeader'
import { UserAvatar } from '../../components/UserAvatar'
import { InsigniasUsuario } from '../../components/InsigniasUsuario'
import { useProfilePhoto } from '../../hooks/useProfilePhoto'
import { useDeleteAccount } from '../../hooks/useDeleteAccount'
import { Colors } from '../../theme/colors'
import { typography, spacing, radius } from '../../theme/claymorphism'
import { IconTile, TelefonoEditable, perfilStyles } from '../../components/perfil/PerfilUi'
import { confirmar } from '../../store/dialogoStore'
import type { RootStackParamList } from '../../types/navigation'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { BottomWaves } from '../auth/login/BottomWaves'

type ProfileNavProp = NativeStackNavigationProp<RootStackParamList, 'DriverTabs'>

/**
 * Perfil del repartidor (rediseño 2026-11-12): el mismo lenguaje que el del
 * cliente —`components/perfil/PerfilUi`—, con lo suyo: placa, cifras de
 * repartidor, documentos y app de navegación.
 */
export const ProfileScreen = () => {
  const bottomSpace = useBottomSpace()
  const { width } = useWindowDimensions()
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
  // La placa que tiene el servidor: con ella se decide si mostrar "Guardar".
  // `user.vehiclePlate` no siempre viene en la sesión.
  const [placaGuardada, setPlacaGuardada] = useState(user?.vehiclePlate ?? '')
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
          setPlacaGuardada(s.vehiclePlate ?? '')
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
      setPlacaGuardada(updated.vehiclePlate ?? '')
      notify.success('Placa guardada')
    } catch (err) {
      notifyError(err, 'No se pudo guardar la placa')
    } finally {
      setSavingPlate(false)
    }
  }

  const salir = async () => {
    const ok = await confirmar({
      titulo: 'Cerrar sesión',
      mensaje: '¿Quieres salir de tu cuenta? Vas a tener que volver a ingresar.',
      aceptar: 'Cerrar sesión',
      destructivo: true,
    })
    if (ok) logout()
  }

  const placaCambio = plate.trim() !== placaGuardada
  const pendiente = user.accountStatus === 'PENDING_REVIEW'

  return (
    <View style={styles.pantalla}>
      <AppHeader title="Perfil" />
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: 0 }]}>
        {/* ── Quién eres ── */}
        <View style={styles.card}>
          <View style={styles.identidad}>
            <TouchableOpacity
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
                size={76}
              />
              <View style={styles.camara}>
                {subiendoFoto ? (
                  <ActivityIndicator size="small" color={Colors.surface} />
                ) : (
                  <Ionicons name="camera" size={14} color={Colors.surface} />
                )}
              </View>
            </TouchableOpacity>
            <View style={styles.identidadTexto}>
              <Text style={styles.nombre} numberOfLines={2}>
                {user.firstName} {user.lastName}
              </Text>
              <Text style={styles.email} numberOfLines={1}>{user.email}</Text>
              <View style={styles.rolChip}>
                <Ionicons name="bicycle" size={12} color={Colors.primaryText} />
                <Text style={styles.rolTexto}>Repartidor</Text>
              </View>
              <InsigniasUsuario badges={user.badges} />
            </View>
          </View>

          <View style={styles.stats}>
            <View style={styles.stat}>
              <Text style={styles.statValor}>{stats?.deliveriesCount ?? '—'}</Text>
              <Text style={styles.statLabel}>entregas</Text>
            </View>
            <View style={styles.statDivisor} />
            <View style={styles.stat}>
              <View style={local.estrellaFila}>
                {stats?.ratingAvg != null ? <Ionicons name="star" size={15} color={Colors.warning} /> : null}
                <Text style={styles.statValor}>{stats?.ratingAvg != null ? stats.ratingAvg.toFixed(1) : '—'}</Text>
              </View>
              <Text style={styles.statLabel}>calificación</Text>
            </View>
            <View style={styles.statDivisor} />
            <View style={styles.stat}>
              <Text style={styles.statValor}>{stats?.activeDays ?? '—'}</Text>
              <Text style={styles.statLabel}>días activo</Text>
            </View>
          </View>
        </View>

        {/* ── Tus datos ── */}
        <Text style={styles.seccion}>Tus datos</Text>
        <View style={styles.card}>
          <View style={styles.row}>
            <IconTile name="mail-outline" />
            <View style={styles.rowText}>
              <Text style={styles.rowLabel}>Email</Text>
              <Text style={styles.rowValue} numberOfLines={1}>{user.email}</Text>
            </View>
          </View>
          <View style={styles.divisor} />
          <TelefonoEditable phone={user.phone} />
        </View>

        {/* ── Lo que ve el cliente ── */}
        <Text style={styles.seccion}>Tu vehículo</Text>
        <View style={styles.card}>
          <View style={[styles.row, local.placaFila]}>
            <IconTile name="bicycle" tone="brand" />
            <View style={styles.rowText}>
              <Text style={styles.rowLabel}>Placa</Text>
              <View style={local.placaEdicion}>
                <TextInput
                  style={local.placaInput}
                  value={plate}
                  onChangeText={setPlate}
                  placeholder="Ej. ABC-123"
                  placeholderTextColor={Colors.textDisabled}
                  maxLength={20}
                  autoCapitalize="characters"
                  accessibilityLabel="Placa del vehículo"
                />
                {placaCambio ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    style={local.guardar}
                    onPress={savePlate}
                    disabled={savingPlate}
                  >
                    {savingPlate ? (
                      <ActivityIndicator size="small" color={Colors.white} />
                    ) : (
                      <Text style={local.guardarTexto}>Guardar</Text>
                    )}
                  </TouchableOpacity>
                ) : null}
              </View>
              <Text style={local.ayuda}>El cliente la ve antes de entregarte su encargo.</Text>
            </View>
          </View>
          <View style={styles.divisor} />
          <TouchableOpacity
            style={styles.row}
            onPress={() => navigation.navigate('DriverProfile', { driverId: user.id })}
            accessibilityRole="button"
          >
            <IconTile name="eye-outline" />
            <Text style={[styles.rowValue, styles.flex]}>Ver cómo me ven los clientes</Text>
            <Ionicons name="chevron-forward" size={18} color={Colors.textDisabled} />
          </TouchableOpacity>
        </View>

        {/* ── Para repartir ── */}
        <Text style={styles.seccion}>Para repartir</Text>
        <View style={styles.card}>
          {/* Ciclo 39: sin este acceso, a quien le falta un papel no tendría
              dónde subirlo. */}
          <TouchableOpacity style={styles.row} onPress={() => navigation.navigate('MisDocumentos')} accessibilityRole="button">
            <IconTile name="document-text-outline" tone={pendiente ? 'warn' : 'neutral'} />
            <View style={styles.rowText}>
              <Text style={styles.rowValue}>Mis documentos</Text>
              {pendiente ? <Text style={local.pendiente}>Falta revisar o subir alguno</Text> : null}
            </View>
            <Ionicons name="chevron-forward" size={18} color={Colors.textDisabled} />
          </TouchableOpacity>
          <View style={styles.divisor} />
          {/* Ciclo 40: corregir la app de navegación sin reinstalar. */}
          <TouchableOpacity style={styles.row} onPress={() => setEligiendoNav(true)} accessibilityRole="button">
            <IconTile name="navigate-outline" />
            <View style={styles.rowText}>
              <Text style={styles.rowValue}>App de navegación</Text>
              <Text style={styles.rowLabel}>
                {navApp === 'waze' ? 'Waze' : navApp === 'google' ? 'Google Maps' : 'Preguntar cada vez'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={Colors.textDisabled} />
          </TouchableOpacity>
        </View>

        {/* Ciclo 89: solo para quien el admin habilitó como repartidor. */}
        {user.isDriver ? (
          <>
            <Text style={styles.seccion}>Otros modos</Text>
            <View style={styles.modos}>
              <CambiarModoButton hacia="CLIENT" />
            </View>
          </>
        ) : null}

        <NotificacionesCard />

        {/* ── Cuenta ── */}
        <Text style={styles.seccion}>Cuenta</Text>
        <View style={styles.card}>
          {/* Ciclo 67. Play espera que la política sea alcanzable desde la app. */}
          <TouchableOpacity
            style={styles.row}
            onPress={() => void Linking.openURL(`${API_BASE_URL}/privacidad`)}
            accessibilityRole="link"
            accessibilityLabel="Política de privacidad"
          >
            <IconTile name="shield-checkmark-outline" />
            <Text style={[styles.rowValue, styles.flex]}>Política de privacidad</Text>
            <Ionicons name="open-outline" size={18} color={Colors.textDisabled} />
          </TouchableOpacity>
          <View style={styles.divisor} />
          <TouchableOpacity style={styles.row} onPress={salir} accessibilityRole="button" accessibilityLabel="Cerrar sesión">
            <View style={[styles.tile, styles.tileError]}>
              <Ionicons name="log-out-outline" size={19} color={Colors.errorText} />
            </View>
            <Text style={[styles.rowValue, styles.flex, styles.salirTexto]}>Cerrar sesión</Text>
          </TouchableOpacity>
        </View>

        {/* Ciclo 66. Play exige un camino de borrado dentro de la app. En gris:
            el rojo ya lo tiene la salida. */}
        <TouchableOpacity
          style={styles.borrar}
          onPress={pedirBorrado}
          disabled={borrando}
          accessibilityRole="button"
          accessibilityLabel="Eliminar mi cuenta"
        >
          {borrando ? (
            <ActivityIndicator size="small" color={Colors.textSecondary} />
          ) : (
            <Ionicons name="trash-outline" size={16} color={Colors.textSecondary} />
          )}
          <Text style={styles.borrarTexto}>Eliminar mi cuenta</Text>
        </TouchableOpacity>
        {/* Las olas del menú cierran el perfil (2026-11-12). En el flujo, no
            fijas: aparecen al llegar al final y no tapan nada al desplazarse. */}
        <BottomWaves inline width={width} style={{ marginHorizontal: -(spacing.md + 4), marginTop: spacing.xl }} />
      </ScrollView>

      <NavAppSheet
        visible={eligiendoNav}
        onClose={() => setEligiendoNav(false)}
        onSelect={async (app) => {
          setEligiendoNav(false)
          await setPreferredNavApp(app)
          setNavApp(app)
        }}
      />
    </View>
  )
}

const styles = perfilStyles

const local = StyleSheet.create({
  estrellaFila: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  placaFila: { alignItems: 'flex-start' },
  placaEdicion: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 4 },
  placaInput: {
    ...typography.body,
    fontFamily: 'NunitoSans_800ExtraBold',
    letterSpacing: 1,
    flex: 1,
    color: Colors.textPrimary,
    backgroundColor: Colors.background,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.borderWarm,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  guardar: {
    backgroundColor: Colors.primary,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    minHeight: 44,
    minWidth: 84,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guardarTexto: { ...typography.bodyBold, color: Colors.white },
  ayuda: { ...typography.small, color: Colors.textSecondary, marginTop: 6 },
  pendiente: { ...typography.small, color: Colors.warningText, marginTop: 1 },
})
