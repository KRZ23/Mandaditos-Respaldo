import { useFocusEffect } from '@react-navigation/native'
import { NotificacionesCard } from '../../components/perfil/NotificacionesCard'
import React, { useCallback, useState } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { ScreenState } from '../../components/ScreenState'
import { AppHeader, HeaderAvatarButton } from '../../components/AppHeader'
import { useProfilePhoto } from '../../hooks/useProfilePhoto'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import { apiService } from '../../services'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { formatCurrency } from '../../utils'
import { useFuncionesStore } from '../../store/funcionesStore'

interface MerchantInfo {
  id: string
  name: string
  available: { abierto: boolean; motivo: string }
}

interface KitchenOrder {
  id: string
  status: string
  createdAt: string
  items: Array<{ name: string; quantity: number; note?: string }>
  deliveryAddress: string
  prepMinutes: number | null
}

interface TopPlato {
  name: string
  cantidad: number
  total: number
}

interface SalesData {
  timezone: string
  dias: Array<{
    fecha: string
    pedidos: number
    ventas: number
    descuentos: number
    subtotal: number
    ticketPromedio: number
    pendientes: number
    montoPendiente: number
  }>
  total: {
    pedidos: number
    ventas: number
    descuentos: number
    subtotal: number
    ticketPromedio: number
    pendientes: number
    montoPendiente: number
  }
  topPlatos?: TopPlato[]
}

interface ComandasData {
  linked: boolean
  locationName: string | null
  autoPaused: boolean
  orders: Array<{
    orderId: string
    state: 'printed' | 'sending' | 'failed' | 'skipped'
    error?: string
  }>
}

type TabSeccion = 'pedidos' | 'reportes'

