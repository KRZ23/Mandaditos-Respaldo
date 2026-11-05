import React from 'react'
import {
  View,
  Text,
  ScrollView,
  FlatList,
  TextInput,
  TouchableOpacity,
  RefreshControl,
  StyleSheet,
  Share,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, type NavigationProp } from '@react-navigation/native'
import { adminService } from '../../services'
import { notifyError } from '../../utils/errorMessage'
import { notify } from '../../store/feedbackStore'
import { AppHeader, HeaderButton } from '../../components/AppHeader'
import { FilterChips } from '../../components/admin/FilterChips'
import { EmptyState } from '../../components/EmptyState'
import {
  Dato,
  Alertas,
  BarrasPorDia,
  DetalleRepartidorModal,
  DetalleComercioModal,
} from '../../components/admin/FinanzasDetalle'
import {
  PRESETS,
  periodoDe,
  esFecha,
  soles,
  solesCorto,
  csvRepartidores,
  csvComercios,
  csvGrupos,
  ETIQUETA_ALERTA_REPARTIDOR,
  ETIQUETA_ALERTA_COMERCIO,
  ETIQUETA_METODO,
  type PresetPeriodo,
} from '../../utils/finanzas'
import { Colors, legible } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'
import type { AdminScreensParamList } from '../../types/navigation'
import type {
  PeriodoFinanzas,
  ResumenFinanzas,
  FilaRepartidor,
  FilaComercio,
  FilaGrupo,
  OrdenRepartidores,
  AlertasFinanzas,
} from '../../types/adminFinance'
import { useBottomSpace } from '../../hooks/useBottomSpace'

/**
 * Cuánto ganó cada quien (ciclo 86).
 *
 * Tres bolsillos que no se mezclan: el repartidor (la tarifa, que se cobra en la
 * puerta), el comercio (la comida, que entra a su cuenta) y la plataforma
 * (turnos y comisiones, menos lo que absorbe en reembolsos). Arriba el período,
 * después a quién se mira. Ver `plan/86-finanzas-admin.md`.
 */

type Segmento = 'general' | 'repartidores' | 'comercios'
const SEGMENTOS = [
  { valor: 'general' as Segmento, etiqueta: 'General' },
  { valor: 'repartidores' as Segmento, etiqueta: 'Repartidores' },
  { valor: 'comercios' as Segmento, etiqueta: 'Comercios' },
] as const

const OPCIONES_PERIODO = [
  ...PRESETS,
  { valor: 'otro' as const, etiqueta: 'Otro rango' },
] as const

const ORDENES = [
  { valor: 'ganado' as OrdenRepartidores, etiqueta: 'Más ganado' },
  { valor: 'neto' as OrdenRepartidores, etiqueta: 'Más neto' },
  { valor: 'entregas' as OrdenRepartidores, etiqueta: 'Más entregas' },
  { valor: 'abandonos' as OrdenRepartidores, etiqueta: 'Más abandonos' },
] as const

const VISTAS_COMERCIO = [
  { valor: 'local' as const, etiqueta: 'Por local' },
  { valor: 'grupo' as const, etiqueta: 'Por grupo' },
] as const

/** Cada alerta lleva a la pantalla donde se resuelve. */
const ALERTAS_GENERALES: {
  clave: keyof AlertasFinanzas
  texto: (n: number) => string
  destino: keyof AdminScreensParamList
}[] = [
  { clave: 'reembolsosFallidos', texto: (n) => `${n} reembolso(s) fallido(s)`, destino: 'Reembolsos' },
  { clave: 'reembolsosEnCurso', texto: (n) => `${n} reembolso(s) en curso`, destino: 'Reembolsos' },
  { clave: 'pagosQrSinConfirmar', texto: (n) => `${n} pago(s) QR por confirmar`, destino: 'Comercios' },
  { clave: 'pedidosSinPagar', texto: (n) => `${n} pedido(s) de comida sin pagar`, destino: 'Mandados' },
  { clave: 'comerciosSinCobro', texto: (n) => `${n} comercio(s) sin cobro: no aparecen en Courier`, destino: 'Comercios' },
  { clave: 'custodiasAbiertas', texto: (n) => `${n} encargo(s) esperando relevo`, destino: 'Mandados' },
  { clave: 'documentosPorVencer', texto: (n) => `${n} documento(s) vencen en 7 días`, destino: 'Documentos' },
  { clave: 'entregasSinConfirmar24h', texto: (n) => `${n} entrega(s) sin confirmar hace más de 24 h`, destino: 'Mandados' },
]

