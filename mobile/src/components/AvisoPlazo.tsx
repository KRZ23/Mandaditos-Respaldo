import React, { useEffect, useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { radius, typography } from '../theme/claymorphism'
import { haversineMeters } from '../services/maps'
import type { Coordinates } from '../types'

// ============================================================
// Avisos del plazo para llegar al recojo (2026-11-09)
// ============================================================
// El barrido le quita el mandado al repartidor que no llega al recojo a tiempo
// (`liberarAsignadosMuertos`, 12 min por defecto). Antes nadie veía ese reloj:
// el repartidor se enteraba cuando ya no tenía el mandado, y el cliente veía
// volver la búsqueda sin saber por qué. El plazo viene del servidor
// (`releaseAt`, `releaseWarnAt`); acá solo se cuenta hacia atrás.

/** Quieto este rato, lejos del recojo, ya es "no te estás moviendo". */
const QUIETO_SEG = 120
/** Moverse menos que esto no cuenta como moverse (el GPS tiembla). */
const QUIETO_RADIO_M = 40
/** Más cerca que esto del recojo, estar quieto es estar esperando, no estar parado. */
const CERCA_M = 150

const mmss = (seg: number) => {
  const s = Math.max(0, Math.floor(seg))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Segundos que faltan hasta `iso`, recalculados cada segundo. */
function useSegundosHasta(iso: string | null | undefined): number | null {
  const calcular = () => (iso ? (new Date(iso).getTime() - Date.now()) / 1000 : null)
  const [seg, setSeg] = useState(calcular)
  useEffect(() => {
    setSeg(calcular())
    if (!iso) return
    const id = setInterval(() => setSeg(calcular()), 1000)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [iso])
  return seg
}

interface AvisoRepartidorProps {
  releaseAt?: string | null
  releaseWarnAt?: string | null
  posicion: Coordinates | null
  recojo: Coordinates | null
  gpsActivo: boolean
}

/**
 * Lo que ve el repartidor mientras va al recojo: una línea tranquila con el
 * tiempo que le queda, que se pone roja si no hay GPS, si se le acaba el
 * tiempo o si lleva rato sin moverse lejos del punto.
 */
export const AvisoPlazoRepartidor = ({
  releaseAt,
  releaseWarnAt,
  posicion,
  recojo,
  gpsActivo,
}: AvisoRepartidorProps) => {
  const restante = useSegundosHasta(releaseAt)
  const hastaAviso = useSegundosHasta(releaseWarnAt)

  // Dónde y desde cuándo está "en el mismo lugar".
  const ancla = useRef<{ pos: Coordinates; t: number } | null>(null)
  const [quietoDesde, setQuietoDesde] = useState<number | null>(null)
  useEffect(() => {
    if (!posicion) return
    const a = ancla.current
    if (!a || haversineMeters(a.pos, posicion) > QUIETO_RADIO_M) {
      ancla.current = { pos: posicion, t: Date.now() }
      setQuietoDesde(Date.now())
    }
  }, [posicion?.latitude, posicion?.longitude])

  // Reloj propio para que "quieto hace X" avance aunque no llegue GPS nuevo.
  const [ahora, setAhora] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 5000)
    return () => clearInterval(id)
  }, [])

  if (restante == null) return null

  const cerca = posicion && recojo ? haversineMeters(posicion, recojo) < CERCA_M : false
  const quietoSeg = quietoDesde ? (ahora - quietoDesde) / 1000 : 0

  // Al entrar al radio del recojo, el plazo deja de apurar: falta confirmar
  // la llegada en pantalla. El servidor concede el mismo margen de 2 min.
  if (cerca && gpsActivo) {
    return (
      <View style={styles.tranquilo} accessibilityRole="text">
        <Ionicons name="location" size={16} color={Colors.success} />
        <Text style={styles.tranquiloTexto}>
          Estás cerca del recojo. Cuando estés en la puerta, desliza “Llegué”.
        </Text>
      </View>
    )
  }

  const motivo: 'gps' | 'tiempo' | 'quieto' | null = !gpsActivo
    ? 'gps'
    : (hastaAviso != null && hastaAviso <= 0) || restante <= 0
      ? 'tiempo'
      : quietoSeg >= QUIETO_SEG && !cerca
        ? 'quieto'
        : null

  if (!motivo) {
    return (
      <View style={styles.tranquilo} accessibilityRole="text">
        <Ionicons name="time-outline" size={16} color={Colors.textSecondary} />
        <Text style={styles.tranquiloTexto}>
          Tienes <Text style={styles.tranquiloFuerte}>{mmss(restante)}</Text> para llegar al recojo
        </Text>
      </View>
    )
  }

  const titulo =
    motivo === 'gps'
      ? 'No recibimos tu ubicación'
      : motivo === 'quieto'
        ? 'No te estás moviendo'
        : restante <= 0
          ? 'Se acabó el tiempo'
          : 'Se acaba el tiempo'
  const cuerpo =
    motivo === 'gps'
      ? 'Activa el GPS y deja la app abierta. Sin tu ubicación el mandado vuelve a la lista y cuenta como abandono.'
      : motivo === 'quieto'
        ? `Llevas ${Math.floor(quietoSeg / 60)} min en el mismo lugar. Si no llegas al recojo a tiempo, el mandado vuelve a la lista y cuenta como abandono.`
        : restante <= 0
          ? 'En cualquier momento el mandado vuelve a la lista. Si ya estás ahí, desliza "Llegué" ahora.'
          : 'Llega al recojo y desliza "Llegué", o el mandado vuelve a la lista y cuenta como abandono.'

  return (
    <View style={styles.rojo} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <View style={styles.rojoIcono}>
        <Ionicons
          name={motivo === 'gps' ? 'location-outline' : motivo === 'quieto' ? 'pause-circle-outline' : 'alarm-outline'}
          size={20}
          color={Colors.white}
        />
      </View>
      <View style={styles.flex}>
        <Text style={styles.rojoTitulo}>{titulo}</Text>
        <Text style={styles.rojoCuerpo}>{cuerpo}</Text>
      </View>
      <Text style={styles.rojoReloj} accessibilityLabel={`Quedan ${mmss(restante)}`}>
        {mmss(restante)}
      </Text>
    </View>
  )
}

