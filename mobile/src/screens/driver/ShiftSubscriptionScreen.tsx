/**
 * Turno del repartidor (ciclo 60; rediseño 2026-11-12).
 *
 * Qué turno tiene, hasta cuándo, el que sigue si compró otro, y los que hay.
 * La compra todavía la hace el admin desde el panel, así que acá no hay botón
 * de comprar: solo cómo pedirlo.
 */

import React, { useEffect, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, useWindowDimensions } from 'react-native'
import { BottomWaves } from '../auth/login/BottomWaves'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from '@react-navigation/native'
import { useShiftStore } from '../../store/shiftStore'
import type { ShiftType } from '../../store/shiftStore'
import { AppHeader } from '../../components/AppHeader'
import { Skeleton, Bone, BoneCircle } from '../../components/skeleton'
import { Colors, tint, legible } from '../../theme/colors'
import { typography, spacing, radius, clayShadow } from '../../theme/claymorphism'
import { formatCurrency } from '../../utils'

type Icono = keyof typeof Ionicons.glyphMap

const TURNOS: Record<ShiftType, { label: string; horas: string; precio: number; icono: Icono; color: string }> = {
  MORNING: { label: 'Diurno', horas: '06:00 – 18:00', precio: 20, icono: 'sunny', color: Colors.warning },
  NIGHT: { label: 'Nocturno', horas: '18:00 – 06:00', precio: 20, icono: 'moon', color: Colors.info },
  BOTH: { label: 'Día completo', horas: 'Las 24 horas', precio: 30, icono: 'time', color: Colors.success },
}
const ORDEN: ShiftType[] = ['MORNING', 'NIGHT', 'BOTH']

/** "vie. 14 nov., 7:47 p. m." */
const cuando = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

/** "1 d 23 h", "5 h 12 min", "8 min". */
function falta(ms: number): string {
  if (ms <= 0) return 'vencido'
  const min = Math.floor(ms / 60000)
  const d = Math.floor(min / 1440)
  const h = Math.floor((min % 1440) / 60)
  const m = min % 60
  if (d > 0) return `${d} d ${h} h`
  if (h > 0) return `${h} h ${m} min`
  return `${m} min`
}