export const MerchantDashboardScreen = () => {
  // 2026-11-30: con Courier apagado desde Ajustes del admin no llegan pedidos
  // nuevos; sin este aviso el local creería que algo se rompió.
  const courierEnabled = useFuncionesStore((s) => s.courierEnabled)
  const bottomSpace = useBottomSpace()
  const { elegirOrigen } = useProfilePhoto()
  const [activeSection, setActiveSection] = useState<TabSeccion>('pedidos')
  const [merchant, setMerchant] = useState<MerchantInfo | null>(null)
  const [orders, setOrders] = useState<KitchenOrder[]>([])
  const [sales, setSales] = useState<SalesData | null>(null)
  const [comandas, setComandas] = useState<ComandasData | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    setError(null)
    try {
      const res = await apiService.get<{ merchants: Array<{ id: string; name: string }> }>(
        '/my-merchants',
      )
      if (res.merchants.length === 0) {
        setError('No tienes comercios asignados.')
        setLoading(false)
        return
      }
      const m = res.merchants[0]
      const [merchantData, ordersData, salesData, comandasData] = await Promise.all([
        apiService.get<MerchantInfo>(`/merchant/${m.id}`),
        apiService.get<{ orders: KitchenOrder[] }>(`/merchant/${m.id}/orders`),
        apiService.get<SalesData>(`/merchant/${m.id}/sales`).catch(() => null),
        apiService.get<ComandasData>(`/merchant/${m.id}/comandas`).catch(() => null),
      ])
      setMerchant(merchantData)
      setOrders(ordersData.orders)
      setSales(salesData)
      setComandas(comandasData)
    } catch (err: any) {
      setError(err?.message || 'No pudimos cargar los datos')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useFocusEffect(
    useCallback(() => {
      fetchData()
    }, [fetchData]),
  )

  const onRefresh = useCallback(() => {
    setRefreshing(true)
    fetchData()
  }, [fetchData])

  const toggleOpen = useCallback(async () => {
    if (!merchant) return
    try {
      await apiService.put(`/merchant/${merchant.id}/open`, {
        isOpen: !merchant.available.abierto,
      })
      setMerchant((prev) =>
        prev
          ? {
              ...prev,
              available: {
                abierto: !prev.available.abierto,
                motivo: !prev.available.abierto ? 'Abierto' : 'Cerrado',
              },
            }
          : prev,
      )
    } catch (err: any) {
      setError(err?.message || 'No se pudo cambiar el estado')
    }
  }, [merchant])

  if (loading || (error && !merchant)) {
    return <ScreenState loading={loading} error={merchant ? null : error} onRetry={fetchData} />
  }

  const pendingOrders = orders.filter((o) => o.status === 'CONFIRMED' || o.status === 'PREPARING')
  const readyOrders = orders.filter((o) => o.status === 'READY')
  const maxPlatoQty = sales?.topPlatos && sales.topPlatos.length > 0 ? sales.topPlatos[0].cantidad : 1

  return (
    <View style={styles.pantalla}>
      <AppHeader
        title="Mi comercio"
        actions={
          <HeaderAvatarButton onPress={elegirOrigen} accessibilityLabel="Mi foto de perfil" />
        }
      />

      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.contentContainer,
          { paddingBottom: bottomSpace.scroll + spacing.xl },
        ]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} />}
        showsVerticalScrollIndicator={false}
      >
        {!courierEnabled && (
          <View style={styles.pausa} accessibilityRole="alert">
            <Ionicons name="pause-circle-outline" size={22} color={Colors.warningText} />
            <View style={styles.pausaTextos}>
              <Text style={styles.pausaTitulo}>Los pedidos por la app están pausados</Text>
              <Text style={styles.pausaDetalle}>
                Por ahora Mandaditos solo ofrece mandados, así que no te llegarán pedidos nuevos. Los que ya
                tienes en curso siguen con normalidad.
              </Text>
            </View>
          </View>
        )}

        {/* Card Estado del Comercio */}
        {merchant && (
          <View style={[styles.headerCard, clayShadow]}>
            <View style={styles.headerInfo}>
              <Text style={styles.merchantName} numberOfLines={1}>
                {merchant.name}
              </Text>
              <View style={styles.statusRow}>
                <View
                  style={[
                    styles.statusDot,
                    { backgroundColor: merchant.available.abierto ? Colors.success : Colors.textDisabled },
                  ]}
                />
                <Text style={styles.merchantStatus}>
                  {merchant.available.abierto ? 'Abierto al público' : 'Cerrado temporalmente'}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              style={[
                styles.toggleButton,
                { backgroundColor: merchant.available.abierto ? Colors.error : Colors.success },
              ]}
              onPress={toggleOpen}
              activeOpacity={0.8}
            >
              <Text style={styles.toggleText}>
                {merchant.available.abierto ? 'Cerrar' : 'Abrir'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Selector Segmentado de Sección */}
        <View style={[styles.segmented, clayShadow]}>
          <TouchableOpacity
            accessibilityRole="tab"
            style={[styles.segment, activeSection === 'pedidos' && styles.segmentActive]}
            onPress={() => setActiveSection('pedidos')}
            activeOpacity={0.7}
          >
            <Ionicons
              name="restaurant-outline"
              size={18}
              color={activeSection === 'pedidos' ? Colors.primary : Colors.textSecondary}
            />
            <Text
              style={[
                styles.segmentText,
                activeSection === 'pedidos' && styles.segmentTextActive,
              ]}
            >
              Cocina {pendingOrders.length > 0 ? `(${pendingOrders.length})` : ''}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityRole="tab"
            style={[styles.segment, activeSection === 'reportes' && styles.segmentActive]}
            onPress={() => setActiveSection('reportes')}
            activeOpacity={0.7}
          >
            <Ionicons
              name="stats-chart-outline"
              size={18}
              color={activeSection === 'reportes' ? Colors.primary : Colors.textSecondary}
            />
            <Text
              style={[
                styles.segmentText,
                activeSection === 'reportes' && styles.segmentTextActive,
              ]}
            >
              Reportes & Ventas
            </Text>
          </TouchableOpacity>
        </View>

        {activeSection === 'pedidos' ? (
          <>
            {/* Sección de Comandas si está enlazado */}
            {comandas?.linked && (
              <View style={[styles.comandasBanner, clayShadow]}>
                <View style={styles.comandasInfo}>
                  <Ionicons name="print-outline" size={20} color={Colors.primary} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.comandasTitle}>Comandas Conectado</Text>
                    <Text style={styles.comandasSub}>
                      Sede: {comandas.locationName ?? 'Principal'} · {comandas.autoPaused ? 'En pausa por error' : 'Listo para imprimir'}
                    </Text>
                  </View>
                </View>
              </View>
            )}

            {/* Pedidos Pendientes */}
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>
                  Pendientes ({pendingOrders.length})
                </Text>
                {pendingOrders.length > 0 && (
                  <View style={styles.badgeCount}>
                    <Text style={styles.badgeCountText}>{pendingOrders.length} por atender</Text>
                  </View>
                )}
              </View>

              {pendingOrders.length === 0 ? (
                <View style={[styles.emptyCard, clayShadow]}>
                  <Ionicons name="checkmark-done-circle-outline" size={44} color={Colors.success} />
                  <Text style={styles.emptyTitle}>¡Todo al día en cocina!</Text>
                  <Text style={styles.emptyText}>
                    Los pedidos confirmados de tus clientes aparecerán aquí automáticamente para su preparación.
                  </Text>
                </View>
              ) : (
                pendingOrders.map((order) => (
                  <View key={order.id} style={[styles.orderCard, clayShadow]}>
                    <View style={styles.orderHeader}>
                      <View style={styles.orderIdContainer}>
                        <Text style={styles.orderId}>#{order.id.slice(0, 8)}</Text>
                        <View style={styles.statusBadge}>
                          <Text style={styles.statusBadgeText}>
                            {order.status === 'PREPARING' ? 'En preparación' : 'Nuevo'}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.orderTime}>{order.createdAt}</Text>
                    </View>

                    <View style={styles.orderDivider} />

                    <View style={styles.itemsList}>
                      {order.items.map((item, idx) => (
                        <View key={idx} style={styles.orderItemRow}>
                          <View style={styles.itemQtyCircle}>
                            <Text style={styles.itemQtyText}>{item.quantity}</Text>
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.orderItemName}>{item.name}</Text>
                            {item.note ? (
                              <Text style={styles.orderItemNote}>Nota: {item.note}</Text>
                            ) : null}
                          </View>
                        </View>
                      ))}
                    </View>

                    {order.deliveryAddress ? (
                      <View style={styles.orderFooter}>
                        <Ionicons name="location-outline" size={14} color={Colors.textDisabled} />
                        <Text style={styles.orderAddress} numberOfLines={1}>
                          {order.deliveryAddress}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                ))
              )}
            </View>

            {/* Pedidos Listos */}
            {readyOrders.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Listos para entrega ({readyOrders.length})</Text>
                {readyOrders.map((order) => (
                  <View key={order.id} style={[styles.orderCard, styles.readyCard, clayShadow]}>
                    <View style={styles.orderHeader}>
                      <Text style={styles.orderId}>#{order.id.slice(0, 8)}</Text>
                      <View style={styles.readyBadge}>
                        <Ionicons name="checkmark-circle" size={16} color={Colors.success} />
                        <Text style={styles.readyBadgeText}>Listo para repartidor</Text>
                      </View>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </>
        ) : (
          <>
            {/* KPI Cards: Resumen de Ventas */}
            <View style={styles.kpiGrid}>
              <View style={[styles.kpiCard, clayShadow]}>
                <View style={styles.kpiIconWrap}>
                  <Ionicons name="cash-outline" size={20} color={Colors.primary} />
                </View>
                <Text style={styles.kpiValue}>
                  {formatCurrency(sales?.total.ventas ?? 0)}
                </Text>
                <Text style={styles.kpiLabel}>Ventas del mes</Text>
              </View>

              <View style={[styles.kpiCard, clayShadow]}>
                <View style={[styles.kpiIconWrap, { backgroundColor: Colors.successBg }]}>
                  <Ionicons name="bag-check-outline" size={20} color={Colors.success} />
                </View>
                <Text style={styles.kpiValue}>{sales?.total.pedidos ?? 0}</Text>
                <Text style={styles.kpiLabel}>Pedidos cobrados</Text>
              </View>

              <View style={[styles.kpiCard, clayShadow]}>
                <View style={[styles.kpiIconWrap, { backgroundColor: Colors.warningBg }]}>
                  <Ionicons name="receipt-outline" size={20} color={Colors.warning} />
                </View>
                <Text style={styles.kpiValue}>
                  {formatCurrency(sales?.total.ticketPromedio ?? 0)}
                </Text>
                <Text style={styles.kpiLabel}>Ticket promedio</Text>
              </View>

              <View style={[styles.kpiCard, clayShadow]}>
                <View style={[styles.kpiIconWrap, { backgroundColor: Colors.errorBg }]}>
                  <Ionicons name="hourglass-outline" size={20} color={Colors.error} />
                </View>
                <Text style={styles.kpiValue}>
                  {formatCurrency(sales?.total.montoPendiente ?? 0)}
                </Text>
                <Text style={styles.kpiLabel}>
                  {sales?.total.pendientes ? `${sales.total.pendientes} pendientes` : 'Al día'}
                </Text>
              </View>
            </View>

            {/* Platos más vendidos */}
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Platos más vendidos</Text>
                <View style={styles.sectionSubtitleBadge}>
                  <Ionicons name="flame" size={14} color={Colors.primary} />
                  <Text style={styles.sectionSubtitleBadgeText}>Top ventas</Text>
                </View>
              </View>

              {sales?.topPlatos && sales.topPlatos.length > 0 ? (
                <View style={[styles.topPlatosContainer, clayShadow]}>
                  {sales.topPlatos.map((plato, index) => {
                    const pct = Math.round((plato.cantidad / maxPlatoQty) * 100)
                    return (
                      <View
                        key={index}
                        style={[
                          styles.platoRow,
                          index < sales.topPlatos!.length - 1 && styles.platoRowBorder,
                        ]}
                      >
                        <View style={[styles.rankBadge, index === 0 && styles.rankBadgeTop]}>
                          <Text style={[styles.rankText, index === 0 && styles.rankTextTop]}>
                            #{index + 1}
                          </Text>
                        </View>
                        <View style={styles.platoInfo}>
                          <View style={styles.platoHeaderRow}>
                            <Text style={styles.platoName} numberOfLines={1}>
                              {plato.name}
                            </Text>
                            <Text style={styles.platoTotal}>{formatCurrency(plato.total)}</Text>
                          </View>
                          <View style={styles.progressBarBg}>
                            <View style={[styles.progressBarFill, { width: `${pct}%` }]} />
                          </View>
                          <Text style={styles.platoSalesSub}>
                            {plato.cantidad} {plato.cantidad === 1 ? 'pedido' : 'pedidos'}
                          </Text>
                        </View>
                      </View>
                    )
                  })}
                </View>
              ) : (
                <View style={[styles.emptyCard, clayShadow]}>
                  <Ionicons name="restaurant-outline" size={36} color={Colors.textDisabled} />
                  <Text style={styles.emptyTitle}>Sin ventas registradas</Text>
                  <Text style={styles.emptyText}>
                    Los platos con mayores ventas en tu carta aparecerán clasificados en este ranking.
                  </Text>
                </View>
              )}
            </View>

            {/* Estado de Integración con Comandas */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Sistema de Comandas</Text>
              <View style={[styles.comandasDetailCard, clayShadow]}>
                <View style={styles.comandasDetailHeader}>
                  <View style={styles.comandasIconCircle}>
                    <Ionicons name="hardware-chip-outline" size={22} color={Colors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.comandasDetailName}>
                      {comandas?.linked ? comandas.locationName ?? 'Sede Conectada' : 'Comandas no vinculado'}
                    </Text>
                    <Text style={styles.comandasDetailStatus}>
                      {comandas?.linked
                        ? comandas.autoPaused
                          ? 'Impresora en pausa por error'
                          : 'Conexión activa · Despacho automático'
                        : 'Permite sincronizar cartas e imprimir tickets en cocina'}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.comandasStatusPill,
                      { backgroundColor: comandas?.linked ? Colors.successBg : Colors.chipBg },
                    ]}
                  >
                    <Text
                      style={[
                        styles.comandasStatusPillText,
                        { color: comandas?.linked ? Colors.successText : Colors.primaryText },
                      ]}
                    >
                      {comandas?.linked ? 'En línea' : 'Opcional'}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          </>
        )}
        {/* 2026-11-15: el local también decide qué avisos recibe. */}
        <View style={{ marginTop: spacing.lg }}>
          <NotificacionesCard />
        </View>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  pausa: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    marginBottom: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: Colors.warningBorder,
    backgroundColor: Colors.warningBg,
  },
  pausaTextos: { flex: 1, gap: 4 },
  pausaTitulo: { ...typography.bodyBold, color: Colors.warningText },
  pausaDetalle: { ...typography.small, color: Colors.textPrimary },
  pantalla: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  container: {
    flex: 1,
  },
  contentContainer: {
    paddingHorizontal: spacing.margin,
    paddingTop: spacing.sm,
    gap: spacing.md,
  },
  headerCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  headerInfo: {
    flex: 1,
  },
  merchantName: {
    ...typography.title,
    color: Colors.textPrimary,
    marginBottom: 4,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  merchantStatus: {
    ...typography.caption,
    color: Colors.textSecondary,
  },
  toggleButton: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.lg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  toggleText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: 4,
    gap: 4,
  },
  segment: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: radius.lg,
    gap: 6,
  },
  segmentActive: {
    backgroundColor: Colors.chipBg,
  },
  segmentText: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  segmentTextActive: {
    color: Colors.primary,
  },
  comandasBanner: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderLeftWidth: 4,
    borderLeftColor: Colors.primary,
  },
  comandasInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  comandasTitle: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  comandasSub: {
    ...typography.small,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  section: {
    gap: spacing.sm,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionTitle: {
    ...typography.title,
    fontSize: 18,
    color: Colors.textPrimary,
  },
  sectionSubtitleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.chipBg,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  sectionSubtitleBadgeText: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.primaryText,
  },
  badgeCount: {
    backgroundColor: Colors.chipBg,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  badgeCountText: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.primaryText,
  },
  emptyCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  emptyTitle: {
    ...typography.headline,
    fontSize: 18,
    color: Colors.textPrimary,
    marginTop: 4,
  },
  emptyText: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  orderCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.md,
    gap: spacing.sm,
  },
  readyCard: {
    borderLeftWidth: 4,
    borderLeftColor: Colors.success,
  },
  orderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  orderIdContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  orderId: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  statusBadge: {
    backgroundColor: Colors.chipBg,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  statusBadgeText: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.primaryText,
    fontSize: 11,
  },
  orderTime: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  orderDivider: {
    height: 1,
    backgroundColor: Colors.border,
  },
  itemsList: {
    gap: spacing.xs,
  },
  orderItemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  itemQtyCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  itemQtyText: {
    ...typography.small,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.primaryText,
    fontSize: 11,
  },
  orderItemName: {
    ...typography.body,
    color: Colors.textPrimary,
    fontFamily: 'NunitoSans_600SemiBold',
  },
  orderItemNote: {
    ...typography.small,
    color: Colors.textSecondary,
    fontStyle: 'italic',
  },
  orderFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingTop: 2,
  },
  orderAddress: {
    ...typography.small,
    color: Colors.textDisabled,
    flex: 1,
  },
  readyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.successBg,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  readyBadgeText: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.successText,
    fontSize: 11,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  kpiCard: {
    flex: 1,
    minWidth: '46%',
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.md,
    gap: 4,
  },
  kpiIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  kpiValue: {
    ...typography.title,
    fontSize: 18,
    color: Colors.textPrimary,
  },
  kpiLabel: {
    ...typography.caption,
    color: Colors.textSecondary,
  },
  topPlatosContainer: {
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.md,
  },
  platoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  platoRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  rankBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankBadgeTop: {
    backgroundColor: Colors.primary,
  },
  rankText: {
    ...typography.small,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textSecondary,
    fontSize: 12,
  },
  rankTextTop: {
    color: Colors.white,
  },
  platoInfo: {
    flex: 1,
    gap: 4,
  },
  platoHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  platoName: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
    flex: 1,
    marginRight: spacing.sm,
  },
  platoTotal: {
    ...typography.bodyBold,
    color: Colors.primaryText,
  },
  progressBarBg: {
    height: 6,
    backgroundColor: Colors.background,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: Colors.primary,
    borderRadius: 3,
  },
  platoSalesSub: {
    ...typography.small,
    color: Colors.textSecondary,
    fontSize: 11,
  },
  comandasDetailCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.md,
  },
  comandasDetailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  comandasIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  comandasDetailName: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  comandasDetailStatus: {
    ...typography.small,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  comandasStatusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  comandasStatusPillText: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    fontSize: 11,
  },
})
