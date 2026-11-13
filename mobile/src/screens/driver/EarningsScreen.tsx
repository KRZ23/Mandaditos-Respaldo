import React, { useCallback, useMemo, useState } from 'react'
import { View, Text, ScrollView, StyleSheet, RefreshControl, TouchableOpacity } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useNavigation } from '@react-navigation/native'
import { AppHeader } from '../../components/AppHeader'
import { Skeleton, Bone, BoneCircle } from '../../components/skeleton'
import { Colors, tint } from '../../theme/colors'
import { typography, spacing, radius, clayShadow } from '../../theme/claymorphism'
import { formatCurrency } from '../../utils'
import { orderService } from '../../services'
import { notifyError } from '../../utils/errorMessage'
import type { CompletedDelivery } from '../../services/orderService'
import { useBottomSpace } from '../../hooks/useBottomSpace'

type Periodo = 'HOY' | 'SEMANA' | 'MES' | 'TODO'
const PERIODOS: { id: Periodo; label: string }[] = [
  { id: 'HOY', label: 'Hoy' },
  { id: 'SEMANA', label: '7 días' },
  { id: 'MES', label: 'Este mes' },
  { id: 'TODO', label: 'Todo' },
]

const DIA = 86400000
const inicioDelDia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

/** Desde cuándo cuenta cada período, en hora del teléfono (Lima). */
function desde(p: Periodo, ahora: Date): number {
  if (p === 'HOY') return inicioDelDia(ahora)
  if (p === 'SEMANA') return inicioDelDia(ahora) - 6 * DIA
  if (p === 'MES') return new Date(ahora.getFullYear(), ahora.getMonth(), 1).getTime()
  return 0
}

/**
 * Ganancias del repartidor (rediseño 2026-11-12).
 *
 * Antes eran dos números de todo el historial. Ahora: el período que elija,
 * cuánto ganó por día en la última semana y sus últimas entregas. Todo sale de
 * `GET /orders/driver/earnings` (las entregas confirmadas, con su tarifa); los
 * cortes se hacen acá, en la hora del teléfono.
 */