export const FinanzasScreen = () => {
  const bottomSpace = useBottomSpace()
  const contenidoStyle = [styles.contenido, { paddingBottom: bottomSpace.scroll }]
  const navigation = useNavigation<NavigationProp<AdminScreensParamList>>()
  const [preset, setPreset] = React.useState<PresetPeriodo | 'otro'>('30d')
  const [rango, setRango] = React.useState({ from: '', to: '' })
  const [periodo, setPeriodo] = React.useState<PeriodoFinanzas>(() => periodoDe('30d'))
  const [segmento, setSegmento] = React.useState<Segmento>('general')
  const [orden, setOrden] = React.useState<OrdenRepartidores>('ganado')
  const [vistaComercio, setVistaComercio] = React.useState<'local' | 'grupo'>('local')

  const [resumen, setResumen] = React.useState<ResumenFinanzas | null>(null)
  const [repartidores, setRepartidores] = React.useState<FilaRepartidor[]>([])
  const [comercios, setComercios] = React.useState<FilaComercio[]>([])
  const [grupos, setGrupos] = React.useState<FilaGrupo[]>([])
  const [cargando, setCargando] = React.useState(false)
  const [fallo, setFallo] = React.useState(false)

  const [repartidorAbierto, setRepartidorAbierto] = React.useState<{ id: string; nombre: string } | null>(null)
  const [comercioAbierto, setComercioAbierto] = React.useState<{ id: string; nombre: string } | null>(null)

  /** Solo se pide lo del segmento visible: cada uno es una consulta pesada. */
  const cargar = React.useCallback(async () => {
    setCargando(true)
    setFallo(false)
    try {
      if (segmento === 'general') setResumen(await adminService.financeSummary(periodo))
      else if (segmento === 'repartidores') setRepartidores((await adminService.financeDrivers(periodo, orden)).filas)
      else if (vistaComercio === 'grupo') setGrupos((await adminService.financeMerchantGroups(periodo)).grupos)
      else setComercios((await adminService.financeMerchants(periodo)).filas)
    } catch (err) {
      setFallo(true)
      notifyError(err, 'No se pudieron cargar las finanzas')
    } finally {
      setCargando(false)
    }
  }, [segmento, periodo, orden, vistaComercio])

  React.useEffect(() => {
    cargar()
  }, [cargar])

  const elegirPreset = (p: PresetPeriodo | 'otro') => {
    setPreset(p)
    if (p !== 'otro') setPeriodo(periodoDe(p))
  }

  const aplicarRango = () => {
    if (!esFecha(rango.from) || !esFecha(rango.to)) {
      notify.warning('Fechas incompletas', 'Escríbelas como AAAA-MM-DD, por ejemplo 2026-10-01.')
      return
    }
    // El servidor valida el resto (orden, máximo de un año) y su mensaje se muestra tal cual.
    setPeriodo({ from: rango.from, to: rango.to })
  }

  const exportar = async () => {
    const texto =
      segmento === 'repartidores'
        ? csvRepartidores(repartidores, periodo)
        : segmento === 'comercios'
          ? vistaComercio === 'grupo'
            ? csvGrupos(grupos, periodo)
            : csvComercios(comercios, periodo)
          : null
    if (!texto) {
      notify.info('Elige Repartidores o Comercios', 'Lo que se exporta es la tabla del segmento visible.')
      return
    }
    try {
      await Share.share({ message: texto, title: `Mandaditos ${segmento} ${periodo.from} a ${periodo.to}` })
    } catch {
      // Cerró el menú de compartir.
    }
  }

  const refresco = <RefreshControl refreshing={cargando} onRefresh={cargar} tintColor={Colors.primary} />

  const cabeceraFiltros = (
    <View style={styles.filtros}>
      <FilterChips opciones={OPCIONES_PERIODO} valor={preset} onChange={elegirPreset} accessibilityLabel="Período" />
      {preset === 'otro' && (
        <View style={styles.rango}>
          <TextInput
            style={styles.fecha}
            value={rango.from}
            onChangeText={(t) => setRango((r) => ({ ...r, from: t.trim() }))}
            placeholder="Desde AAAA-MM-DD"
            placeholderTextColor={Colors.textDisabled}
            keyboardType="numbers-and-punctuation"
            maxLength={10}
          />
          <TextInput
            style={styles.fecha}
            value={rango.to}
            onChangeText={(t) => setRango((r) => ({ ...r, to: t.trim() }))}
            placeholder="Hasta AAAA-MM-DD"
            placeholderTextColor={Colors.textDisabled}
            keyboardType="numbers-and-punctuation"
            maxLength={10}
          />
          <TouchableOpacity accessibilityRole="button" style={styles.aplicar} onPress={aplicarRango} accessibilityLabel="Aplicar rango">
            <Ionicons name="checkmark" size={20} color={Colors.white} />
          </TouchableOpacity>
        </View>
      )}
      <Text style={styles.periodo}>
        Del {periodo.from} al {periodo.to} · hora de Lima
      </Text>
      <FilterChips opciones={SEGMENTOS} valor={segmento} onChange={setSegmento} accessibilityLabel="Qué mirar" />
      {segmento === 'repartidores' && (
        <FilterChips opciones={ORDENES} valor={orden} onChange={setOrden} accessibilityLabel="Ordenar por" />
      )}
      {segmento === 'comercios' && (
        <FilterChips
          opciones={VISTAS_COMERCIO}
          valor={vistaComercio}
          onChange={setVistaComercio}
          accessibilityLabel="Agrupar"
        />
      )}
    </View>
  )

  const vacioOFallo = (icono: 'people-outline' | 'storefront-outline', titulo: string) =>
    fallo ? (
      <EmptyState
        icon="cloud-offline-outline"
        title="No pudimos cargar las finanzas"
        subtitle="Revisa tu conexión e intenta de nuevo"
        buttonLabel="Reintentar"
        onButtonPress={cargar}
      />
    ) : cargando ? null : (
      <EmptyState icon={icono} title={titulo} subtitle="Prueba con otro período" />
    )

  return (
    <View style={styles.pantalla}>
      <AppHeader
        title="Finanzas"
        actions={<HeaderButton icon="share-outline" onPress={exportar} accessibilityLabel="Exportar CSV" />}
      />

      {segmento === 'general' && (
        <ScrollView contentContainerStyle={contenidoStyle} refreshControl={refresco}>
          {cabeceraFiltros}
          {resumen ? (
            <General r={resumen} onAlerta={(destino) => navigation.navigate(destino)} />
          ) : (
            vacioOFallo('people-outline', 'Sin datos')
          )}
        </ScrollView>
      )}

      {segmento === 'repartidores' && (
        <FlatList
          data={repartidores}
          keyExtractor={(f) => f.driverId}
          contentContainerStyle={contenidoStyle}
          refreshControl={refresco}
          ListHeaderComponent={cabeceraFiltros}
          ListEmptyComponent={vacioOFallo('people-outline', 'Sin repartidores')}
          renderItem={({ item }) => (
            <TarjetaRepartidor f={item} onPress={() => setRepartidorAbierto({ id: item.driverId, nombre: item.nombre })} />
          )}
        />
      )}

      {segmento === 'comercios' && vistaComercio === 'local' && (
        <FlatList
          data={comercios}
          keyExtractor={(f) => f.merchantId}
          contentContainerStyle={contenidoStyle}
          refreshControl={refresco}
          ListHeaderComponent={cabeceraFiltros}
          ListEmptyComponent={vacioOFallo('storefront-outline', 'Sin comercios')}
          renderItem={({ item }) => (
            <TarjetaComercio f={item} onPress={() => setComercioAbierto({ id: item.merchantId, nombre: item.nombre })} />
          )}
        />
      )}

      {segmento === 'comercios' && vistaComercio === 'grupo' && (
        <FlatList
          data={grupos}
          keyExtractor={(g) => g.grupoId ?? g.locales[0].merchantId}
          contentContainerStyle={contenidoStyle}
          refreshControl={refresco}
          ListHeaderComponent={cabeceraFiltros}
          ListEmptyComponent={vacioOFallo('storefront-outline', 'Sin comercios')}
          renderItem={({ item }) => (
            <TarjetaGrupo g={item} onLocal={(l) => setComercioAbierto({ id: l.merchantId, nombre: l.nombre })} />
          )}
        />
      )}

      <DetalleRepartidorModal
        driverId={repartidorAbierto?.id ?? null}
        nombre={repartidorAbierto?.nombre ?? ''}
        periodo={periodo}
        onClose={() => setRepartidorAbierto(null)}
      />
      <DetalleComercioModal
        merchantId={comercioAbierto?.id ?? null}
        nombre={comercioAbierto?.nombre ?? ''}
        periodo={periodo}
        onClose={() => setComercioAbierto(null)}
      />
    </View>
  )
}

