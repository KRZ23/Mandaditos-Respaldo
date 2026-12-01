import React from 'react'
import { View, Text, Switch, StyleSheet, ScrollView, RefreshControl } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from '@react-navigation/native'
import { adminService } from '../../services'
import { notify } from '../../store/feedbackStore'
import { useFuncionesStore } from '../../store/funcionesStore'
import { notifyError, errorMessage } from '../../utils/errorMessage'
import { ReasonSheet } from '../../components/admin/ReasonSheet'
import { AppHeader } from '../../components/AppHeader'
import { Skeleton } from '../../components/skeleton'
import { Colors } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'
import { useBottomSpace } from '../../hooks/useBottomSpace'

/**
 * Ajustes de la plataforma (2026-11-30).
 *
 * Hoy uno: si Courier (pedidos a restaurantes y tiendas) está abierto a los
 * clientes. Apagado, la app esconde Courier y el servidor rechaza el catálogo
 * y el checkout; los pedidos que ya estaban en curso siguen hasta terminar.
 *
 * El interruptor no cambia nada al tocarlo: abre la hoja del motivo, como toda
 * escritura del panel, y recién al confirmar se guarda.
 */
export const AjustesScreen = () => {
  const bottomSpace = useBottomSpace()
  const [courier, setCourier] = React.useState<boolean | null>(null)
  const [actualizado, setActualizado] = React.useState<string | null>(null)
  const [cargando, setCargando] = React.useState(true)
  const [pedido, setPedido] = React.useState<boolean | null>(null)
  const [enviando, setEnviando] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const cargar = React.useCallback(async () => {
    setCargando(true)
    try {
      const r = await adminService.settings()
      setCourier(r.courierEnabled)
      setActualizado(r.updatedAt)
    } catch (err) {
      notifyError(err, 'No se pudieron cargar los ajustes')
    } finally {
      setCargando(false)
    }
  }, [])

  useFocusEffect(
    React.useCallback(() => {
      cargar()
    }, [cargar]),
  )

  const guardar = async (motivo: string) => {
    if (pedido === null) return
    setEnviando(true)
    setError(null)
    try {
      const r = await adminService.setCourierEnabled(pedido, motivo)
      setCourier(r.courierEnabled)
      setActualizado(r.updatedAt)
      useFuncionesStore.getState().fijarCourier(r.courierEnabled)
      notify.success(r.courierEnabled ? 'Courier activado' : 'Courier desactivado')
      setPedido(null)
    } catch (err) {
      setError(errorMessage(err, 'No se pudo guardar'))
    } finally {
      setEnviando(false)
    }
  }

  return (
    <View style={styles.container}>
      <AppHeader title="Ajustes" />
      <ScrollView
        contentContainerStyle={[styles.contenido, { paddingBottom: bottomSpace.scroll }]}
        refreshControl={<RefreshControl refreshing={cargando && courier !== null} onRefresh={cargar} tintColor={Colors.primary} />}
      >
        <Text style={styles.seccion}>Módulos de la app</Text>
        {courier === null ? (
          <Skeleton label="Cargando ajustes">
            <View style={[styles.tarjeta, styles.hueso]} />
          </Skeleton>
        ) : (
          <View style={styles.tarjeta}>
            <View style={styles.fila}>
              <View style={styles.icono}>
                <Ionicons name="storefront-outline" size={20} color={Colors.primary} />
              </View>
              <View style={styles.textos}>
                <Text style={styles.titulo}>Courier</Text>
                <Text style={styles.detalle}>Pedidos a restaurantes y tiendas</Text>
              </View>
              <Switch
                value={courier}
                onValueChange={(v) => {
                  setError(null)
                  setPedido(v)
                }}
                disabled={enviando}
                trackColor={{ false: Colors.border, true: Colors.success }}
                thumbColor={Colors.white}
                accessibilityLabel="Courier, pedidos a restaurantes y tiendas"
              />
            </View>
            <Text style={[styles.estado, courier ? styles.estadoOn : styles.estadoOff]}>
              {courier ? 'Activo: los clientes ven Courier' : 'Desactivado: la app solo ofrece Mandaditos'}
            </Text>
            {actualizado && (
              <Text style={styles.meta}>
                Último cambio:{' '}
                {new Date(actualizado).toLocaleString('es-PE', {
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </Text>
            )}
          </View>
        )}
        <Text style={styles.nota}>
          Los pedidos de Courier que ya estaban en curso siguen hasta terminar. Los clientes lo ven al abrir la app o
          al volver a ella.
        </Text>
      </ScrollView>

      <ReasonSheet
        visible={pedido !== null}
        title={pedido ? 'Activar Courier' : 'Desactivar Courier'}
        description={
          pedido
            ? 'Los clientes vuelven a ver restaurantes y tiendas y pueden pedir comida. Queda registrado con tu nombre.'
            : 'Los clientes dejan de ver Courier y no pueden hacer pedidos nuevos a comercios; la app solo ofrece Mandaditos. Lo que está en curso sigue. Queda registrado con tu nombre.'
        }
        confirmLabel={pedido ? 'Activar' : 'Desactivar'}
        destructive={pedido === false}
        busy={enviando}
        error={error}
        onClose={() => setPedido(null)}
        onConfirm={guardar}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  contenido: { paddingHorizontal: 20, paddingTop: 4, gap: 12 },
  seccion: { ...typography.small, color: Colors.textSecondary, fontFamily: 'NunitoSans_700Bold' },
  tarjeta: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: 16, gap: 10, ...clayShadow },
  hueso: { height: 118, backgroundColor: Colors.skeleton },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icono: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textos: { flex: 1, gap: 2 },
  titulo: { ...typography.bodyBold, color: Colors.textPrimary },
  detalle: { ...typography.small, color: Colors.textSecondary },
  estado: { ...typography.small, fontFamily: 'NunitoSans_700Bold' },
  estadoOn: { color: Colors.successText },
  estadoOff: { color: Colors.textSecondary },
  meta: { ...typography.small, color: Colors.textSecondary },
  nota: { ...typography.small, color: Colors.textSecondary },
})
