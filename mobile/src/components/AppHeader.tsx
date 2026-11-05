import React, { type ReactNode } from 'react'
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, DrawerActions } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Colors } from '../theme/colors'
import { UserAvatar } from './UserAvatar'
import { useAuthStore } from '../store/authStore'
import { typography, clayShadow, radius, spacing } from '../theme/claymorphism'

/** Qué aparece a la izquierda del título. */
type Leading = 'menu' | 'back' | 'none'

interface AppHeaderProps {
  /** Nombre de la pantalla actual. Es lo que orienta al usuario. */
  title: string
  /** Línea secundaria opcional: saludo, contexto, contador. */
  subtitle?: string
  /** Botones de la derecha. Usar `HeaderButton` para que midan y pinten igual. */
  actions?: ReactNode
  leading?: Leading
}

const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 }

/**
 * Sube por la cadena de navegadores hasta encontrar uno que sepa abrir un
 * drawer. Devuelve `undefined` si la pantalla no cuelga de ninguno.
 *
 * Hace falta porque `DrawerActions.openDrawer()` no avisa de otra forma: si
 * ningún ancestro la maneja, React Navigation tira en pantalla "The action
 * 'OPEN_DRAWER' was not handled by any navigator". Pasaba en Mis Documentos
 * del repartidor, que se monta en el stack raíz, fuera del drawer.
 */
function buscarDrawer(nav: any): any | undefined {
  let actual = nav
  while (actual) {
    if (typeof actual.openDrawer === 'function') return actual
    actual = actual.getParent?.()
  }
  return undefined
}

/**
 * Header único de los tres módulos — cliente, repartidor y admin.
 *
 * Existe porque la barra de tabs superior se eliminó: sin ella, el título es
 * lo único que dice en qué pantalla estás cuando swipeás entre las del pager,
 * y la hamburguesa lo único que abre la navegación. Antes cada pantalla
 * dibujaba su propio encabezado —o ninguno, como las seis de admin— así que el
 * mismo gesto daba resultados distintos según dónde estuvieras.
 */
export const AppHeader = ({ title, subtitle, actions, leading = 'menu' }: AppHeaderProps) => {
  const navigation = useNavigation<any>()
  const insets = useSafeAreaInsets()

  const irAtras = () => {
    if (navigation.canGoBack()) navigation.goBack()
  }

  const handleLeading = () => {
    if (leading === 'back') return irAtras()
    // Si la pantalla no cuelga de un drawer, volver es la salida sensata;
    // dejar el botón muerto o reventando sería peor.
    const drawer = buscarDrawer(navigation)
    if (drawer) drawer.dispatch(DrawerActions.openDrawer())
    else irAtras()
  }

  // Un icono de menú que no abre menú es una promesa incumplida: si no hay
  // drawer, el botón se dibuja como "volver", que es lo que realmente hace.
  const mostrarMenu = leading === 'menu' && buscarDrawer(navigation) !== undefined

  return (
    <View style={[styles.header, { paddingTop: insets.top + spacing.sm + 4 }]}>
      <View style={styles.row}>
        {leading !== 'none' && (
          <TouchableOpacity
            style={styles.leadingButton}
            onPress={handleLeading}
            hitSlop={HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel={mostrarMenu ? 'Abrir menú' : 'Volver'}
          >
            <Ionicons
              name={mostrarMenu ? 'menu' : 'arrow-back'}
              size={24}
              color={Colors.textPrimary}
            />
          </TouchableOpacity>
        )}

        <View style={styles.titleBlock}>
          <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
            {title}
          </Text>
          {subtitle ? (
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>

        {actions ? <View style={styles.actions}>{actions}</View> : null}
      </View>
    </View>
  )
}

interface HeaderButtonProps {
  icon: keyof typeof Ionicons.glyphMap
  onPress: () => void
  /** Obligatorio: un icono solo no se lee con lector de pantalla. */
  accessibilityLabel: string
  /** Contador tipo notificación. `0` o ausente no pinta nada. */
  badge?: number
  color?: string
}

/** Botón de acción del header. Mantiene el área táctil de 44 px en todos lados. */
export const HeaderButton = ({
  icon,
  onPress,
  accessibilityLabel,
  badge,
  color = Colors.primary,
}: HeaderButtonProps) => (
  <TouchableOpacity
    style={styles.actionButton}
    onPress={onPress}
    hitSlop={HIT_SLOP}
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel}
  >
    <Ionicons name={icon} size={24} color={color} />
    {badge !== undefined && badge > 0 && (
      <View style={styles.badge}>
        <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
      </View>
    )}
  </TouchableOpacity>
)

interface HeaderAvatarButtonProps {
  onPress: () => void
  accessibilityLabel?: string
}

/**
 * El mismo botón, pero con la cara del usuario (ciclo 64).
 *
 * Sustituye al icono genérico de persona en las portadas: el avatar ocupa el
 * lugar exacto del `HeaderButton` —44 px, mismo fondo— para que nada se mueva
 * cuando todavía no hay foto y se pintan las iniciales.
 *
 * No lo usa el panel de administración: ahí la cuenta es un rol, no una cara.
 */
export const HeaderAvatarButton = ({
  onPress,
  accessibilityLabel = 'Mi perfil',
}: HeaderAvatarButtonProps) => {
  const user = useAuthStore((s) => s.user)
  return (
    <TouchableOpacity
      style={styles.actionButton}
      onPress={onPress}
      hitSlop={HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <UserAvatar
        userId={user?.id}
        photoFileName={user?.photoFileName}
        firstName={user?.firstName}
        lastName={user?.lastName}
        size={TOUCH_TARGET}
      />
    </TouchableOpacity>
  )
}

/** Alto mínimo del área táctil recomendado para dedos. */
const TOUCH_TARGET = 44

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: spacing.margin,
    paddingBottom: spacing.md,
    backgroundColor: Colors.surface,
    borderBottomLeftRadius: radius.xl,
    borderBottomRightRadius: radius.xl,
    ...clayShadow,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  leadingButton: {
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
    borderRadius: TOUCH_TARGET / 2,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBlock: {
    flex: 1,
    marginLeft: spacing.xs,
  },
  title: {
    ...typography.title,
    fontSize: 20,
  },
  subtitle: {
    ...typography.caption,
    color: Colors.textSecondary,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  actionButton: {
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
    borderRadius: TOUCH_TARGET / 2,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: 2,
    right: 2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: Colors.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    ...typography.small,
    fontSize: 10,
    lineHeight: 14,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.white,
  },
})
