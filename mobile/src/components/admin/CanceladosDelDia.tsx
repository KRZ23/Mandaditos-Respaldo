import React from 'react'
import { View, Text, Modal, ScrollView, TouchableOpacity, StyleSheet } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { adminService } from '../../services'
import { notifyError } from '../../utils/errorMessage'
import { formatCurrency } from '../../utils'
import { RowListSkeleton } from '../skeleton'
import { Colors } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'
import type { CanceladoAdmin, TipoLecturaCancelado } from '../../types/admin'

/**
 * Los cancelados de un día, uno por uno (2026-12-02).
 *
 * Se abre desde la tarjeta "cancelados" del Resumen. Responde lo que antes
 * había que leer de la base a mano: si fue una prueba, un error del cliente o un
 * mandado que nadie atendió. La "lectura" la arma el servidor solo con hechos
 * (llegó o no a la flota, cuántas ofertas, si eligió repartidor, cuánto esperó).
 */

const LECTURA: Record<
  TipoLecturaCancelado,
  {
    etiqueta: string
    icono: keyof typeof Ionicons.glyphMap
    color: string
    fondo: string
  }
> = {
  ANTES_DE_PUBLICAR: {
    etiqueta: 'Prueba o error',
    icono: 'flask-outline',
    color: Colors.infoText,
    fondo: Colors.infoBg,
  },
  CON_OFERTAS: {
    etiqueta: 'Le ofertaron',
    icono: 'pricetags-outline',
    color: Colors.successText,
    fondo: Colors.successBg,
  },
  TRAS_ASIGNAR: {
    etiqueta: 'Canceló con repartidor',
    icono: 'bicycle-outline',
    color: Colors.warningText,
    fondo: Colors.warningBg,
  },
  SIN_RESPUESTA: {
    etiqueta: 'Nadie ofertó',
    icono: 'hourglass-outline',
    color: Colors.errorText,
    fondo: Colors.errorBg,
  },
  SISTEMA: {
    etiqueta: 'Lo cerró el sistema',
    icono: 'cog-outline',
    color: Colors.textSecondary,
    fondo: Colors.chipBg,
  },
}

const ORDEN: TipoLecturaCancelado[] = ['SIN_RESPUESTA', 'CON_OFERTAS', 'TRAS_ASIGNAR', 'ANTES_DE_PUBLICAR', 'SISTEMA']

const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-PE', {
    hour: '2-digit',
    minute: '2-digit',
  })
const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })

