import React from 'react'
import { View, Text, Pressable, TouchableOpacity, StyleSheet } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { OrderStatusBadge } from './OrderStatusBadge'
import { Colors } from '../theme/colors'
import { typography, radius, clayShadow } from '../theme/claymorphism'
import type { Order, OrderStatus } from '../types'
import { HojaModal } from './HojaModal'

/**
 * Por qué un mandado no se puede eliminar, según dónde esté.
 *
 * Desde el ciclo 38 cancelar sí es posible con el encargo ya recogido, pero
 * deja de ser gratis —el repartidor puede quedárselo y la tarifa se cobra
 * igual—, así que desde la lista no se ofrece: eso se decide en el seguimiento,
 * que es donde el aviso se puede leer entero antes de confirmar.
 */
const BLOQUEO_POR_ESTADO: Partial<Record<OrderStatus, string>> = {
  PICKED_UP: 'El repartidor ya tiene tu encargo. Cancélalo desde el seguimiento si hace falta.',
  IN_TRANSIT: 'Tu encargo va en camino. Cancélalo desde el seguimiento si hace falta.',
  DELIVERED: 'Ya fue entregado. Confírmalo desde el seguimiento.',
}

interface OrderActionsSheetProps {
  /** El mandado sobre el que se mantuvo presionado. `null` cierra la hoja. */
  order: Order | null
  onClose: () => void
  /** Cancelar en el servidor: audita y borra. */
  onDelete: (order: Order) => void
  /** Sacarlo de la lista, solo en este teléfono. */
  onHide: (order: Order) => void
}

/**
 * Lo que se puede hacer con un mandado desde la lista.
 *
 * Es una hoja propia y no un `Alert` del sistema: el `Alert` se ve como una
 * caja de Android, con su tipografía y sus botones, en medio de una app que en
 * todo lo demás es claymorphism. Además, un `Alert` no puede mostrar el estado
 * del mandado ni distinguir visualmente la acción destructiva de la que no lo es.
 *
 * La confirmación de borrado ocurre dentro de la misma hoja, en un segundo
 * paso: abrir un diálogo encima de otro es exactamente lo que se quería evitar.
 */
