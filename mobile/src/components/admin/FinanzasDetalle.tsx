import React from 'react'
import { View, Text, Modal, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { adminService } from '../../services'
import { notifyError } from '../../utils/errorMessage'
import {
  soles,
  diaCorto,
  ETIQUETA_ALERTA_REPARTIDOR,
  ETIQUETA_ALERTA_COMERCIO,
  ETIQUETA_METODO,
} from '../../utils/finanzas'
import { Colors, legible } from '../../theme/colors'
import { typography, radius } from '../../theme/claymorphism'
import type { PeriodoFinanzas, DetalleRepartidor, DetalleComercio } from '../../types/adminFinance'

/**
 * El detalle de un repartidor o de un comercio en la pestaña Finanzas (ciclo 86).
 *
 * Se pide al abrir, con el mismo período que la lista: el detalle trae las
 * entregas una por una y no vale la pena bajarlas para todos.
 */

// ── Piezas ──

export const Dato = ({ valor, etiqueta, color }: { valor: string; etiqueta: string; color?: string }) => (
  <View style={styles.dato}>
    <Text style={[styles.datoValor, color ? { color: legible(color) } : null]} numberOfLines={1} adjustsFontSizeToFit>
      {valor}
    </Text>
    <Text style={styles.datoEtiqueta}>{etiqueta}</Text>
  </View>
)

export const Alertas = ({ lista, etiquetas }: { lista: string[]; etiquetas: Record<string, string> }) =>
  lista.length ? (
    <View style={styles.alertas}>
      {lista.map((a) => (
        <Text key={a} style={styles.alerta}>
          {etiquetas[a] ?? a}
        </Text>
      ))}
    </View>
  ) : null

/** Barras por día. `View` con ancho proporcional: no hace falta una librería. */
export const BarrasPorDia = ({ dias }: { dias: { fecha: string; valor: number; texto: string }[] }) => {
  const max = Math.max(1, ...dias.map((d) => d.valor))
  return (
    <View style={styles.barras}>
      {dias.map((d) => (
        <View key={d.fecha} style={styles.barraFila}>
          <Text style={styles.barraDia}>{diaCorto(d.fecha)}</Text>
          <View style={styles.barraFondo}>
            <View style={[styles.barra, { width: `${(d.valor / max) * 100}%` }]} />
          </View>
          <Text style={styles.barraTexto}>{d.texto}</Text>
        </View>
      ))}
    </View>
  )
}

function Hoja({
  visible,
  titulo,
  subtitulo,
  onClose,
  children,
}: {
  visible: boolean
  titulo: string
  subtitulo?: string
  onClose: () => void
  children: React.ReactNode
}) {
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.modal, { paddingTop: insets.top + 16 }]}>
        <View style={styles.cabecera}>
          <View style={{ flex: 1 }}>
            <Text style={styles.titulo} numberOfLines={1}>
              {titulo}
            </Text>
            {subtitulo ? <Text style={styles.subtitulo}>{subtitulo}</Text> : null}
          </View>
          <TouchableOpacity hitSlop={8} accessibilityRole="button" onPress={onClose} style={styles.cerrar} accessibilityLabel="Cerrar">
            <Ionicons name="close" size={22} color={Colors.textPrimary} />
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={[styles.contenido, { paddingBottom: insets.bottom + 32 }]}>
          {children}
        </ScrollView>
      </View>
    </Modal>
  )
}