// ── General ──

function Bolsillo({
  icono,
  titulo,
  monto,
  color,
  children,
}: {
  icono: keyof typeof Ionicons.glyphMap
  titulo: string
  monto: number
  color: string
  children: React.ReactNode
}) {
  return (
    <View style={styles.bloque}>
      <View style={styles.bolsilloCabecera}>
        <Ionicons name={icono} size={20} color={color} />
        <Text style={styles.bolsilloTitulo}>{titulo}</Text>
        <Text style={[styles.bolsilloMonto, { color: legible(color) }]}>{soles(monto)}</Text>
      </View>
      {children}
    </View>
  )
}

const Linea = ({ texto, valor, color }: { texto: string; valor: string; color?: string }) => (
  <View style={styles.linea}>
    <Text style={styles.lineaTexto}>{texto}</Text>
    <Text style={[styles.lineaValor, color ? { color: legible(color) } : null]}>{valor}</Text>
  </View>
)

function General({
  r,
  onAlerta,
}: {
  r: ResumenFinanzas
  onAlerta: (destino: keyof AdminScreensParamList) => void
}) {
  const alertasActivas = ALERTAS_GENERALES.filter((a) => r.alertas[a.clave] > 0)
  const diasConMovimiento = r.porDia.filter((d) => d.tarifas > 0 || d.comida > 0)

  return (
    <>
      {alertasActivas.length > 0 && (
        <View style={styles.franja}>
          <Text style={styles.franjaTitulo}>Para resolver ahora</Text>
          {alertasActivas.map((a) => (
            <TouchableOpacity accessibilityRole="button" key={a.clave} style={styles.franjaFila} onPress={() => onAlerta(a.destino)}>
              <Ionicons name="alert-circle-outline" size={16} color={Colors.warning} />
              <Text style={styles.franjaTexto}>{a.texto(r.alertas[a.clave])}</Text>
              <Ionicons name="chevron-forward" size={16} color={Colors.textSecondary} />
            </TouchableOpacity>
          ))}
        </View>
      )}

      <View style={styles.fila}>
        <Dato valor={solesCorto(r.volumen.total)} etiqueta="movido en total" />
        <Dato valor={String(r.volumen.mandados.pedidos + r.volumen.courier.pedidos)} etiqueta="entregas" />
        <Dato valor={String(r.repartidores.activos)} etiqueta="repartidores activos" />
      </View>

      <Bolsillo icono="bicycle-outline" titulo="Repartidores" monto={r.repartidores.ganado} color={Colors.success}>
        <Linea texto={`Mandados (${r.volumen.mandados.pedidos})`} valor={soles(r.volumen.mandados.tarifas)} />
        <Linea texto={`Comida (${r.volumen.courier.pedidos})`} valor={soles(r.volumen.courier.tarifas)} />
        <Linea texto="Entregas sin confirmar por el cliente" valor={String(r.repartidores.sinConfirmar)} />
        <Linea texto="Kilómetros recorridos" valor={`${r.repartidores.km} km`} />
        <Text style={styles.nota}>
          Es la tarifa aceptada en cada entrega. Se cobra en la puerta: la app no ve pasar ese dinero.
        </Text>
      </Bolsillo>

      <Bolsillo icono="storefront-outline" titulo="Comercios" monto={r.comercios.netoComercios} color={Colors.info}>
        <Linea texto={`Vendido (${r.comercios.pedidosPagados} pedidos)`} valor={soles(r.comercios.vendido)} />
        <Linea texto="Descuentos y promociones" valor={`− ${soles(r.comercios.descuentos)}`} />
        <Linea texto="Cobrado al cliente" valor={soles(r.comercios.cobrado)} />
        <Linea texto="Comisión" valor={soles(r.comercios.comisiones)} />
        <Linea
          texto="Reembolsos que pagó el local"
          valor={`− ${soles(r.comercios.reembolsosComercio)}`}
          color={r.comercios.reembolsosComercio > 0 ? Colors.warning : undefined}
        />
        <Text style={styles.nota}>El neto es lo que le quedó a los locales: entra directo a su cuenta.</Text>
      </Bolsillo>

      <Bolsillo icono="business-outline" titulo="Mandaditos" monto={r.plataforma.neto} color={Colors.primary}>
        <Linea texto={`Turnos vendidos (${r.plataforma.turnosVendidos})`} valor={soles(r.plataforma.turnos)} />
        <Linea texto="Comisiones" valor={soles(r.plataforma.comisiones)} />
        <Linea
          texto="Reembolsos que absorbimos"
          valor={`− ${soles(r.plataforma.reembolsosAbsorbidos)}`}
          color={r.plataforma.reembolsosAbsorbidos > 0 ? Colors.error : undefined}
        />
        {r.plataforma.turnosCancelados > 0 && (
          <Linea texto="Turnos cancelados (no suman)" valor={soles(r.plataforma.turnosCancelados)} />
        )}
      </Bolsillo>

      {r.porMetodo.length > 0 && (
        <>
          <Text style={styles.seccion}>Cómo se pagó la comida</Text>
          <View style={styles.bloque}>
            {r.porMetodo.map((m) => (
              <Linea key={m.metodo} texto={`${ETIQUETA_METODO[m.metodo] ?? m.metodo} (${m.pedidos})`} valor={soles(m.monto)} />
            ))}
          </View>
        </>
      )}

      <Text style={styles.seccion}>Por día</Text>
      {diasConMovimiento.length === 0 ? (
        <Text style={styles.nota}>Sin movimiento en este período.</Text>
      ) : (
        <BarrasPorDia
          dias={diasConMovimiento.map((d) => ({
            fecha: d.fecha,
            valor: d.tarifas + d.comida,
            texto: solesCorto(d.tarifas + d.comida),
          }))}
        />
      )}

      {r.cancelaciones.length > 0 && (
        <>
          <Text style={styles.seccion}>Por qué se cancelaron</Text>
          <View style={styles.bloque}>
            {r.cancelaciones.map((c) => (
              <Linea
                key={c.motivo}
                texto={`${c.nombre}${c.esPerdida ? ' · demanda perdida' : ''}`}
                valor={String(c.total)}
                color={c.esPerdida ? Colors.warning : undefined}
              />
            ))}
          </View>
        </>
      )}
    </>
  )
}