export const OrderActionsSheet = ({ order: orderProp, onClose, onDelete, onHide }: OrderActionsSheetProps) => {
  const insets = useSafeAreaInsets()
  // El último pedido mostrado sigue en pantalla mientras la hoja sale: sin
  // esto se desmontaba de golpe y la sombra desaparecía sin animación.
  const [ultimo, setUltimo] = React.useState(orderProp)
  React.useEffect(() => {
    if (orderProp) setUltimo(orderProp)
  }, [orderProp])
  const order = orderProp ?? ultimo
  const [confirmingDelete, setConfirmingDelete] = React.useState(false)

  // Cada vez que se abre para otro mandado, vuelve al primer paso: si no, una
  // hoja abierta antes en modo confirmación reaparecería pidiendo borrar otra
  // cosa.
  React.useEffect(() => {
    if (order) setConfirmingDelete(false)
  }, [order])

  if (!order) return null

  const bloqueo = BLOQUEO_POR_ESTADO[order.status]
  const puedeOcultar = order.status === 'COMPLETED_CONFIRMED'
  const puedeEliminar = !bloqueo && !puedeOcultar

  const close = () => {
    setConfirmingDelete(false)
    onClose()
  }

  return (
    <HojaModal visible={orderProp != null} onRequestClose={close} statusBarTranslucent>
      {/* Tocar fuera cierra. `Pressable` y no `TouchableOpacity`: no debe
          atenuarse al tocarlo, solo cerrar. */}
      <Pressable accessible={false} style={styles.backdrop} onPress={close}>
        {/* Este `Pressable` interno para el gesto en la hoja: sin él, tocar
            dentro también cerraría. */}
        <Pressable accessible={false} style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]} onPress={() => {}}>
          <View style={styles.handle} />

          <View style={styles.header}>
            <Text style={styles.title} numberOfLines={2}>{order.itemDescription}</Text>
            <OrderStatusBadge status={order.status} />
          </View>

          {confirmingDelete ? (
            <>
              <View style={styles.warningCard}>
                <Ionicons name="alert-circle" size={22} color={Colors.error} />
                <Text style={styles.warningText}>
                  {order.status === 'ASSIGNED'
                    ? 'Ya hay un repartidor asignado: se le avisará que lo cancelaste. Esta acción no se puede deshacer.'
                    : 'El mandado se elimina y no se te cobrará nada. Esta acción no se puede deshacer.'}
                </Text>
              </View>

              <TouchableOpacity accessibilityRole="button"
                style={[styles.action, styles.actionDanger]}
                onPress={() => {
                  onDelete(order)
                  close()
                }}
              >
                <Ionicons name="trash" size={20} color={Colors.white} />
                <Text style={styles.actionDangerText}>Sí, eliminar mandado</Text>
              </TouchableOpacity>

              <TouchableOpacity accessibilityRole="button" style={styles.action} onPress={() => setConfirmingDelete(false)}>
                <Ionicons name="arrow-back" size={20} color={Colors.textPrimary} />
                <Text style={styles.actionText}>Volver</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              {bloqueo && (
                <View style={styles.infoCard}>
                  <Ionicons name="information-circle" size={22} color={Colors.textSecondary} />
                  <Text style={styles.infoText}>{bloqueo}</Text>
                </View>
              )}

              {puedeEliminar && (
                <TouchableOpacity accessibilityRole="button"
                  style={styles.action}
                  onPress={() => setConfirmingDelete(true)}
                >
                  <Ionicons name="trash-outline" size={20} color={Colors.error} />
                  <View style={styles.actionTexts}>
                    <Text style={[styles.actionText, { color: Colors.errorText }]}>
                      Eliminar mandado
                    </Text>
                    <Text style={styles.actionHint}>
                      {order.status === 'ASSIGNED'
                        ? 'Se le avisa al repartidor asignado'
                        : 'Todavía no lo tomó nadie'}
                    </Text>
                  </View>
                </TouchableOpacity>
              )}

              {puedeOcultar && (
                <TouchableOpacity accessibilityRole="button"
                  style={styles.action}
                  onPress={() => {
                    onHide(order)
                    close()
                  }}
                >
                  <Ionicons name="eye-off-outline" size={20} color={Colors.textPrimary} />
                  <View style={styles.actionTexts}>
                    <Text style={styles.actionText}>Ocultar del historial</Text>
                    <Text style={styles.actionHint}>
                      Solo en este teléfono. El mandado y su pago siguen registrados.
                    </Text>
                  </View>
                </TouchableOpacity>
              )}

              <TouchableOpacity accessibilityRole="button" style={styles.action} onPress={close}>
                <Ionicons name="close" size={20} color={Colors.textSecondary} />
                <Text style={[styles.actionText, { color: Colors.textSecondary }]}>Cerrar</Text>
              </TouchableOpacity>
            </>
          )}
        </Pressable>
      </Pressable>
    </HojaModal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 10,
    ...clayShadow,
  },
  handle: {
    alignSelf: 'center',
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: Colors.border,
    marginBottom: 8,
  },
  header: {
    gap: 8,
    alignItems: 'flex-start',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  title: {
    ...typography.bodyBold,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.background,
    borderRadius: radius.lg,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  actionDanger: {
    backgroundColor: Colors.error,
    justifyContent: 'center',
  },
  actionTexts: {
    flex: 1,
  },
  actionText: {
    ...typography.body,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  actionDangerText: {
    ...typography.body,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.white,
  },
  actionHint: {
    ...typography.small,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  infoCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: Colors.background,
    borderRadius: radius.lg,
    padding: 14,
  },
  infoText: {
    ...typography.caption,
    color: Colors.textSecondary,
    flex: 1,
  },
  warningCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: Colors.error + '15',
    borderRadius: radius.lg,
    padding: 14,
  },
  warningText: {
    ...typography.caption,
    color: Colors.textPrimary,
    flex: 1,
  },
})
