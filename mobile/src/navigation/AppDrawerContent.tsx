import React from 'react'
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Colors, legible } from '../theme/colors'
import { typography, radius, spacing } from '../theme/claymorphism'
import { useAuthStore } from '../store/authStore'
import { UserAvatar } from '../components/UserAvatar'
import { useProfilePhoto } from '../hooks/useProfilePhoto'
import type { UserRole } from '../types'
import { confirmar } from '../store/dialogoStore'

export interface DrawerItem {
  /** Nombre de la ruta dentro del pager. Omitir si el ítem solo ejecuta `onPress`. */
  route?: string
  label: string
  icon: keyof typeof Ionicons.glyphMap
  /** Dibuja un separador encima. Agrupa lo que va junto. */
  dividerBefore?: boolean
  /** Contador sin leer. `0` o ausente no pinta nada. */
  badge?: number
  /** Color de acento — para salidas del módulo, no para navegación normal. */
  tint?: string
  /** Acción libre; si está, reemplaza la navegación al tab. */
  onPress?: () => void
}

interface AppDrawerContentProps {
  /** Lo inyecta React Navigation. */
  navigation: any
  state: any
  items: DrawerItem[]
  /** Si se pasa, agrega "Cerrar sesión" al pie, con confirmación. */
  onLogout?: () => void
}

/**
 * Devuelve la ruta del pager que está visible ahora.
 *
 * Hace falta bajar un nivel: el drawer solo ve su propia pantalla `Main`, y la
 * pantalla real está en el estado anidado del pager. Sin esto el sidebar no
 * sabe dónde estás — que era el defecto: los tres drawers marcaban el primer
 * ítem como activo y ahí se quedaban.
 */
function useActiveRoute(state: any, fallback?: string): string | undefined {
  const drawerRoute = state?.routes?.[state.index]
  const nested = drawerRoute?.state
  if (!nested) return fallback
  const index = nested.index ?? 0
  return nested.routeNames?.[index] ?? nested.routes?.[index]?.name ?? fallback
}

/** Tipado contra `UserRole`: si se agrega un rol, el compilador exige su etiqueta. */
const ROLE_LABEL: Record<UserRole, string> = {
  CLIENT: 'Cliente',
  DRIVER: 'Repartidor',
  PLATFORM_ADMIN: 'Administrador',
  MERCHANT: 'Comercio',
}

/**
 * Contenido del sidebar, igual en los tres módulos.
 *
 * Antes eran tres copias con el mismo StyleSheet repetido, y cualquier ajuste
 * en uno dejaba a los otros dos distintos.
 */
