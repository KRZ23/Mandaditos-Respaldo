import React, { useEffect, useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { radius, typography } from '../theme/claymorphism'
import { haversineMeters } from '../services/maps'
import type { Coordinates } from '../types'

// ============================================================
// Avisos del plazo para llegar al recojo (2026-11-09, rehecho 2026-11-12)
// ============================================================
// Hay dos relojes y no hay que mezclarlos:
// - `arriveBy`: el tiempo estimado para llegar. Pasarlo es ir con demora, y
//   nada más: mientras el repartidor se acerque, el mandado es suyo.
// - `releaseAt`: solo existe cuando el servidor avisó que NO avanza (o que no
//   hay GPS). Recién ahí se habla de perder el mandado y de abandono.
// Antes eran el mismo, y a quien iba en camino se le decía "se acaba el
// tiempo, cuenta como abandono".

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
  /** Plazo estimado de llegada. */
  arriveBy?: string | null
  /** Solo con aviso del servidor: cuándo se le quita. */
  releaseAt?: string | null
  posicion: Coordinates | null
  recojo: Coordinates | null
  gpsActivo: boolean
  /**
   * Courier: en el local no se desliza "Llegué"; se muestra el código y el
   * local lo ingresa. Mientras espera ahí no corre ningún plazo.
   */
  esComercio?: boolean
}

/**
 * Lo que ve el repartidor mientras va al recojo: una línea tranquila con el
 * tiempo estimado; en ámbar si va con demora o lleva rato quieto; en rojo
 * solo si de verdad está por perder el mandado.
 */
export const AvisoPlazoRepartidor = ({ arriveBy, releaseAt, posicion, recojo, gpsActivo, esComercio = false }: AvisoRepartidorProps) => {
  const restante = useSegundosHasta(arriveBy)
  const hastaQuitar = useSegundosHasta(releaseAt)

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

  // Rojo: el servidor avisó que no avanza o no hay GPS. Es lo único que
  // amenaza con quitarle el mandado, y trae su propio reloj.
  // Courier, en el local: el servidor no le quita el pedido mientras espera
  // que el comercio ingrese su código, así que aquí no hay reloj que mostrar.
  if (esComercio && cerca && gpsActivo) {
    return (
      <View style={styles.tranquilo} accessibilityRole="text">
        <Ionicons name="storefront" size={16} color={Colors.success} />
        <Text style={styles.tranquiloTexto}>Estás en el local. Muestra tu código de recojo para que te entreguen el pedido.</Text>
      </View>
    )
  }

  if (hastaQuitar != null || !gpsActivo) {
    const sinGps = !gpsActivo
    return (
      <View style={styles.rojo} accessibilityRole="alert" accessibilityLiveRegion="polite">
        <View style={styles.rojoIcono}>
          <Ionicons name={sinGps ? 'location-outline' : 'pause-circle-outline'} size={20} color={Colors.white} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.rojoTitulo}>{sinGps ? 'No recibimos tu ubicación' : 'No estás avanzando al recojo'}</Text>
          <Text style={styles.rojoCuerpo}>
            {sinGps
              ? 'Activa el GPS y deja la app abierta. Sin tu ubicación el mandado vuelve a la lista y cuenta como abandono.'
              : cerca
                ? 'Ya estás en el recojo: desliza “Llegué” para no perder el mandado.'
                : 'Sigue hacia el recojo y este aviso se va. Si no te acercas, el mandado vuelve a la lista y cuenta como abandono.'}
          </Text>
        </View>
        {hastaQuitar != null ? (
          <Text style={styles.rojoReloj} accessibilityLabel={`Quedan ${mmss(hastaQuitar)}`}>
            {mmss(hastaQuitar)}
          </Text>
        ) : null}
      </View>
    )
  }

  // En la puerta, el plazo deja de apurar: falta confirmar la llegada.
  if (cerca) {
    return (
      <View style={styles.tranquilo} accessibilityRole="text">
        <Ionicons name="location" size={16} color={Colors.success} />
        <Text style={styles.tranquiloTexto}>
          Estás cerca del recojo. Cuando estés en la puerta, desliza “Llegué”.
        </Text>
      </View>
    )
  }

  // Ámbar: quieto lejos del recojo. Todavía no pasa nada; es un recordatorio.
  if (quietoSeg >= QUIETO_SEG) {
    return (
      <View style={styles.ambar} accessibilityRole="text" accessibilityLiveRegion="polite">
        <View style={styles.ambarIcono}>
          <Ionicons name="pause-circle-outline" size={20} color={Colors.white} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.ambarTitulo}>No te estás moviendo</Text>
          <Text style={styles.rojoCuerpo}>
            Llevas {Math.floor(quietoSeg / 60)} min en el mismo lugar. Si no avanzas hacia el recojo, el mandado puede volver a la lista.
          </Text>
        </View>
      </View>
    )
  }

  if (restante > 0) {
    return (
      <View style={styles.tranquilo} accessibilityRole="text">
        <Ionicons name="time-outline" size={16} color={Colors.textSecondary} />
        <Text style={styles.tranquiloTexto}>
          Llega al recojo en <Text style={styles.tranquiloFuerte}>{mmss(restante)}</Text>
        </Text>
      </View>
    )
  }

  // Pasó el tiempo estimado pero va en camino: solo se le dice.
  return (
    <View style={styles.ambar} accessibilityRole="text">
      <View style={styles.ambarIcono}>
        <Ionicons name="time-outline" size={20} color={Colors.white} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.ambarTitulo}>Vas con demora</Text>
        <Text style={styles.rojoCuerpo}>
          Pasó el tiempo estimado. Sigue hacia el recojo: mientras avances, el mandado es tuyo.
        </Text>
      </View>
      <Text style={styles.ambarReloj} accessibilityLabel={`${mmss(-restante)} de demora`}>
        +{mmss(-restante)}
      </Text>
    </View>
  )
}