// ── Tarjetas de las listas ──

function TarjetaRepartidor({ f, onPress }: { f: FilaRepartidor; onPress: () => void }) {
  return (
    <TouchableOpacity accessibilityRole="button" style={styles.tarjeta} onPress={onPress} activeOpacity={0.7}>
      <View style={styles.tarjetaCabecera}>
        <View style={{ flex: 1 }}>
          <Text style={styles.nombre} numberOfLines={1}>
            {f.nombre}
          </Text>
          <Text style={styles.meta}>
            {f.entregas} entregas · {f.diasActivos} días{f.placa ? ` · ${f.placa}` : ''}
            {f.enLinea ? ' · en línea' : ''}
          </Text>
        </View>
        <Text style={[styles.monto, { color: Colors.successText }]}>{soles(f.ganado)}</Text>
      </View>
      <View style={styles.chips}>
        <Text style={styles.chip}>Turno {soles(f.turnoPagado)}</Text>
        <Text style={[styles.chip, f.neto < 0 && { color: Colors.errorText }]}>Neto {soles(f.neto)}</Text>
        {f.abandonos > 0 && <Text style={[styles.chip, { color: Colors.warningText }]}>{f.abandonos} abandonos</Text>}
        {f.calificacion != null && <Text style={styles.chip}>★ {f.calificacion}</Text>}
      </View>
      <Alertas lista={f.alertas} etiquetas={ETIQUETA_ALERTA_REPARTIDOR} />
    </TouchableOpacity>
  )
}

