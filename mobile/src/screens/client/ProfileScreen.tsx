import React, { useEffect, useMemo, useState } from 'react'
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
import { CommonActions, useNavigation } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import Constants from 'expo-constants'
import { API_BASE_URL, authService } from '../../services'
import { useAuthStore } from '../../store/authStore'
import { useOrderStore } from '../../store/orderStore'
import { formatCurrency } from '../../utils'
import { AppHeader } from '../../components/AppHeader'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { UserAvatar } from '../../components/UserAvatar'
import { useProfilePhoto } from '../../hooks/useProfilePhoto'
import { useDeleteAccount } from '../../hooks/useDeleteAccount'
import { Colors } from '../../theme/colors'
import { typography, radius, clayShadow, spacing } from '../../theme/claymorphism'
import { CambiarModoButton } from '../../components/CambiarModoButton'
import { TermsModal } from '../../components/TermsModal'
import { isValidPeruPhone } from '../../config/errandDetails'
import { notify } from '../../store/feedbackStore'
import { confirmar } from '../../store/dialogoStore'
import { notifyError } from '../../utils/errorMessage'
import type { Order } from '../../types'

// ============================================================
// Perfil del cliente (2026-11-09)
// ============================================================
// Mismo lenguaje que el menú y el login: tarjetas blancas sobre crema, íconos en
// baldosa. La lógica no cambia (foto, teléfono, modos, borrado, privacidad);
// suma un resumen de lo pedido, los términos a mano, y "Cerrar sesión" pide
// confirmación como en el menú — aquí salía al primer toque.

const VERSION = Constants.expoConfig?.version ?? ''
const PEDIDOS_POR_PAGINA = 5

const fechaCorta = (iso: string) =>
  new Date(iso).toLocaleDateString('es-PE', { day: 'numeric', month: 'short' })