interface AvisoClienteProps {
  status: string
  arriveBy?: string | null
  releaseAt?: string | null
}

/**
 * Lo que ve el cliente cuando su repartidor tarda en llegar al recojo. Si va
 * en camino, solo que va con demora. Si el servidor avisó que no avanza, que
 * se lo cambiamos solos y que no tiene que hacer nada.
 */
export const AvisoReemplazoCliente = ({ status, arriveBy, releaseAt }: AvisoClienteProps) => {
  const restante = useSegundosHasta(arriveBy)
  const hastaQuitar = useSegundosHasta(releaseAt)
  if (status !== 'ASSIGNED') return null

  if (hastaQuitar != null) {
    return (
      <View style={styles.ambar} accessibilityRole="alert" accessibilityLiveRegion="polite">
        <View style={styles.ambarIcono}>
          <Ionicons name="swap-horizontal" size={20} color={Colors.white} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.ambarTitulo}>Tu repartidor no avanza</Text>
          <Text style={styles.rojoCuerpo}>
            {hastaQuitar > 0
              ? `Si en ${mmss(hastaQuitar)} no se acerca al recojo, buscaremos otro repartidor automáticamente. No tienes que hacer nada.`
              : 'Estamos buscando otro repartidor. No tienes que hacer nada.'}
          </Text>
        </View>
      </View>
    )
  }

  if (restante == null || restante > 0) return null
  return (
    <View style={styles.ambar} accessibilityRole="text">
      <View style={styles.ambarIcono}>
        <Ionicons name="time-outline" size={20} color={Colors.white} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.ambarTitulo}>Tu repartidor va con demora</Text>
        <Text style={styles.rojoCuerpo}>Sigue en camino al recojo. Te avisamos si algo cambia.</Text>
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
  ambarReloj: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.warningText,
    fontVariant: ['tabular-nums'],
  },
})