function TarjetaComercio({ f, onPress }: { f: FilaComercio; onPress: () => void }) {
  return (
    <TouchableOpacity accessibilityRole="button" style={styles.tarjeta} onPress={onPress} activeOpacity={0.7}>
      <View style={styles.tarjetaCabecera}>
        <View style={{ flex: 1 }}>
          <Text style={styles.nombre} numberOfLines={1}>
            {f.nombre}
          </Text>
          <Text style={styles.meta}>
            {f.pagados} pagados de {f.pedidos} · ticket {soles(f.ticketPromedio)}
          </Text>
        </View>
        <Text style={styles.monto}>{soles(f.neto)}</Text>
      </View>
      <View style={styles.chips}>
        <Text style={styles.chip}>Cobrado {soles(f.cobrado)}</Text>
        {f.reembolsos.comercio > 0 && (
          <Text style={[styles.chip, { color: Colors.warningText }]}>Devolvió {soles(f.reembolsos.comercio)}</Text>
        )}
        {f.prepReal != null && <Text style={styles.chip}>Cocina {f.prepReal} min</Text>}
        {f.calificacion != null && <Text style={styles.chip}>★ {f.calificacion}</Text>}
      </View>
      <Alertas lista={f.alertas} etiquetas={ETIQUETA_ALERTA_COMERCIO} />
    </TouchableOpacity>
  )
}