function useDetalle<T>(id: string | null, cargar: (id: string) => Promise<T>, error: string) {
  const [dato, setDato] = React.useState<T | null>(null)
  React.useEffect(() => {
    setDato(null)
    if (!id) return
    let vivo = true
    cargar(id)
      .then((d) => vivo && setDato(d))
      .catch((err) => notifyError(err, error))
    return () => {
      vivo = false
    }
    // `cargar` cambia con el período, que es lo único que debe volver a pedir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, cargar])
  return dato
}

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// ── Repartidor ──

export function DetalleRepartidorModal({
  driverId,
  nombre,
  periodo,
  onClose,
}: {
  driverId: string | null
  nombre: string
  periodo: PeriodoFinanzas
  onClose: () => void
}) {
  const cargar = React.useCallback((id: string) => adminService.financeDriver(id, periodo), [periodo])
  const d = useDetalle<DetalleRepartidor>(driverId, cargar, 'No se pudo cargar el repartidor')

  return (
    <Hoja visible={driverId !== null} titulo={nombre} subtitulo={`${periodo.from} a ${periodo.to}`} onClose={onClose}>
      {!d ? (
        <ActivityIndicator color={Colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <>
          <Alertas lista={d.alertas} etiquetas={ETIQUETA_ALERTA_REPARTIDOR} />
          <View style={styles.fila}>
            <Dato valor={soles(d.ganado)} etiqueta="ganado" color={Colors.success} />
            <Dato valor={soles(d.turnoPagado)} etiqueta="turno pagado" />
            <Dato valor={soles(d.neto)} etiqueta="neto" color={d.neto < 0 ? Colors.error : Colors.textPrimary} />
          </View>
          <View style={styles.fila}>
            <Dato valor={String(d.entregas)} etiqueta="entregas" />
            <Dato valor={soles(d.promedioPorEntrega)} etiqueta="por entrega" />
            <Dato valor={`${d.km} km`} etiqueta="recorridos" />
          </View>
          <View style={styles.fila}>
            <Dato valor={String(d.diasActivos)} etiqueta="días activos" />
            <Dato valor={String(d.abandonos)} etiqueta="abandonos" color={d.abandonos ? Colors.warning : undefined} />
            <Dato valor={d.calificacion != null ? `★ ${d.calificacion}` : '—'} etiqueta={`${d.resenas} reseñas`} />
          </View>
          <Text style={styles.nota}>
            Mandados: {d.mandados.entregas} ({soles(d.mandados.ganado)}) · Comida: {d.courier.entregas} (
            {soles(d.courier.ganado)}). Lo ganado es la tarifa aceptada: se cobra en la puerta, la app no lo
            ve pasar.
          </Text>

          {d.porDia.length > 0 && (
            <>
              <Text style={styles.seccion}>Por día</Text>
              <BarrasPorDia dias={d.porDia.map((x) => ({ fecha: x.fecha, valor: x.ganado, texto: soles(x.ganado) }))} />
            </>
          )}

          <Text style={styles.seccion}>Entregas</Text>
          {d.entregasDetalle.length === 0 && <Text style={styles.vacio}>Ninguna en este período.</Text>}
          {d.entregasDetalle.map((e) => (
            <View key={e.orderId} style={styles.item}>
              <View style={styles.itemCabecera}>
                <Text style={styles.itemTitulo} numberOfLines={1}>
                  {e.tipo === 'MERCHANT' ? e.comercio ?? 'Comida' : e.descripcion ?? 'Mandado'}
                </Text>
                <Text style={styles.itemMonto}>{soles(e.tarifa)}</Text>
              </View>
              <Text style={styles.itemMeta}>
                {fechaHora(e.fecha)}
                {e.km ? ` · ${e.km} km` : ''}
                {e.publicada != null && e.publicada !== e.tarifa ? ` · publicada ${soles(e.publicada)}` : ''}
                {e.relevo ? ' · relevo' : ''}
                {e.estado === 'DELIVERED' ? ' · sin confirmar' : ''}
              </Text>
            </View>
          ))}

          {d.turnos.length > 0 && (
            <>
              <Text style={styles.seccion}>Turnos comprados</Text>
              {d.turnos.map((t) => (
                <View key={t.id} style={styles.item}>
                  <View style={styles.itemCabecera}>
                    <Text style={styles.itemTitulo}>{t.tipo}</Text>
                    <Text style={styles.itemMonto}>{soles(t.pagado)}</Text>
                  </View>
                  <Text style={styles.itemMeta}>
                    {t.estado} · del {fechaHora(t.desde)} al {fechaHora(t.hasta)}
                  </Text>
                </View>
              ))}
            </>
          )}
        </>
      )}
    </Hoja>
  )
}

// ── Comercio ──

export function DetalleComercioModal({
  merchantId,
  nombre,
  periodo,
  onClose,
}: {
  merchantId: string | null
  nombre: string
  periodo: PeriodoFinanzas
  onClose: () => void
}) {
  const cargar = React.useCallback((id: string) => adminService.financeMerchant(id, periodo), [periodo])
  const d = useDetalle<DetalleComercio>(merchantId, cargar, 'No se pudo cargar el comercio')

  return (
    <Hoja visible={merchantId !== null} titulo={nombre} subtitulo={`${periodo.from} a ${periodo.to}`} onClose={onClose}>
      {!d ? (
        <ActivityIndicator color={Colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <>
          <Alertas lista={d.alertas} etiquetas={ETIQUETA_ALERTA_COMERCIO} />
          <View style={styles.fila}>
            <Dato valor={soles(d.cobrado)} etiqueta="cobrado" />
            <Dato valor={soles(d.neto)} etiqueta="neto del local" color={Colors.success} />
            <Dato valor={soles(d.ticketPromedio)} etiqueta="ticket" />
          </View>
          <View style={styles.fila}>
            <Dato valor={String(d.pedidos)} etiqueta="pedidos" />
            <Dato valor={String(d.pagados)} etiqueta="pagados" />
            <Dato valor={soles(d.descuentos)} etiqueta="descuentos" />
          </View>
          <View style={styles.fila}>
            <Dato valor={soles(d.reembolsos.comercio)} etiqueta="devolvió el local" color={Colors.warning} />
            <Dato valor={soles(d.reembolsos.plataforma)} etiqueta="absorbió Mandaditos" />
            <Dato valor={soles(d.tarifasGeneradas)} etiqueta="para repartidores" />
          </View>
          <Text style={styles.nota}>
            {d.prepReal != null
              ? `Cocina: promete ${d.prepPrometida} min y tarda ${d.prepReal} min; ${d.pctTarde}% de los pedidos estuvieron listos tarde.`
              : 'Sin pedidos listos en este período para medir la cocina.'}
            {d.calificacion != null ? ` Calificación ★ ${d.calificacion}.` : ''}
          </Text>

          {d.porMetodo.length > 0 && (
            <>
              <Text style={styles.seccion}>Cómo le pagaron</Text>
              {d.porMetodo.map((m) => (
                <View key={m.metodo} style={styles.itemCabecera}>
                  <Text style={styles.itemTitulo}>
                    {ETIQUETA_METODO[m.metodo] ?? m.metodo} · {m.pedidos}
                  </Text>
                  <Text style={styles.itemMonto}>{soles(m.monto)}</Text>
                </View>
              ))}
            </>
          )}

          {d.porDia.length > 0 && (
            <>
              <Text style={styles.seccion}>Por día</Text>
              <BarrasPorDia dias={d.porDia.map((x) => ({ fecha: x.fecha, valor: x.cobrado, texto: soles(x.cobrado) }))} />
            </>
          )}

          <Text style={styles.seccion}>Lo más vendido</Text>
          {d.productos.length === 0 && <Text style={styles.vacio}>Sin ventas en este período.</Text>}
          {d.productos.map((p) => (
            <View key={p.nombre} style={styles.itemCabecera}>
              <Text style={styles.itemTitulo} numberOfLines={1}>
                {p.cantidad} × {p.nombre}
              </Text>
              <Text style={styles.itemMonto}>{soles(p.importe)}</Text>
            </View>
          ))}

          {d.cancelados.length > 0 && (
            <>
              <Text style={styles.seccion}>Cancelados</Text>
              {d.cancelados.map((c) => (
                <View key={c.motivo} style={styles.itemCabecera}>
                  <Text style={styles.itemTitulo}>{c.motivo}</Text>
                  <Text style={styles.itemMonto}>{c.total}</Text>
                </View>
              ))}
            </>
          )}

          {d.reembolsosDetalle.length > 0 && (
            <>
              <Text style={styles.seccion}>Reembolsos</Text>
              {d.reembolsosDetalle.map((r) => (
                <View key={r.id} style={styles.item}>
                  <View style={styles.itemCabecera}>
                    <Text style={styles.itemTitulo}>
                      {r.tipo} · {r.motivo}
                    </Text>
                    <Text style={[styles.itemMonto, r.estado === 'FAILED' && { color: Colors.errorText }]}>
                      {soles(r.monto)}
                    </Text>
                  </View>
                  <Text style={styles.itemMeta}>
                    {fechaHora(r.fecha)} · {r.estado} · lo absorbe {r.absorbe === 'MERCHANT' ? 'el local' : 'Mandaditos'}
                  </Text>
                </View>
              ))}
            </>
          )}
        </>
      )}
    </Hoja>
  )
}

const styles = StyleSheet.create({
  modal: { flex: 1, backgroundColor: Colors.background, paddingHorizontal: 20 },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  titulo: { ...typography.headline, color: Colors.textPrimary },
  subtitulo: { ...typography.small, color: Colors.textSecondary },
  cerrar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
  },
  contenido: { gap: 10 },
  fila: { flexDirection: 'row', gap: 10 },
  dato: { flex: 1, backgroundColor: Colors.surface, borderRadius: radius.lg, padding: 12, gap: 2 },
  datoValor: { ...typography.bodyBold, color: Colors.textPrimary },
  datoEtiqueta: { ...typography.small, color: Colors.textSecondary },
  alertas: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  alerta: {
    ...typography.small,
    color: Colors.warningText,
    backgroundColor: Colors.warningBg,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    overflow: 'hidden',
  },
  nota: { ...typography.small, color: Colors.textSecondary },
  seccion: { ...typography.bodyBold, color: Colors.textSecondary, marginTop: 8 },
  vacio: { ...typography.small, color: Colors.textSecondary },
  item: { backgroundColor: Colors.surface, borderRadius: radius.md, padding: 12, gap: 4 },
  itemCabecera: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  itemTitulo: { ...typography.caption, color: Colors.textPrimary, flex: 1 },
  itemMonto: { ...typography.bodyBold, color: Colors.textPrimary },
  itemMeta: { ...typography.small, color: Colors.textSecondary },
  barras: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: 12, gap: 6 },
  barraFila: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  barraDia: { ...typography.small, color: Colors.textSecondary, width: 40 },
  barraFondo: { flex: 1, height: 8, borderRadius: 4, backgroundColor: Colors.background, overflow: 'hidden' },
  barra: { height: 8, borderRadius: 4, backgroundColor: Colors.primary },
  barraTexto: { ...typography.small, color: Colors.textPrimary, width: 74, textAlign: 'right' },
})