const duracion = (s: number | null) => {
  if (s == null) return '—'
  if (s < 60) return `${Math.round(s)} s`
  const min = Math.round(s / 60)
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`
}

/** "hace 4 min" entre el registro y el pedido: lo que dice si la cuenta es nueva. */
const antiguedad = (registro: string | null, pedido: string) => {
  if (!registro) return null
  const min = Math.max(0, (Date.parse(pedido) - Date.parse(registro)) / 60000)
  if (min < 60) return `se registró ${Math.round(min)} min antes`
  if (min < 48 * 60) return `se registró ${Math.round(min / 60)} h antes`
  return `cliente desde ${new Date(registro).toLocaleDateString('es-PE', { day: 'numeric', month: 'short' })}`
}

const Linea = ({ icono, texto }: { icono: keyof typeof Ionicons.glyphMap; texto: string }) => (
  <View style={styles.linea}>
    <Ionicons name={icono} size={14} color={Colors.textSecondary} />
    <Text style={styles.lineaTexto}>{texto}</Text>
  </View>
)

const Tarjeta = ({ c }: { c: CanceladoAdmin }) => {
  const l = LECTURA[c.lectura.tipo] ?? LECTURA.SISTEMA
  const registro = antiguedad(c.cliente.registradoEn, c.creadoEn)
  const sistema = c.lectura.tipo === 'SISTEMA'
  return (
    <View style={styles.tarjeta}>
      <View style={styles.cabeceraTarjeta}>
        <Text style={styles.horaTexto}>{hora(c.creadoEn)}</Text>
        <View style={[styles.chip, { backgroundColor: l.fondo }]}>
          <Ionicons name={l.icono} size={13} color={l.color} />
          <Text style={[styles.chipTexto, { color: l.color }]}>{l.etiqueta}</Text>
        </View>
        <Text style={styles.monto}>{formatCurrency(c.tarifa)}</Text>
      </View>

      <Text style={styles.descripcion} numberOfLines={2}>
        {c.descripcion || (c.tipoPedido === 'MERCHANT' ? 'Pedido de comercio' : 'Mandado')}
      </Text>
      <Text style={styles.lectura}>{c.lectura.texto}</Text>

      {c.notas ? (
        <View style={styles.notas}>
          <Ionicons name="chatbox-ellipses-outline" size={14} color={Colors.textPrimary} />
          <Text style={styles.notasTexto}>“{c.notas}”</Text>
        </View>
      ) : null}

      <View style={styles.datos}>
        <Linea
          icono="person-outline"
          texto={[c.cliente.nombre ?? 'Cliente', c.cliente.cuentaNueva ? 'cuenta nueva' : null, registro]
            .filter(Boolean)
            .join(' · ')}
        />
        <Linea
          icono="stats-chart-outline"
          texto={`${c.cliente.completados} completados · ${c.cliente.cancelados} cancelados en total`}
        />
        <Linea
          icono="time-outline"
          texto={`Esperó ${duracion(c.segundosEspera)}${
            c.canceladoEn ? ` · ${sistema ? 'se cerró' : 'canceló'} a las ${hora(c.canceladoEn)}` : ''
          }`}
        />
        <Linea
          icono="pricetags-outline"
          texto={
            c.ofertas > 0
              ? `${c.ofertas === 1 ? '1 oferta' : `${c.ofertas} ofertas`}${
                  c.segundosPrimeraOferta != null ? ` · la primera a los ${duracion(c.segundosPrimeraOferta)}` : ''
                }`
              : c.anunciado
                ? 'Sin ofertas'
                : 'No llegó a los repartidores'
          }
        />
        {c.repartidor ? <Linea icono="bicycle-outline" texto={`Repartidor elegido: ${c.repartidor}`} /> : null}
        {c.recojo || c.entrega ? (
          <Linea
            icono="navigate-outline"
            texto={`${c.recojo ?? '—'} → ${c.entrega ?? '—'}${c.km != null ? ` (${c.km.toFixed(1)} km)` : ''}`}
          />
        ) : null}
        {sistema ? null : (
          <Linea
            icono="information-circle-outline"
            texto={`${c.motivo.nombre ?? 'Sin motivo'}${c.canceladoPor ? ` · lo canceló: ${ROL[c.canceladoPor] ?? c.canceladoPor}` : ''}`}
          />
        )}
      </View>
    </View>
  )
}

const ROL: Record<string, string> = {
  CLIENT: 'el cliente',
  DRIVER: 'el repartidor',
  PLATFORM_ADMIN: 'un admin',
  MERCHANT: 'el comercio',
}

export function CanceladosDelDia({
  fecha,
  titulo,
  onClose,
}: {
  /** `fecha_completa` del resumen (AAAA-MM-DD). `null` = cerrado. */
  fecha: string | null
  titulo: string
  onClose: () => void
}) {
  const insets = useSafeAreaInsets()
  const [lista, setLista] = React.useState<CanceladoAdmin[] | null>(null)

  React.useEffect(() => {
    setLista(null)
    if (!fecha) return
    let vivo = true
    adminService
      .cancelados(fecha)
      .then((d) => vivo && setLista(d))
      .catch((err) => {
        notifyError(err, 'No se pudieron cargar los cancelados')
        if (vivo) setLista([])
      })
    return () => {
      vivo = false
    }
  }, [fecha])

  const conteo = React.useMemo(() => {
    const m = new Map<TipoLecturaCancelado, number>()
    for (const c of lista ?? []) m.set(c.lectura.tipo, (m.get(c.lectura.tipo) ?? 0) + 1)
    return ORDEN.filter((t) => m.get(t)).map((t) => [t, m.get(t)!] as const)
  }, [lista])

  const desde = lista && lista.length ? fechaHora(lista[0].creadoEn) : null
  const hasta = lista && lista.length ? fechaHora(lista[lista.length - 1].creadoEn).replace(/\.$/, '') : null

  return (
    <Modal visible={fecha != null} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.modal, { paddingTop: insets.top + 16 }]}>
        <View style={styles.cabecera}>
          <View style={{ flex: 1 }}>
            <Text style={styles.titulo}>Cancelados</Text>
            <Text style={styles.subtitulo}>{titulo}</Text>
          </View>
          <TouchableOpacity
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Cerrar"
            onPress={onClose}
            style={styles.cerrar}
          >
            <Ionicons name="close" size={22} color={Colors.textPrimary} />
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={[styles.contenido, { paddingBottom: insets.bottom + 32 }]}>
          {lista == null ? (
            <RowListSkeleton />
          ) : lista.length === 0 ? (
            <Text style={styles.vacio}>No hubo cancelados ese día.</Text>
          ) : (
            <>
              <View style={styles.resumen}>
                {conteo.map(([t, n]) => (
                  <View key={t} style={[styles.chip, { backgroundColor: LECTURA[t].fondo }]}>
                    <Ionicons name={LECTURA[t].icono} size={13} color={LECTURA[t].color} />
                    <Text style={[styles.chipTexto, { color: LECTURA[t].color }]}>
                      {LECTURA[t].etiqueta}: {n}
                    </Text>
                  </View>
                ))}
              </View>
              {/* El día del resumen se corta en UTC: a las 19:00 de Lima ya es el día siguiente. */}
              {desde && hasta ? (
                <Text style={styles.nota}>
                  Del {desde} al {hasta}. El día del resumen empieza a las 19:00 de la víspera (hora de Lima).
                </Text>
              ) : null}
              {lista.map((c) => (
                <Tarjeta key={c.id} c={c} />
              ))}
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  modal: { flex: 1, backgroundColor: Colors.background, paddingHorizontal: 20 },
  cabecera: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  titulo: { ...typography.headline, color: Colors.textPrimary },
  subtitulo: { ...typography.small, color: Colors.textSecondary },
  cerrar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
  },
  contenido: { gap: 12 },
  vacio: {
    ...typography.caption,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 40,
  },
  nota: { ...typography.small, color: Colors.textSecondary },
  resumen: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  chipTexto: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
  },
  tarjeta: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 14,
    gap: 8,
    ...clayShadow,
  },
  cabeceraTarjeta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  horaTexto: { ...typography.bodyBold, color: Colors.textPrimary },
  monto: {
    ...typography.bodyBold,
    color: Colors.primaryText,
    marginLeft: 'auto',
  },
  descripcion: { ...typography.bodyBold, color: Colors.textPrimary },
  lectura: { ...typography.caption, color: Colors.textPrimary },
  notas: {
    flexDirection: 'row',
    gap: 6,
    backgroundColor: Colors.background,
    borderRadius: radius.md,
    padding: 8,
  },
  notasTexto: {
    ...typography.caption,
    color: Colors.textPrimary,
    flex: 1,
    fontStyle: 'italic',
  },
  datos: { gap: 4 },
  linea: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  lineaTexto: { ...typography.small, color: Colors.textSecondary, flex: 1 },
})