function TarjetaGrupo({ g, onLocal }: { g: FilaGrupo; onLocal: (l: FilaComercio) => void }) {
  return (
    <View style={styles.tarjeta}>
      <View style={styles.tarjetaCabecera}>
        <View style={{ flex: 1 }}>
          <Text style={styles.nombre} numberOfLines={1}>
            {g.grupo}
          </Text>
          <Text style={styles.meta}>
            {g.locales.length} local(es) · {g.pagados} pagados · cobrado {soles(g.cobrado)}
          </Text>
        </View>
        <Text style={styles.monto}>{soles(g.neto)}</Text>
      </View>
      <Alertas lista={g.alertas} etiquetas={ETIQUETA_ALERTA_COMERCIO} />
      {g.locales.map((l) => (
        <TouchableOpacity accessibilityRole="button" key={l.merchantId} style={styles.local} onPress={() => onLocal(l)}>
          <Text style={styles.localNombre} numberOfLines={1}>
            {l.nombre}
          </Text>
          <Text style={styles.localMonto}>{soles(l.neto)}</Text>
          <Ionicons name="chevron-forward" size={16} color={Colors.textSecondary} />
        </TouchableOpacity>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  pantalla: { flex: 1, backgroundColor: Colors.background },
  contenido: { paddingHorizontal: 20, gap: 12 },
  // Los filtros van dentro del scroll para no comerse media pantalla de teléfono.
  filtros: { gap: 8, marginHorizontal: -20 },
  periodo: { ...typography.small, color: Colors.textSecondary, paddingHorizontal: 20 },
  rango: { flexDirection: 'row', gap: 8, paddingHorizontal: 20 },
  fecha: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    ...typography.caption,
    color: Colors.textPrimary,
  },
  aplicar: {
    width: 44,
    borderRadius: radius.md,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seccion: { ...typography.bodyBold, color: Colors.textSecondary, marginTop: 8 },
  fila: { flexDirection: 'row', gap: 10 },
  bloque: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: 14, gap: 8, ...clayShadow },
  bolsilloCabecera: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  bolsilloTitulo: { ...typography.bodyBold, color: Colors.textPrimary, flex: 1 },
  bolsilloMonto: { ...typography.title },
  linea: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  lineaTexto: { ...typography.caption, color: Colors.textSecondary, flex: 1 },
  lineaValor: { ...typography.caption, color: Colors.textPrimary, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  nota: { ...typography.small, color: Colors.textSecondary },
  franja: { backgroundColor: Colors.warningBg, borderRadius: radius.lg, padding: 14, gap: 8 },
  franjaTitulo: { ...typography.bodyBold, color: Colors.textPrimary },
  franjaFila: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  franjaTexto: { ...typography.caption, color: Colors.textPrimary, flex: 1 },
  tarjeta: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: 14, gap: 8, ...clayShadow },
  tarjetaCabecera: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  nombre: { ...typography.bodyBold, color: Colors.textPrimary },
  meta: { ...typography.small, color: Colors.textSecondary },
  monto: { ...typography.bodyBold, color: Colors.textPrimary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    ...typography.small,
    color: Colors.textSecondary,
    backgroundColor: Colors.background,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    overflow: 'hidden',
  },
  local: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  localNombre: { ...typography.caption, color: Colors.textPrimary, flex: 1 },
  localMonto: { ...typography.caption, color: Colors.textPrimary, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
})
