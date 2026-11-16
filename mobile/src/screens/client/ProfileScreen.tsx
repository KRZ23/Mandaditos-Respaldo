import React, { useEffect, useMemo, useState } from 'react'
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Linking, useWindowDimensions } from 'react-native'
import { CommonActions, useNavigation } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import Constants from 'expo-constants'
import { API_BASE_URL } from '../../services'
import { useAuthStore } from '../../store/authStore'
import { useOrderStore } from '../../store/orderStore'
import { formatCurrency } from '../../utils'
import { AppHeader } from '../../components/AppHeader'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { BottomWaves } from '../auth/login/BottomWaves'
import { spacing } from '../../theme/claymorphism'
import { UserAvatar } from '../../components/UserAvatar'
import { InsigniasUsuario } from '../../components/InsigniasUsuario'
import { useProfilePhoto } from '../../hooks/useProfilePhoto'
import { useDeleteAccount } from '../../hooks/useDeleteAccount'
import { Colors } from '../../theme/colors'
import { NotificacionesCard } from '../../components/perfil/NotificacionesCard'
import { CambiarModoButton } from '../../components/CambiarModoButton'
import { IconTile, TelefonoEditable, perfilStyles } from '../../components/perfil/PerfilUi'
import { TermsModal } from '../../components/TermsModal'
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
  const { width } = useWindowDimensions()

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
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: 0 }]}>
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
              <InsigniasUsuario badges={user.badges} />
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

        <NotificacionesCard />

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
        {/* Las olas del menú cierran el perfil (2026-11-12). En el flujo, no
            fijas: aparecen al llegar al final y no tapan nada al desplazarse. */}
        <BottomWaves inline width={width} style={{ marginHorizontal: -(spacing.md + 4), marginTop: spacing.xl }} />
      </ScrollView>

      <TermsModal visible={terminosVisibles} onClose={() => setTerminosVisibles(false)} />
    </View>
  )
}

const styles = perfilStyles