interface AvisoClienteProps {
  status: string
  releaseAt?: string | null
  releaseWarnAt?: string | null
}

/**
 * Lo que ve el cliente cuando su repartidor no llega al recojo: que se lo
 * vamos a cambiar solos y que no tiene que hacer nada. No aparece antes del
 * aviso: un reloj corriendo desde el primer minuto solo pone nervioso.
 */
export const AvisoReemplazoCliente = ({ status, releaseAt, releaseWarnAt }: AvisoClienteProps) => {
  const restante = useSegundosHasta(releaseAt)
  const hastaAviso = useSegundosHasta(releaseWarnAt)
  if (status !== 'ASSIGNED' || restante == null || hastaAviso == null || hastaAviso > 0) return null

  return (
    <View style={styles.ambar} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <View style={styles.ambarIcono}>
        <Ionicons name="swap-horizontal" size={20} color={Colors.white} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.ambarTitulo}>Tu repartidor no avanza</Text>
        <Text style={styles.rojoCuerpo}>
          {restante > 0
            ? `Si no llega al recojo en ${mmss(restante)}, buscaremos otro repartidor automáticamente. No tienes que hacer nada.`
            : 'Estamos buscando otro repartidor para tu mandado. No tienes que hacer nada.'}
        </Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  tranquilo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.full,
    backgroundColor: Colors.surface,
    alignSelf: 'flex-start',
  },
  tranquiloTexto: {
    ...typography.caption,
    color: Colors.textSecondary,
  },
  tranquiloFuerte: {
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  rojo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 12,
    padding: 12,
    borderRadius: radius.lg,
    borderWidth: 1,
    backgroundColor: Colors.errorSurface,
    borderColor: Colors.errorBorder,
  },
  rojoIcono: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rojoTitulo: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.errorText,
  },
  rojoCuerpo: {
    ...typography.small,
    color: Colors.textPrimary,
    marginTop: 2,
  },
  rojoReloj: {
    ...typography.title,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.errorText,
    fontVariant: ['tabular-nums'],
  },
  ambar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 12,
    borderRadius: radius.lg,
    borderWidth: 1,
    backgroundColor: Colors.surface,
    borderColor: Colors.warningBorder,
  },
  ambarIcono: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.warning,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ambarTitulo: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.warningText,
  },
})
