import React, { useState } from 'react'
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
import { typography, radius, spacing, clayShadow } from '../theme/claymorphism'
import { useAuthStore } from '../store/authStore'
import { UserAvatar } from '../components/UserAvatar'
import { useProfilePhoto } from '../hooks/useProfilePhoto'
import type { UserRole } from '../types'
import { confirmar } from '../store/dialogoStore'
import { BottomWaves, alturaOlas } from '../screens/auth/login/BottomWaves'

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

/**
 * 2026-11-09. Mandados y Courier son dos módulos de la misma cuenta de cliente:
 * el menú los muestra como un selector arriba, en vez de un ítem más perdido
 * entre "Perfil" y "Cerrar sesión".
 */
export interface DrawerModulo {
  actual: 'mandados' | 'courier'
  irAMandados: () => void
  irACourier: () => void
}

interface AppDrawerContentProps {
  /** Lo inyecta React Navigation. */
  navigation: any
  state: any
  items: DrawerItem[]
  /** Si se pasa, agrega "Cerrar sesión" al pie, con confirmación. */
  onLogout?: () => void
  /** Solo en los menús del cliente: el selector Mandados | Courier. */
  modulo?: DrawerModulo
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
 * Contenido del sidebar, igual en todos los módulos (Mandados, Courier,
 * repartidor, comercio y admin). Cada uno pasa sus ítems; el aspecto es uno.
 *
 * 2026-11-09: mismo lenguaje que el login —crema, tarjetas blancas, íconos en
 * baldosa, olas al pie—, "Cerrar sesión" fijo abajo y la versión de la app.
 */
export const AppDrawerContent = ({ navigation, state, items, onLogout, modulo }: AppDrawerContentProps) => {
  const insets = useSafeAreaInsets()
  const user = useAuthStore((s) => s.user)
  const active = useActiveRoute(state, items.find((i) => i.route)?.route)
  const { ocupado, elegirOrigen } = useProfilePhoto()
  // El ancho real del menú, medido: calcularlo "a ojo" dejaba la ola corta.
  const [drawerW, setDrawerW] = useState(0)
  const wavesH = alturaOlas(drawerW)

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
    <View style={styles.container} onLayout={(e) => setDrawerW(Math.round(e.nativeEvent.layout.width))}>
      {/* Las olas, al pie y detrás de todo, de borde a borde: el mismo cierre que el login. */}
      <BottomWaves width={drawerW} opacity={0.5} />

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
                size={56}
              />
              {/* La cámara hace visible que el avatar se puede tocar: sin ella
                  nadie descubre que desde acá se cambia la foto. */}
              <View style={styles.camara}>
                {ocupado ? (
                  <ActivityIndicator size="small" color={Colors.surface} />
                ) : (
                  <Ionicons name="camera" size={12} color={Colors.surface} />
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
            <Text style={styles.identityName} numberOfLines={2}>
              {user.firstName} {user.lastName}
            </Text>
            <View style={styles.roleChip}>
              <Text style={styles.roleChipText}>{ROLE_LABEL[user.role] ?? user.role}</Text>
            </View>
          </View>
        </View>
      )}

      {modulo && (
        <View style={styles.selector} accessibilityRole="tablist">
          {(['mandados', 'courier'] as const).map((m) => {
            const on = modulo.actual === m
            return (
              <TouchableOpacity
                key={m}
                style={[styles.selectorOpcion, on && styles.selectorOn]}
                onPress={() => {
                  if (on) return
                  navigation.closeDrawer()
                  if (m === 'mandados') modulo.irAMandados()
                  else modulo.irACourier()
                }}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                accessibilityLabel={m === 'mandados' ? 'Mandados' : 'Courier: restaurantes y tiendas'}
              >
                <Ionicons
                  name={m === 'mandados' ? 'cube' : 'storefront'}
                  size={16}
                  color={on ? Colors.primary : Colors.textSecondary}
                />
                <Text style={[styles.selectorText, on && styles.selectorTextOn]}>
                  {m === 'mandados' ? 'Mandados' : 'Courier'}
                </Text>
              </TouchableOpacity>
            )
          })}
        </View>
      )}

      <ScrollView
        style={styles.items}
        contentContainerStyle={[
          styles.itemsContent,
          { paddingTop: user ? spacing.sm : insets.top + spacing.md },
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
                accessibilityLabel={item.badge ? `${item.label}, ${item.badge} sin leer` : item.label}
                accessibilityState={{ selected: isActive }}
              >
                <View style={[styles.iconTile, isActive && styles.iconTileActive]}>
                  <Ionicons name={item.icon} size={20} color={color} />
                </View>
                <Text
                  style={[styles.label, { color: isActive ? Colors.textPrimary : legible(color) }]}
                  numberOfLines={1}
                >
                  {item.label}
                </Text>
                {item.badge !== undefined && item.badge > 0 ? (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{item.badge > 99 ? '99+' : item.badge}</Text>
                  </View>
                ) : isActive ? (
                  <View style={styles.activeDot} />
                ) : null}
              </TouchableOpacity>
            </React.Fragment>
          )
        })}
      </ScrollView>

      {/* Fijo abajo: con muchas entradas (repartidor, admin) quedaba al final del
          scroll, bajo la barra de tres botones. */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + wavesH * 0.55 }]}>
        {onLogout && (
          <TouchableOpacity
            style={styles.logout}
            onPress={confirmLogout}
            accessibilityRole="button"
            accessibilityLabel="Cerrar sesión"
          >
            <Ionicons name="log-out-outline" size={20} color={Colors.errorText} />
            <Text style={styles.logoutText}>Cerrar sesión</Text>
          </TouchableOpacity>
        )}
      </View>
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
    gap: spacing.sm + 6,
    paddingHorizontal: spacing.md + 4,
    paddingBottom: spacing.md + 2,
    backgroundColor: Colors.surface,
    borderBottomRightRadius: radius.xl,
    ...clayShadow,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    ...typography.title,
    color: Colors.primaryText,
  },
  camara: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: Colors.surface,
  },
  identityText: {
    flex: 1,
    gap: 6,
  },
  identityName: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    fontSize: 17,
    lineHeight: 22,
  },
  roleChip: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: Colors.chipBg,
  },
  roleChipText: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.primaryText,
  },
  selector: {
    flexDirection: 'row',
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    padding: 4,
    borderRadius: radius.full,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  selectorOpcion: {
    flex: 1,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: radius.full,
  },
  selectorOn: {
    backgroundColor: Colors.chipBg,
  },
  selectorText: {
    ...typography.caption,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.textSecondary,
  },
  selectorTextOn: {
    color: Colors.primaryText,
    fontFamily: 'NunitoSans_800ExtraBold',
  },
  items: {
    flex: 1,
  },
  itemsContent: {
    paddingHorizontal: 12,
    paddingBottom: spacing.md,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: radius.md,
    marginBottom: 2,
  },
  itemActive: {
    backgroundColor: Colors.surface,
    ...clayShadow,
  },
  iconTile: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconTileActive: {
    backgroundColor: Colors.chipBg,
  },
  label: {
    ...typography.bodyBold,
    flex: 1,
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.primary,
    marginRight: 6,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 10,
    marginHorizontal: 12,
  },
  badge: {
    backgroundColor: Colors.primaryText,
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  badgeText: {
    ...typography.small,
    fontSize: 11,
    lineHeight: 15,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.white,
  },
  footer: {
    paddingHorizontal: 12,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    gap: 4,
  },
  logout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 17,
    borderRadius: radius.md,
  },
  logoutText: {
    ...typography.bodyBold,
    color: Colors.errorText,
  },
})