export const AppDrawerContent = ({ navigation, state, items, onLogout }: AppDrawerContentProps) => {
  const insets = useSafeAreaInsets()
  const user = useAuthStore((s) => s.user)
  const active = useActiveRoute(state, items.find((i) => i.route)?.route)
  const { ocupado, elegirOrigen } = useProfilePhoto()

  // El administrador no tiene foto: su cuenta es un rol operativo, no una
  // persona a la que haya que reconocer en la app. Queda con las iniciales.
  const conFoto = user?.role !== 'PLATFORM_ADMIN'

  const goTo = (route: string) => {
    navigation.navigate('Main', { screen: route })
    navigation.closeDrawer()
  }

  // Cerrar sesión obliga a volver a autenticarse: se confirma antes. Era la
  // única acción del sidebar que se disparaba al primer toque sin vuelta atrás.
  const confirmLogout = async () => {
    const ok = await confirmar({
      titulo: 'Cerrar sesión',
      mensaje: '¿Quieres salir de tu cuenta? Vas a tener que volver a ingresar.',
      aceptar: 'Cerrar sesión',
      destructivo: true,
    })
    if (!ok) return
    navigation.closeDrawer()
    onLogout?.()
  }

  return (
    <View style={styles.container}>
      {user && (
        <View style={[styles.identity, { paddingTop: insets.top + spacing.md }]}>
          {conFoto ? (
            <TouchableOpacity
              onPress={elegirOrigen}
              disabled={ocupado}
              accessibilityRole="button"
              accessibilityLabel="Cambiar mi foto de perfil"
            >
              <UserAvatar
                userId={user.id}
                photoFileName={user.photoFileName}
                firstName={user.firstName}
                lastName={user.lastName}
                size={44}
              />
              {/* La cámara hace visible que el avatar se puede tocar: sin ella
                  nadie descubre que desde acá se cambia la foto. */}
              <View style={styles.camara}>
                {ocupado ? (
                  <ActivityIndicator size="small" color={Colors.surface} />
                ) : (
                  <Ionicons name="camera" size={11} color={Colors.surface} />
                )}
              </View>
            </TouchableOpacity>
          ) : (
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>
                {(user.firstName?.[0] ?? '').toUpperCase()}
                {(user.lastName?.[0] ?? '').toUpperCase()}
              </Text>
            </View>
          )}
          <View style={styles.identityText}>
            <Text style={styles.identityName} numberOfLines={1}>
              {user.firstName} {user.lastName}
            </Text>
            <Text style={styles.identityRole} numberOfLines={1}>
              {ROLE_LABEL[user.role] ?? user.role}
            </Text>
          </View>
        </View>
      )}

      <ScrollView
        style={styles.items}
        contentContainerStyle={[
          styles.itemsContent,
          { paddingTop: user ? spacing.sm : insets.top + spacing.md },
          // Con muchas entradas (repartidor, admin) "Cerrar sesión" quedaba al
          // final del scroll, bajo la barra de tres botones.
          { paddingBottom: insets.bottom + spacing.lg },
        ]}
      >
        {items.map((item, index) => {
          const isActive = item.route !== undefined && item.route === active
          const color = item.tint ?? (isActive ? Colors.primary : Colors.textSecondary)
          return (
            <React.Fragment key={item.label}>
              {item.dividerBefore && index > 0 && <View style={styles.divider} />}
              <TouchableOpacity
                style={[styles.item, isActive && styles.itemActive]}
                onPress={() => (item.onPress ? item.onPress() : item.route && goTo(item.route))}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                accessibilityState={{ selected: isActive }}
              >
                <Ionicons name={item.icon} size={22} color={color} />
                <Text style={[styles.label, { color: legible(color) }]}>{item.label}</Text>
                {item.badge !== undefined && item.badge > 0 && (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>
                      {item.badge > 99 ? '99+' : item.badge}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            </React.Fragment>
          )
        })}

        {onLogout && (
          <>
            <View style={styles.divider} />
            <TouchableOpacity
              style={styles.item}
              onPress={confirmLogout}
              accessibilityRole="button"
              accessibilityLabel="Cerrar sesión"
            >
              <Ionicons name="log-out-outline" size={22} color={Colors.error} />
              <Text style={[styles.label, { color: Colors.errorText }]}>Cerrar sesión</Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 4,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
    backgroundColor: Colors.surface,
    borderBottomRightRadius: radius.lg,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    ...typography.bodyBold,
    color: Colors.primaryText,
  },
  camara: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: Colors.surface,
  },
  identityText: {
    flex: 1,
  },
  identityName: {
    ...typography.bodyBold,
  },
  identityRole: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  items: {
    flex: 1,
  },
  itemsContent: {
    paddingHorizontal: 12,
    paddingBottom: spacing.lg,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: radius.sm,
    marginBottom: 4,
  },
  itemActive: {
    backgroundColor: Colors.surface,
  },
  label: {
    ...typography.bodyBold,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 12,
    marginHorizontal: 16,
  },
  badge: {
    backgroundColor: Colors.primary,
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    marginLeft: 'auto',
  },
  badgeText: {
    ...typography.small,
    fontSize: 11,
    lineHeight: 15,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.white,
  },
})