export const ShiftSubscriptionScreen = () => {
  const { width } = useWindowDimensions()
  const { activeSubscription, pendingSubscription, currentShift, config, isLoading, fetchActive, fetchConfig } = useShiftStore()
  // Solo la primera carga muestra el skeleton: al volver a entrar se pinta lo
  // que había y se refresca por detrás.
  const [cargado, setCargado] = useState(false)

  useFocusEffect(
    React.useCallback(() => {
      fetchConfig()
      fetchActive().finally(() => setCargado(true))
    }, [fetchActive, fetchConfig]),
  )

  // El reloj de "vence en" avanza solo.
  const [ahora, setAhora] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 30000)
    return () => clearInterval(t)
  }, [])

  const precio = (t: ShiftType) => config.find((c) => c.type === t)?.price ?? TURNOS[t].precio

  if (!cargado && isLoading) {
    return (
      <View style={styles.pantalla}>
        <AppHeader title="Mi turno" />
        <TurnoSkeleton />
      </View>
    )
  }

  const activo = activeSubscription?.coversCurrentShift ? activeSubscription : null
  const turno = activeSubscription ? TURNOS[activeSubscription.shiftType] : null
  const inicio = activeSubscription ? new Date(activeSubscription.startsAt).getTime() : 0
  const fin = activeSubscription ? new Date(activeSubscription.endsAt).getTime() : 0
  const avance = fin > inicio ? Math.min(1, Math.max(0, (ahora - inicio) / (fin - inicio))) : 0
  const color = activo ? Colors.success : Colors.warning

  return (
    <View style={styles.pantalla}>
      <AppHeader title="Mi turno" />
      <ScrollView contentContainerStyle={[styles.scroll, styles.scrollConOlas]} showsVerticalScrollIndicator={false}>
        {/* Estado: lo único que importa al abrir la pantalla es si puede salir a repartir. */}
        <View style={[styles.card, clayShadow]}>
          <View style={styles.estadoFila}>
            <View style={[styles.estadoIcono, { backgroundColor: color }]}>
              <Ionicons name={activo ? 'checkmark' : 'alert'} size={24} color={Colors.white} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.estadoTitulo}>
                {activo ? 'Puedes repartir' : activeSubscription ? 'Tu turno no cubre esta hora' : 'Sin turno activo'}
              </Text>
              <Text style={styles.sub}>
                {turno && activeSubscription
                  ? `Turno ${turno.label.toLowerCase()} · ${turno.horas.toLowerCase()}`
                  : 'Sin turno no puedes ponerte en línea.'}
              </Text>
            </View>
          </View>

          {activeSubscription ? (
            <>
              <View style={styles.vence}>
                <View style={styles.flex}>
                  <Text style={styles.etiqueta}>Vence en</Text>
                  <Text style={styles.venceValor}>{falta(fin - ahora)}</Text>
                </View>
                <View style={styles.venceDerecha}>
                  <Text style={styles.etiqueta}>Hasta el</Text>
                  <Text style={styles.venceFecha}>{cuando(activeSubscription.endsAt)}</Text>
                </View>
              </View>
              <View
                style={styles.riel}
                accessibilityRole="progressbar"
                accessibilityValue={{ min: 0, max: 100, now: Math.round(avance * 100) }}
              >
                <View style={[styles.relleno, { width: `${avance * 100}%`, backgroundColor: color }]} />
              </View>
              <Text style={styles.nota}>Empezó el {cuando(activeSubscription.startsAt)}</Text>
            </>
          ) : null}
        </View>

        {/* El que compró para después del actual. */}
        {pendingSubscription ? (
          <View style={[styles.card, styles.siguiente, clayShadow]}>
            <View style={[styles.turnoIcono, { backgroundColor: tint(Colors.warning, 0.14) }]}>
              <Ionicons name="hourglass" size={18} color={Colors.warningText} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.turnoNombre}>Siguiente: turno {TURNOS[pendingSubscription.shiftType].label.toLowerCase()}</Text>
              <Text style={styles.sub}>
                Del {cuando(pendingSubscription.startsAt)} al {cuando(pendingSubscription.endsAt)}
              </Text>
            </View>
          </View>
        ) : null}

        <View style={[styles.card, clayShadow]}>
          <Text style={styles.seccion}>Turnos</Text>
          {ORDEN.map((t, i) => {
            const cfg = TURNOS[t]
            const esAhora = t === currentShift
            const esTuyo = activeSubscription?.shiftType === t
            return (
              <View key={t}>
                {i > 0 ? <View style={styles.divisor} /> : null}
                <View style={styles.turnoFila}>
                  <View style={[styles.turnoIcono, { backgroundColor: tint(cfg.color, 0.14) }]}>
                    <Ionicons name={cfg.icono} size={18} color={legible(cfg.color)} />
                  </View>
                  <View style={styles.flex}>
                    <View style={styles.turnoTituloFila}>
                      <Text style={styles.turnoNombre}>{cfg.label}</Text>
                      {esTuyo ? (
                        <View style={[styles.chip, { backgroundColor: tint(Colors.success, 0.14) }]}>
                          <Text style={[styles.chipTexto, { color: Colors.successText }]}>Tu turno</Text>
                        </View>
                      ) : esAhora ? (
                        <View style={[styles.chip, { backgroundColor: Colors.chipBg }]}>
                          <Text style={[styles.chipTexto, { color: Colors.primaryText }]}>Ahora</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.sub}>{cfg.horas}</Text>
                  </View>
                  <Text style={styles.precio}>{formatCurrency(precio(t), { compacto: true })}</Text>
                </View>
              </View>
            )
          })}
        </View>

        <View style={[styles.card, styles.ayuda, clayShadow]}>
          <Ionicons name="chatbubbles" size={20} color={Colors.primary} />
          <View style={styles.flex}>
            <Text style={styles.turnoNombre}>¿Quieres activar o renovar?</Text>
            <Text style={styles.sub}>
              Por ahora el turno lo activa el equipo de Mandaditos. Escríbenos y te lo dejamos listo; la compra desde la
              app llega pronto.
            </Text>
          </View>
        </View>
        {/* Las olas del menú cierran la pantalla (2026-11-12). `marginTop: auto`
            las lleva al pie cuando el contenido es corto. */}
        <BottomWaves inline width={width} style={styles.olas} />
      </ScrollView>
    </View>
  )
}

