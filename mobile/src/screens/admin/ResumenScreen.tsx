import React from 'react'
import { View, Text, ScrollView, RefreshControl, StyleSheet, TouchableOpacity } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from '@react-navigation/native'
import { adminService } from '../../services'
import { notifyError } from '../../utils/errorMessage'
import { EmptyState } from '../../components/EmptyState'
import { AppHeader } from '../../components/AppHeader'
import { Colors, legible } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'
import type { ResumenDiario, DemandaPerdida } from '../../types/admin'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { CanceladosDelDia } from '../../components/admin/CanceladosDelDia'

/**
 * Cómo va el negocio (ciclo 39).
 *
 * Dos preguntas y en este orden: qué pasó hoy, y dónde estamos perdiendo
 * trabajo. La segunda es la que decide contratar, y por eso no está escondida
 * detrás de un menú — el DW lleva desde el ciclo 38 calculándola.
 */

const Tarjeta = ({
  icono,
  valor,
  etiqueta,
  color = Colors.textPrimary,
  onPress,
}: {
  icono: keyof typeof Ionicons.glyphMap
  valor: string
  etiqueta: string
  color?: string
  /** Con `onPress` la tarjeta abre su desglose y lo indica con una flecha. */
  onPress?: () => void
}) => {
  const contenido = (
    <>
      <View style={styles.tarjetaArriba}>
        <Ionicons name={icono} size={20} color={color} />
        {onPress ? <Ionicons name="chevron-forward" size={16} color={Colors.textSecondary} /> : null}
      </View>
      <Text style={[styles.tarjetaValor, { color: legible(color) }]}>{valor}</Text>
      <Text style={styles.tarjetaEtiqueta}>{etiqueta}</Text>
    </>
  )
  return onPress ? (
    <TouchableOpacity
      style={styles.tarjeta}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${valor} ${etiqueta}. Ver el detalle`}
    >
      {contenido}
    </TouchableOpacity>
  ) : (
    <View style={styles.tarjeta}>{contenido}</View>
  )
}

export const ResumenScreen = () => {
  const bottomSpace = useBottomSpace()
  const [dias, setDias] = React.useState<ResumenDiario[]>([])
  const [perdida, setPerdida] = React.useState<DemandaPerdida[]>([])
  const [cargando, setCargando] = React.useState(false)
  const [diaCancelados, setDiaCancelados] = React.useState<string | null>(null)

  const cargar = React.useCallback(async () => {
    setCargando(true)
    try {
      const [d, p] = await Promise.all([
        adminService.resumenDiario(),
        adminService.demandaPerdida(),
      ])
      setDias(d)
      setPerdida(p)
    } catch (err) {
      notifyError(err, 'No se pudieron cargar las métricas')
    } finally {
      setCargando(false)
    }
  }, [])

  useFocusEffect(
    React.useCallback(() => {
      cargar()
    }, [cargar]),
  )

  const hoy = dias[0]

  // Las horas donde más se pierde, sumando los últimos días. Con siete
  // repartidores un solo día no dice nada: un martes flojo parece un patrón.
  const porHora = React.useMemo(() => {
    const mapa = new Map<number, { publicados: number; perdidos: number }>()
    for (const f of perdida) {
      const actual = mapa.get(f.hora) ?? { publicados: 0, perdidos: 0 }
      mapa.set(f.hora, {
        publicados: actual.publicados + f.publicados,
        perdidos: actual.perdidos + f.perdidos,
      })
    }
    return [...mapa.entries()]
      .filter(([, v]) => v.perdidos > 0)
      .sort((a, b) => b[1].perdidos - a[1].perdidos)
      .slice(0, 5)
  }, [perdida])

  const totalPerdidos = perdida.reduce((n, f) => n + f.perdidos, 0)
  const totalPublicados = perdida.reduce((n, f) => n + f.publicados, 0)

  return (
    <View style={styles.pantalla}>
      <AppHeader title="Resumen" />
      <ScrollView
        style={styles.container}
        contentContainerStyle={[styles.contenido, { paddingBottom: bottomSpace.scroll }]}
        refreshControl={<RefreshControl refreshing={cargando} onRefresh={cargar} tintColor={Colors.primary} />}
      >

      {hoy ? (
        <>
          <Text style={styles.seccion}>{hoy.nombre_dia}, último día con actividad</Text>
          <View style={styles.fila}>
            <Tarjeta icono="cube-outline" valor={String(hoy.total_pedidos)} etiqueta="mandados" />
            <Tarjeta
              icono="checkmark-circle-outline"
              valor={String(hoy.pedidos_completados)}
              etiqueta="completados"
              color={Colors.success}
            />
            <Tarjeta
              icono="close-circle-outline"
              valor={String(hoy.pedidos_cancelados)}
              etiqueta="cancelados"
              color={Colors.error}
              onPress={hoy.pedidos_cancelados > 0 ? () => setDiaCancelados(String(hoy.fecha_completa).slice(0, 10)) : undefined}
            />
          </View>
          {hoy.tasa_exito_porcentaje != null && (
            <Text style={styles.explicacion}>
              Tasa de éxito: {hoy.tasa_exito_porcentaje}%
              {hoy.promedio_tiempo_entrega != null
                ? ` · ${Math.round(hoy.promedio_tiempo_entrega)} min de entrega en promedio`
                : ''}
            </Text>
          )}
        </>
      ) : (
        <EmptyState icon="bar-chart-outline" title="Sin datos todavía" subtitle="Cuando haya mandados aparecerán acá" />
      )}

      {/* Lo que decide contratar. Va con su explicación al lado porque un
          porcentaje suelto no dice qué hacer con él. */}
      <Text style={styles.seccion}>Demanda que no pudimos atender</Text>
      <View style={styles.bloque}>
        <View style={styles.fila}>
          <Tarjeta
            icono="trending-down-outline"
            valor={String(totalPerdidos)}
            etiqueta="mandados perdidos"
            color={totalPerdidos > 0 ? Colors.warning : Colors.textPrimary}
          />
          <Tarjeta
            icono="pie-chart-outline"
            valor={totalPublicados > 0 ? `${Math.round((totalPerdidos / totalPublicados) * 100)}%` : '0%'}
            etiqueta="del total"
          />
        </View>
        <Text style={styles.explicacion}>
          Son mandados que nadie tomó a tiempo. No cuentan los que el cliente canceló por su cuenta:
          esos no dicen nada sobre si falta flota.
        </Text>
      </View>

      {porHora.length > 0 && (
        <>
          <Text style={styles.seccion}>A qué horas se pierden</Text>
          <View style={styles.bloque}>
            {porHora.map(([hora, v]) => (
              <View key={hora} style={styles.horaFila}>
                <Text style={styles.horaTexto}>
                  {String(hora).padStart(2, '0')}:00
                </Text>
                <View style={styles.barraFondo}>
                  <View
                    style={[
                      styles.barra,
                      { width: `${Math.min(100, (v.perdidos / Math.max(1, v.publicados)) * 100)}%` },
                    ]}
                  />
                </View>
                <Text style={styles.horaConteo}>
                  {v.perdidos}/{v.publicados}
                </Text>
              </View>
            ))}
            <Text style={styles.explicacion}>
              Si una hora se repite arriba día tras día, ahí falta un repartidor — a esa hora, no todo
              el día.
            </Text>
          </View>
        </>
      )}
    </ScrollView>
    <CanceladosDelDia
      fecha={diaCancelados}
      titulo={hoy ? `${hoy.nombre_dia}, ${String(hoy.fecha_completa).slice(0, 10)}` : ''}
      onClose={() => setDiaCancelados(null)}
    />
    </View>
  )
}

const styles = StyleSheet.create({
  pantalla: { flex: 1, backgroundColor: Colors.background },
  container: { flex: 1, backgroundColor: Colors.background },
  contenido: { paddingHorizontal: 20, paddingTop: 16, gap: 12 },
  seccion: { ...typography.bodyBold, color: Colors.textSecondary, marginTop: 8 },
  fila: { flexDirection: 'row', gap: 10 },
  tarjeta: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 14,
    gap: 4,
    ...clayShadow,
  },
  tarjetaArriba: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tarjetaValor: { ...typography.headline, color: Colors.textPrimary },
  tarjetaEtiqueta: { ...typography.small, color: Colors.textSecondary },
  bloque: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 14,
    gap: 12,
    ...clayShadow,
  },
  explicacion: { ...typography.small, color: Colors.textSecondary },
  horaFila: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  horaTexto: { ...typography.small, color: Colors.textPrimary, width: 46 },
  barraFondo: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.background,
    overflow: 'hidden',
  },
  barra: { height: 8, borderRadius: 4, backgroundColor: Colors.warning },
  horaConteo: { ...typography.small, color: Colors.textSecondary, width: 44, textAlign: 'right' },
})