export const EarningsScreen = () => {
  const bottomSpace = useBottomSpace()
  const navigation = useNavigation<any>()
  const [entregas, setEntregas] = useState<CompletedDelivery[] | null>(null)
  const [refrescando, setRefrescando] = useState(false)
  const [periodo, setPeriodo] = useState<Periodo>('SEMANA')

  const cargar = useCallback(async () => {
    try {
      setEntregas(await orderService.getDriverEarnings())
    } catch (err) {
      // Sin esto, un fallo de red se veía igual que "todavía no ganaste nada".
      notifyError(err, 'No pudimos cargar tus ganancias')
      setEntregas((prev) => prev ?? [])
    }
  }, [])

  // Al entrar se relee: las entregas se cierran en otra pantalla.
  useFocusEffect(useCallback(() => { void cargar() }, [cargar]))

  const refrescar = async () => {
    setRefrescando(true)
    await cargar()
    setRefrescando(false)
  }

  const ahora = new Date()
  const resumen = useMemo(() => {
    const lista = entregas ?? []
    const corte = desde(periodo, ahora)
    const enPeriodo = lista.filter((e) => new Date(e.date).getTime() >= corte)
    const total = enPeriodo.reduce((s, e) => s + e.earnings, 0)
    // Últimos 7 días, de más viejo a hoy.
    const hoy = inicioDelDia(ahora)
    const dias = Array.from({ length: 7 }, (_, i) => {
      const inicio = hoy - (6 - i) * DIA
      const delDia = lista.filter((e) => {
        const t = new Date(e.date).getTime()
        return t >= inicio && t < inicio + DIA
      })
      return {
        etiqueta: i === 6 ? 'Hoy' : new Date(inicio).toLocaleDateString('es-PE', { weekday: 'short' }).replace('.', ''),
        total: delDia.reduce((s, e) => s + e.earnings, 0),
      }
    })
    return { total, cantidad: enPeriodo.length, promedio: enPeriodo.length ? total / enPeriodo.length : 0, dias }
    // `ahora` cambia en cada render; el día solo importa al recargar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entregas, periodo])

  if (entregas === null) {
    return (
      <View style={styles.pantalla}>
        <AppHeader title="Ganancias" />
        <GananciasSkeleton />
      </View>
    )
  }

  const maxDia = Math.max(1, ...resumen.dias.map((d) => d.total))
  const ultimas = entregas.slice(0, 5)

  return (
    <View style={styles.pantalla}>
      <AppHeader title="Ganancias" />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: bottomSpace.scroll }]}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refrescando} onRefresh={refrescar} tintColor={Colors.primary} />}
      >
        <View style={styles.periodos} accessibilityRole="tablist">
          {PERIODOS.map((p) => {
            const activo = p.id === periodo
            return (
              <TouchableOpacity
                key={p.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: activo }}
                onPress={() => setPeriodo(p.id)}
                style={[styles.periodo, activo && styles.periodoActivo]}
              >
                <Text style={[styles.periodoTexto, activo && styles.periodoTextoActivo]}>{p.label}</Text>
              </TouchableOpacity>
            )
          })}
        </View>

        <View style={[styles.card, clayShadow]}>
          <Text style={styles.etiqueta}>Ganaste</Text>
          <Text style={styles.total}>{formatCurrency(resumen.total)}</Text>
          <View style={styles.cifras}>
            <Cifra valor={String(resumen.cantidad)} etiqueta={resumen.cantidad === 1 ? 'Entrega' : 'Entregas'} />
            <Cifra valor={resumen.cantidad ? formatCurrency(resumen.promedio) : '—'} etiqueta="Por entrega" />
          </View>
        </View>

        <View style={[styles.card, clayShadow]}>
          <Text style={styles.seccion}>Últimos 7 días</Text>
          <View style={styles.grafico}>
            {resumen.dias.map((d, i) => (
              <View key={i} style={styles.columna} accessibilityLabel={`${d.etiqueta}: ${formatCurrency(d.total)}`}>
                <Text style={styles.columnaValor} numberOfLines={1}>{d.total > 0 ? (Number.isInteger(d.total) ? d.total : d.total.toFixed(1)) : ''}</Text>
                <View style={styles.columnaRiel}>
                  <View
                    style={[
                      styles.columnaBarra,
                      { height: `${Math.max(d.total > 0 ? 6 : 0, (d.total / maxDia) * 100)}%` },
                      i === 6 && { backgroundColor: Colors.primary },
                    ]}
                  />
                </View>
                <Text style={[styles.columnaDia, i === 6 && styles.columnaHoy]}>{d.etiqueta}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={[styles.card, styles.aviso, clayShadow]}>
          <Ionicons name="cash" size={20} color={Colors.success} />
          <Text style={styles.avisoTexto}>
            La tarifa la cobras tú, en la puerta. Acá ves lo que ya entregaste y se confirmó.
          </Text>
        </View>

        <View style={[styles.card, clayShadow]}>
          <View style={styles.seccionFila}>
            <Text style={[styles.seccion, styles.flex]}>Últimas entregas</Text>
            {entregas.length > 0 ? (
              <TouchableOpacity accessibilityRole="link" hitSlop={10} onPress={() => navigation.navigate('History')}>
                <Text style={styles.verTodo}>Ver historial</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          {ultimas.length === 0 ? (
            <View style={styles.vacio}>
              <Ionicons name="bicycle" size={36} color={Colors.textDisabled} />
              <Text style={styles.vacioTitulo}>Todavía no hay entregas</Text>
              <Text style={styles.sub}>Cuando termines tu primer mandado, aparece acá.</Text>
            </View>
          ) : (
            ultimas.map((e, i) => {
              const comida = e.orderKind === 'MERCHANT'
              return (
                <View key={e.id}>
                  {i > 0 ? <View style={styles.divisor} /> : null}
                  <View style={styles.fila}>
                    <View style={[styles.filaIcono, { backgroundColor: tint(comida ? Colors.primary : Colors.success, 0.14) }]}>
                      <Ionicons name={comida ? 'storefront' : 'cube'} size={16} color={comida ? Colors.primaryText : Colors.successText} />
                    </View>
                    <View style={styles.flex}>
                      <Text style={styles.filaTitulo} numberOfLines={1}>
                        {comida ? `Pedido de ${e.merchantName ?? 'comercio'}` : e.description || 'Mandado'}
                      </Text>
                      <Text style={styles.sub}>
                        {new Date(e.date).toLocaleString('es-PE', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                      </Text>
                    </View>
                    <Text style={styles.filaMonto}>{formatCurrency(e.earnings)}</Text>
                  </View>
                </View>
              )
            })
          )}
        </View>
      </ScrollView>
    </View>
  )
}

const Cifra = ({ valor, etiqueta }: { valor: string; etiqueta: string }) => (
  <View style={styles.cifra}>
    <Text style={styles.cifraValor}>{valor}</Text>
    <Text style={styles.cifraEtiqueta}>{etiqueta}</Text>
  </View>
)

/** Copia los selectores, la tarjeta del total y el gráfico. */
const GananciasSkeleton = () => (
  <Skeleton label="Cargando ganancias" style={styles.scroll}>
    <Bone height={40} radius={radius.full} />
    <View style={styles.card}>
      <Bone width={70} height={12} />
      <Bone width={150} height={34} style={{ marginTop: 8 }} />
      <View style={styles.cifras}>
        <Bone height={56} radius={radius.md} style={styles.flex} />
        <Bone height={56} radius={radius.md} style={styles.flex} />
      </View>
    </View>
    <View style={styles.card}>
      <Bone width={110} height={14} />
      <View style={[styles.grafico, { alignItems: 'flex-end' }]}>
        {[40, 70, 30, 90, 55, 20, 65].map((h, i) => <Bone key={i} width={22} height={h} radius={6} />)}
      </View>
    </View>
    <View style={styles.card}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={[styles.fila, { marginTop: i ? 14 : 0 }]}>
          <BoneCircle size={34} />
          <View style={[styles.flex, { gap: 6 }]}>
            <Bone width="55%" height={12} />
            <Bone width="30%" height={10} />
          </View>
          <Bone width={50} height={14} />
        </View>
      ))}
    </View>
  </Skeleton>
)

const styles = StyleSheet.create({
  pantalla: { flex: 1, backgroundColor: Colors.background },
  flex: { flex: 1 },
  scroll: { padding: spacing.md, gap: 12 },
  card: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: spacing.md },
  periodos: {
    flexDirection: 'row',
    backgroundColor: Colors.surface,
    borderRadius: radius.full,
    padding: 4,
    ...clayShadow,
  },
  periodo: { flex: 1, minHeight: 36, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  periodoActivo: { backgroundColor: Colors.primary },
  periodoTexto: { ...typography.caption, fontFamily: 'NunitoSans_700Bold', color: Colors.textSecondary },
  periodoTextoActivo: { color: Colors.white },
  etiqueta: { ...typography.caption, color: Colors.textSecondary },
  total: { ...typography.metric, fontSize: 36, lineHeight: 44, color: Colors.textPrimary, marginTop: 2 },
  cifras: { flexDirection: 'row', gap: 8, marginTop: 14 },
  cifra: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: radius.md, backgroundColor: Colors.background },
  cifraValor: { ...typography.bodyBold, fontFamily: 'NunitoSans_800ExtraBold', fontSize: 17, color: Colors.textPrimary },
  cifraEtiqueta: { ...typography.small, color: Colors.textSecondary, marginTop: 2 },
  seccion: { ...typography.bodyBold, color: Colors.textPrimary, marginBottom: 12 },
  seccionFila: { flexDirection: 'row', alignItems: 'center' },
  verTodo: { ...typography.caption, fontFamily: 'NunitoSans_700Bold', color: Colors.primaryText, marginBottom: 12 },
  grafico: { flexDirection: 'row', justifyContent: 'space-between', gap: 6, height: 150, marginTop: 4 },
  columna: { flex: 1, alignItems: 'center' },
  columnaValor: { ...typography.small, fontSize: 10, color: Colors.textSecondary, height: 14 },
  columnaRiel: { flex: 1, width: '70%', justifyContent: 'flex-end', marginVertical: 4 },
  columnaBarra: { width: '100%', borderRadius: 6, backgroundColor: tint(Colors.primary, 0.35) },
  columnaDia: { ...typography.small, fontSize: 11, color: Colors.textSecondary, textTransform: 'capitalize' },
  columnaHoy: { fontFamily: 'NunitoSans_800ExtraBold', color: Colors.primaryText },
  aviso: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avisoTexto: { ...typography.caption, color: Colors.textPrimary, flex: 1 },
  divisor: { height: 1, backgroundColor: Colors.border, marginVertical: 12 },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  filaIcono: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  filaTitulo: { ...typography.caption, fontFamily: 'NunitoSans_700Bold', color: Colors.textPrimary },
  filaMonto: { ...typography.bodyBold, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.successText },
  sub: { ...typography.small, color: Colors.textSecondary, marginTop: 2 },
  vacio: { alignItems: 'center', paddingVertical: 16, gap: 4 },
  vacioTitulo: { ...typography.bodyBold, color: Colors.textPrimary, marginTop: 6 },
})
