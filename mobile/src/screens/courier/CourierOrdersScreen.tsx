import React, { useState } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList>
type Tab = 'activos' | 'historial'

type OrderStep = {
  label: string
  state: 'done' | 'current' | 'pending'
}

type ActiveOrder = {
  id: string
  merchant: string
  items: number
  statusLabel: string
  steps: OrderStep[]
}

type HistoryOrder = {
  id: string
  merchant: string
  date: string
  total: number
  items: number
}

const ACTIVE_ORDER: ActiveOrder = {
  id: 'MG-8472',
  merchant: 'Farmacia San Pablo',
  items: 3,
  statusLabel: 'En camino',
  steps: [
    { label: 'Pedido confirmado', state: 'done' },
    { label: 'El repartidor va en camino', state: 'current' },
    { label: 'Entrega estimada: 15:45', state: 'pending' },
  ],
}

const ORDERS_HISTORY: HistoryOrder[] = [
  { id: 'MG-8210', merchant: 'Burger King', date: 'Ayer', total: 245.0, items: 2 },
  { id: 'MG-7984', merchant: 'Oxxo', date: '12 Oct', total: 120.5, items: 5 },
]

export const CourierOrdersScreen = () => {
  const navigation = useNavigation<NavigationProp>()
  const [tab, setTab] = useState<Tab>('activos')

  return (
    <View style={styles.container}>
      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.tabsContainer}>
          {(['activos', 'historial'] as Tab[]).map((t) => (
            <TouchableOpacity
              key={t}
              style={[styles.tab, tab === t && styles.tabActive]}
              onPress={() => setTab(t)}
            >
              <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>
                {t === 'activos' ? 'Activos' : 'Historial'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {tab === 'activos' ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Pedidos en Curso</Text>
            <View style={[styles.activeOrderCard, clayShadow]}>
              <View style={styles.orderHeader}>
                <View style={styles.orderInfo}>
                  <Text style={styles.orderMerchant}>{ACTIVE_ORDER.merchant}</Text>
                  <Text style={styles.orderDetails}>
                    Pedido #{ACTIVE_ORDER.id} • {ACTIVE_ORDER.items} items
                  </Text>
                </View>
                <View style={styles.statusBadge}>
                  <Ionicons name="bicycle-outline" size={12} color={Colors.primary} />
                  <Text style={styles.statusText}>{ACTIVE_ORDER.statusLabel}</Text>
                </View>
              </View>

              <View style={styles.timeline}>
                {ACTIVE_ORDER.steps.map((step, index) => (
                  <View key={step.label} style={styles.stepContainer}>
                    <View style={[
                      styles.stepDot,
                      step.state === 'done' && styles.stepDotDone,
                      step.state === 'current' && styles.stepDotCurrent,
                      step.state === 'pending' && styles.stepDotPending,
                    ]} />
                    {index < ACTIVE_ORDER.steps.length - 1 && (
                      <View style={[
                        styles.stepLine,
                        step.state === 'done' && styles.stepLineDone,
                      ]} />
                    )}
                    <Text style={[
                      styles.stepLabel,
                      step.state === 'current' && styles.stepLabelCurrent,
                      step.state === 'pending' && styles.stepLabelPending,
                    ]}>
                      {step.label}
                    </Text>
                  </View>
                ))}
              </View>

              <TouchableOpacity style={[styles.trackButton, clayShadow]}>
                <Ionicons name="location-outline" size={16} color="#FFFFFF" />
                <Text style={styles.trackButtonText}>Ver seguimiento</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Pedidos Pasados</Text>
            <View style={styles.historyList}>
              {ORDERS_HISTORY.map((order) => (
                <View key={order.id} style={[styles.historyCard, clayShadow]}>
                  <View style={styles.historyContent}>
                    <View style={styles.historyImage}>
                      <Ionicons name="fast-food-outline" size={24} color={Colors.textDisabled} />
                    </View>
                    <View style={styles.historyInfo}>
                      <Text style={styles.historyMerchant}>{order.merchant}</Text>
                      <Text style={styles.historyDate}>{order.date} • Entregado</Text>
                      <Text style={styles.historyTotal}>
                        S/ {order.total.toFixed(2)} • {order.items} items
                      </Text>
                    </View>
                  </View>
                  <TouchableOpacity style={[styles.reorderButton, clayShadow]}>
                    <Ionicons name="refresh-outline" size={14} color={Colors.primary} />
                    <Text style={styles.reorderButtonText}>Comprar nuevamente</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          </View>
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
  content: {
    flex: 1,
  },
  tabsContainer: {
    flexDirection: 'row',
    margin: spacing.margin,
    marginBottom: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    padding: 4,
  },
  tab: {
    flex: 1,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  tabActive: {
    backgroundColor: Colors.primary,
  },
  tabText: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  tabTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  section: {
    paddingHorizontal: spacing.margin,
    paddingBottom: spacing.xxl,
  },
  sectionTitle: {
    ...typography.title,
    marginBottom: spacing.md,
  },
  activeOrderCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.lg,
  },
  orderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.lg,
  },
  orderInfo: {
    flex: 1,
  },
  orderMerchant: {
    ...typography.bodyBold,
    marginBottom: 2,
  },
  orderDetails: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFF1ED',
    borderRadius: radius.full,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  statusText: {
    ...typography.small,
    color: Colors.primary,
    fontWeight: '700',
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  timeline: {
    marginLeft: spacing.sm,
    marginBottom: spacing.lg,
    gap: spacing.md,
  },
  stepContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  stepDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: Colors.textDisabled,
    marginRight: spacing.md,
  },
  stepDotDone: {
    backgroundColor: Colors.success,
  },
  stepDotCurrent: {
    backgroundColor: Colors.primary,
  },
  stepDotPending: {
    backgroundColor: Colors.border,
  },
  stepLine: {
    position: 'absolute',
    left: 7,
    top: 20,
    width: 2,
    height: 24,
    backgroundColor: Colors.border,
  },
  stepLineDone: {
    backgroundColor: Colors.success,
  },
  stepLabel: {
    ...typography.body,
    color: Colors.textSecondary,
  },
  stepLabelCurrent: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  stepLabelPending: {
    opacity: 0.5,
  },
  trackButton: {
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  trackButtonText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
  historyList: {
    gap: spacing.md,
  },
  historyCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.lg,
  },
  historyContent: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  historyImage: {
    width: 64,
    height: 64,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  historyInfo: {
    flex: 1,
  },
  historyMerchant: {
    ...typography.bodyBold,
    marginBottom: 2,
  },
  historyDate: {
    ...typography.small,
    color: Colors.textSecondary,
    marginBottom: 2,
  },
  historyTotal: {
    ...typography.small,
    color: Colors.primary,
    fontWeight: '600',
  },
  reorderButton: {
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderRadius: radius.lg,
    paddingVertical: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  reorderButtonText: {
    ...typography.small,
    color: Colors.primary,
    fontWeight: '700',
  },
})