/** Copia la tarjeta de estado y la lista de turnos. */
const TurnoSkeleton = () => (
  <Skeleton label="Cargando tu turno" style={styles.scroll}>
    <View style={styles.card}>
      <View style={styles.estadoFila}>
        <BoneCircle size={48} />
        <View style={[styles.flex, { gap: 6 }]}>
          <Bone width="60%" height={16} />
          <Bone width="45%" height={12} />
        </View>
      </View>
      <Bone height={40} style={{ marginTop: 16 }} />
      <Bone height={8} style={{ marginTop: 12 }} />
    </View>
    <View style={styles.card}>
      <Bone width={80} height={14} />
      {[0, 1, 2].map((i) => (
        <View key={i} style={[styles.turnoFila, { marginTop: 14 }]}>
          <BoneCircle size={36} />
          <View style={[styles.flex, { gap: 6 }]}>
            <Bone width="40%" height={12} />
            <Bone width="30%" height={10} />
          </View>
          <Bone width={44} height={14} />
        </View>
      ))}
    </View>
  </Skeleton>
)

const styles = StyleSheet.create({
  pantalla: { flex: 1, backgroundColor: Colors.background },
  flex: { flex: 1 },
  scroll: { padding: spacing.md, gap: 12 },
  scrollConOlas: { flexGrow: 1, paddingBottom: 0 },
  olas: { marginTop: 'auto', marginHorizontal: -spacing.md },
  card: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: spacing.md },
  estadoFila: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  estadoIcono: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  estadoTitulo: { ...typography.bodyBold, fontFamily: 'NunitoSans_800ExtraBold', fontSize: 17, color: Colors.textPrimary },
  sub: { ...typography.caption, color: Colors.textSecondary, marginTop: 2 },
  vence: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginTop: 16,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
  },
  venceDerecha: { alignItems: 'flex-end' },
  etiqueta: { ...typography.small, color: Colors.textSecondary },
  venceValor: { ...typography.metric, fontSize: 24, lineHeight: 30, color: Colors.textPrimary },
  venceFecha: { ...typography.caption, fontFamily: 'NunitoSans_700Bold', color: Colors.textPrimary },
  riel: { height: 8, borderRadius: 4, backgroundColor: Colors.background, overflow: 'hidden', marginTop: 12 },
  relleno: { height: '100%', borderRadius: 4 },
  nota: { ...typography.small, color: Colors.textSecondary, marginTop: 8 },
  siguiente: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  seccion: { ...typography.bodyBold, color: Colors.textPrimary, marginBottom: 12 },
  divisor: { height: 1, backgroundColor: Colors.border, marginVertical: 12 },
  turnoFila: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  turnoIcono: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  turnoTituloFila: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  turnoNombre: { ...typography.caption, fontFamily: 'NunitoSans_700Bold', color: Colors.textPrimary },
  chip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.full },
  chipTexto: { ...typography.small, fontFamily: 'NunitoSans_800ExtraBold', fontSize: 11 },
  precio: { ...typography.bodyBold, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.textPrimary },
  ayuda: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
})