/** Baldosa de ícono, la misma del menú lateral. */
const IconTile = ({ name, tone = 'neutral' }: { name: keyof typeof Ionicons.glyphMap; tone?: 'neutral' | 'brand' | 'warn' }) => (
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

/** Fila de un pedido completado: comida (Courier) o mandado. */
const PedidoReciente = ({ order }: { order: Order }) => {
  const esComida = order.orderKind === 'MERCHANT'
  return (
    <View style={styles.row}>
      <IconTile name={esComida ? 'storefront-outline' : 'cube-outline'} tone="brand" />
      <View style={styles.rowText}>
        <Text style={styles.rowValue} numberOfLines={1}>
          {esComida && order.merchantName ? order.merchantName : order.deliveryAddress}
        </Text>
        <Text style={styles.rowLabel} numberOfLines={1}>
          {esComida ? 'Pedido de Courier' : 'Mandado'} · {fechaCorta(order.createdAt)}
        </Text>
      </View>
      <Text style={styles.monto}>{formatCurrency(order.deliveryFee)}</Text>
    </View>
  )
}

export const ProfileScreen = () => {
  const navigation = useNavigation<any>()
  const { user, logout } = useAuthStore()
  const { orders } = useOrderStore()
  const { ocupado, elegirOrigen } = useProfilePhoto()
  const { ocupado: borrando, pedirBorrado } = useDeleteAccount()
  const [terminosVisibles, setTerminosVisibles] = useState(false)
  const [paginaRecientes, setPaginaRecientes] = useState(1)
  const bottomSpace = useBottomSpace()

  // Historial solo con pedidos completados: los cancelados se borran de la base
  // y nunca aparecen acá.
  const completados = useMemo(
    () =>
      orders
        .filter((o) => o.status === 'COMPLETED_CONFIRMED')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [orders],
  )
  // Lo pagado en repartos (la tarifa), no la comida: es lo único que la app
  // sabe de todos los pedidos.
  const enRepartos = completados.reduce((t, o) => t + (Number(o.deliveryFee) || 0), 0)
  const totalPaginas = Math.max(1, Math.ceil(completados.length / PEDIDOS_POR_PAGINA))
  const paginaActual = Math.min(paginaRecientes, totalPaginas)
  const pedidosPagina = completados.slice((paginaActual - 1) * PEDIDOS_POR_PAGINA, paginaActual * PEDIDOS_POR_PAGINA)
  // Hasta cinco números visibles para que un historial grande tampoco alargue el pie.
  const primeraPagina = Math.max(1, Math.min(paginaActual - 2, totalPaginas - 4))
  const paginasVisibles = Array.from({ length: Math.min(5, totalPaginas) }, (_, i) => primeraPagina + i)

  useEffect(() => {
    setPaginaRecientes((pagina) => Math.min(pagina, totalPaginas))
  }, [totalPaginas])

  if (!user) return null

  const salir = async () => {
    const ok = await confirmar({
      titulo: 'Cerrar sesión',
      mensaje: '¿Quieres salir de tu cuenta? Vas a tener que volver a ingresar.',
      aceptar: 'Cerrar sesión',
      destructivo: true,
    })
    if (ok) logout()
  }

  return (
    <View style={styles.pantalla}>
      <AppHeader title="Perfil" />
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: bottomSpace.scrollWithFab }]}>
        {/* ── Quién eres ── */}
        <View style={styles.card}>
          <View style={styles.identidad}>
            <TouchableOpacity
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
                size={76}
              />
              <View style={styles.camara}>
                {ocupado ? (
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
              <Text style={styles.email} numberOfLines={1}>
                {user.email}
              </Text>
              <View style={styles.rolChip}>
                <Ionicons name="person" size={12} color={Colors.primaryText} />
                <Text style={styles.rolTexto}>Cliente</Text>
              </View>
            </View>
          </View>

          <View style={styles.stats}>
            <View style={styles.stat}>
              <Text style={styles.statValor}>{completados.length}</Text>
              <Text style={styles.statLabel}>{completados.length === 1 ? 'pedido completado' : 'pedidos completados'}</Text>
            </View>
            <View style={styles.statDivisor} />
            <View style={styles.stat}>
              <Text style={styles.statValor}>{formatCurrency(enRepartos)}</Text>
              <Text style={styles.statLabel}>en repartos</Text>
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
              <Text style={styles.rowValue} numberOfLines={1}>
                {user.email}
              </Text>
            </View>
          </View>
          <View style={styles.divisor} />
          <TelefonoEditable phone={user.phone} />
        </View>

        {/* ── Pedidos recientes ── */}
        <View style={styles.seccionFila}>
          <Text style={[styles.seccion, styles.seccionSinMargen]}>Pedidos recientes</Text>
          {completados.length > 0 && (
            <TouchableOpacity
              // Por la raíz: el Perfil también vive dentro de Courier, donde
              // 'MyErrands' a secas no existe.
              onPress={() =>
                navigation.dispatch(
                  CommonActions.navigate({ name: 'ClientTabs', params: { screen: 'Main', params: { screen: 'MyErrands' } } }),
                )
              }
              accessibilityRole="link"
              style={styles.verTodos}
            >
              <Text style={styles.verTodosTexto}>Ver mis mandados</Text>
            </TouchableOpacity>
          )}
        </View>
        <View style={styles.card}>
          {completados.length === 0 ? (
            <View style={styles.vacio}>
              <Ionicons name="cube-outline" size={28} color={Colors.textDisabled} />
              <Text style={styles.vacioTexto}>Aquí verás tus pedidos cuando se completen.</Text>
            </View>
          ) : (
            pedidosPagina.map((order, i) => (
              <React.Fragment key={order.id}>
                {i > 0 && <View style={styles.divisor} />}
                <PedidoReciente order={order} />
              </React.Fragment>
            ))
          )}
          {totalPaginas > 1 && (
            <View style={styles.paginacion}>
              <Text style={styles.paginaIndicador}>Página {paginaActual} de {totalPaginas}</Text>
              <View style={styles.paginas}>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Página anterior de pedidos recientes"
                  accessibilityState={{ disabled: paginaActual === 1 }}
                  disabled={paginaActual === 1}
                  style={styles.paginaBoton}
                  onPress={() => setPaginaRecientes(paginaActual - 1)}
                >
                  <Ionicons name="chevron-back" size={18} color={paginaActual === 1 ? Colors.textDisabled : Colors.primaryText} />
                </TouchableOpacity>
                {paginasVisibles.map((pagina) => (
                  <TouchableOpacity
                    key={pagina}
                    accessibilityRole="button"
                    accessibilityLabel={`Página ${pagina} de pedidos recientes`}
                    accessibilityState={{ selected: pagina === paginaActual }}
                    style={[styles.paginaBoton, pagina === paginaActual && styles.paginaActiva]}
                    onPress={() => setPaginaRecientes(pagina)}
                  >
                    <Text style={[styles.paginaNumero, pagina === paginaActual && styles.paginaNumeroActivo]}>{pagina}</Text>
                  </TouchableOpacity>
                ))}
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Página siguiente de pedidos recientes"
                  accessibilityState={{ disabled: paginaActual === totalPaginas }}
                  disabled={paginaActual === totalPaginas}
                  style={styles.paginaBoton}
                  onPress={() => setPaginaRecientes(paginaActual + 1)}
                >
                  <Ionicons name="chevron-forward" size={18} color={paginaActual === totalPaginas ? Colors.textDisabled : Colors.primaryText} />
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>

        {/* Ciclo 89: solo para quien el admin habilitó como repartidor o vinculó
            a un comercio. */}
        {user.isDriver || user.isMerchant ? (
          <>
            <Text style={styles.seccion}>Otros modos</Text>
            <View style={styles.modos}>
              <CambiarModoButton hacia="DRIVER" />
              <CambiarModoButton hacia="MERCHANT" />
            </View>
          </>
        ) : null}

        {/* ── Cuenta ── */}
        <Text style={styles.seccion}>Cuenta</Text>
        <View style={styles.card}>
          <TouchableOpacity
            style={styles.row}
            onPress={() => setTerminosVisibles(true)}
            accessibilityRole="button"
            accessibilityLabel="Términos y condiciones"
          >
            <IconTile name="document-text-outline" />
            <Text style={[styles.rowValue, styles.flex]}>Términos y condiciones</Text>
            <Ionicons name="chevron-forward" size={18} color={Colors.textDisabled} />
          </TouchableOpacity>
          <View style={styles.divisor} />
          {/* Ciclo 67. Play espera que la política sea alcanzable desde la app.
              Abre la misma URL pública que se declara en Play Console. */}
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

        {/* Ciclo 66. Play exige un camino de borrado dentro de la app. Va aparte,
            en gris y no en rojo: el rojo ya lo tiene la salida, y dos botones
            rojos pegados es la forma de que alguien toque el que no era. */}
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

        <Text style={styles.version}>
          Mandaditos {VERSION ? `v${VERSION}` : ''} · Paita, Piura
        </Text>
      </ScrollView>

      <TermsModal visible={terminosVisibles} onClose={() => setTerminosVisibles(false)} />
    </View>
  )
}

const styles = StyleSheet.create({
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
