import React, { useCallback, useEffect, useRef, useState } from 'react'
import { View, Text, StyleSheet, TouchableOpacity, Modal, ActivityIndicator } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Location from 'expo-location'
import { CenterPinMap } from './CenterPinMap'
import { MAPS_ENABLED, runCameraCommand, toLngLat, type CameraRef } from './MapViewSafe'
import { AutocompleteInput } from './AutocompleteInput'
import { mapsService } from '../services/maps'
import { PIURA_CENTER } from '../config/geo'
import { Colors } from '../theme/colors'
import { typography, clayShadow, clayPrimaryShadow, radius, spacing } from '../theme/claymorphism'
import type { Coordinates } from '../types'

interface LocationPickerFieldProps {
  /** Punto elegido, o `null` si todavía no se eligió ninguno. */
  value: Coordinates | null
  onChange: (coords: Coordinates, address: string) => void
  label?: string
  /** Dónde abre el mapa la primera vez. */
  initialCenter?: Coordinates | null
}

/** Techo para el fix de GPS: dentro de un local puede tardar, y el admin está esperando. */
const FIX_TIMEOUT_MS = 10_000
/** Más que esto y el punto puede caer en otra cuadra: se avisa para que ajuste el pin. */
const PRECISION_ACEPTABLE_M = 50

/**
 * Elige un punto en el mapa en lugar de teclear coordenadas.
 *
 * El formulario pedía latitud y longitud en dos campos de texto. Nadie sabe
 * las coordenadas de un local, y un dígito de más en la latitud lo manda a
 * cientos de kilómetros sin que nada lo delate: los dos números son válidos
 * y el formulario los acepta igual.
 *
 * Se apoya en lo que ya existe: `CenterPinMap` para el pin central,
 * `AutocompleteInput` para buscar por dirección y `mapsService.reverseGeocode`
 * para decir en palabras qué punto quedó elegido.
 */
export const LocationPickerField = ({
  value,
  onChange,
  label = 'Ubicación',
  initialCenter,
}: LocationPickerFieldProps) => {
  const insets = useSafeAreaInsets()
  const [abierto, setAbierto] = useState(false)
  const [punto, setPunto] = useState<Coordinates | null>(value)
  const [direccion, setDireccion] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [resolviendo, setResolviendo] = useState(false)
  /** La dirección que acompaña al punto ya confirmado. */
  const [confirmada, setConfirmada] = useState('')
  const [ubicando, setUbicando] = useState(false)
  // Va dentro del selector y no por `notify`: la franja de avisos queda debajo
  // del `Modal` y no se vería.
  const [aviso, setAviso] = useState<string | null>(null)
  const camara = useRef<CameraRef>(null)

  // Cada resolución que llega tarde se descarta: si el admin arrastra el mapa
  // dos veces seguidas, la respuesta de la primera no debe pisar a la segunda.
  const pedido = useRef(0)

  const resolverDireccion = useCallback(async (coords: Coordinates) => {
    const mio = ++pedido.current
    setResolviendo(true)
    try {
      const texto = await mapsService.reverseGeocode(coords)
      if (mio === pedido.current) setDireccion(texto)
    } catch {
      if (mio === pedido.current) setDireccion('')
    } finally {
      if (mio === pedido.current) setResolviendo(false)
    }
  }, [])

  // Al abrir, si ya había un punto se describe; si no, se espera al primer gesto.
  useEffect(() => {
    if (!abierto) return
    setPunto(value)
    setDireccion('')
    setBusqueda('')
    if (value) resolverDireccion(value)
  }, [abierto, value, resolverDireccion])

  // Mover la cámara por código no dispara `onCenterSettled`: quien la mueve
  // fija también el punto y su dirección.
  const irA = useCallback((coords: Coordinates) => {
    const c = camara.current
    if (!c) return
    runCameraCommand(() => c.easeTo({ center: toLngLat(coords), zoom: 17, duration: 500 }))
  }, [])

  /**
   * "Estoy en el local": lee el GPS con precisión alta, no la `Balanced` del
   * resto de la app. Para listar comercios cercanos 100 m dan igual; para
   * guardar dónde está un local, no.
   */
  const usarMiUbicacion = async () => {
    setUbicando(true)
    setAviso(null)
    try {
      const permiso = await Location.requestForegroundPermissionsAsync()
      if (permiso.status !== 'granted') {
        setAviso('Activa el permiso de ubicación para usar tu posición actual.')
        return
      }
      const fix = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), FIX_TIMEOUT_MS)),
      ]).catch(() => null)
      const posicion = fix ?? (await Location.getLastKnownPositionAsync().catch(() => null))
      if (!posicion) {
        setAviso('No pudimos leer tu ubicación. Busca la dirección o mueve el mapa.')
        return
      }
      const coords = { latitude: posicion.coords.latitude, longitude: posicion.coords.longitude }
      setPunto(coords)
      setBusqueda('')
      resolverDireccion(coords)
      irA(coords)
      const precision = posicion.coords.accuracy
      if (precision != null && precision > PRECISION_ACEPTABLE_M) {
        setAviso(`Ubicación aproximada (±${Math.round(precision)} m). Ajusta el pin si hace falta.`)
      }
    } finally {
      setUbicando(false)
    }
  }

  const confirmar = () => {
    if (!punto) return
    setConfirmada(direccion)
    onChange(punto, direccion)
    setAbierto(false)
  }

  const centro = value ?? initialCenter ?? PIURA_CENTER

  return (
    <View>
      <Text style={styles.label}>{label} *</Text>

      <TouchableOpacity
        style={styles.campo}
        onPress={() => setAbierto(true)}
        accessibilityRole="button"
        accessibilityLabel={value ? 'Cambiar ubicación en el mapa' : 'Elegir ubicación en el mapa'}
      >
        <Ionicons
          name={value ? 'location' : 'location-outline'}
          size={20}
          color={value ? Colors.primary : Colors.textSecondary}
        />
        <View style={styles.campoTexto}>
          {value ? (
            <>
              <Text style={styles.campoTitulo} numberOfLines={2}>
                {confirmada || 'Ubicación elegida'}
              </Text>
              <Text style={styles.campoCoords}>
                {value.latitude.toFixed(5)}, {value.longitude.toFixed(5)}
              </Text>
            </>
          ) : (
            <Text style={styles.campoVacio}>Toca para elegir en el mapa</Text>
          )}
        </View>
        <Ionicons name="chevron-forward" size={18} color={Colors.textDisabled} />
      </TouchableOpacity>

      <Modal visible={abierto} animationType="slide" onRequestClose={() => setAbierto(false)}>
        <View style={styles.modal}>
          <View style={[styles.barra, { paddingTop: insets.top + spacing.sm }]}>
            <TouchableOpacity
              onPress={() => setAbierto(false)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Cancelar"
            >
              <Ionicons name="close" size={24} color={Colors.textPrimary} />
            </TouchableOpacity>
            <Text style={styles.barraTitulo}>Ubicación del comercio</Text>
            <View style={styles.barraHueco} />
          </View>

          <View style={styles.buscador}>
            <AutocompleteInput
              value={busqueda}
              onChangeText={setBusqueda}
              onSelectAddress={(texto, coords) => {
                setBusqueda(texto)
                setDireccion(texto)
                setPunto(coords)
                irA(coords)
              }}
              placeholder="Buscar dirección…"
              icon="search-outline"
            />
          </View>

          <View style={styles.mapa}>
            <CenterPinMap
              cameraRef={camara}
              initialCenter={centro}
              onCenterSettled={(coords) => {
                setAviso(null)
                setPunto(coords)
                resolverDireccion(coords)
              }}
              bottomInset={140}
            />
            {MAPS_ENABLED && (
              <TouchableOpacity
                style={styles.ubicarme}
                onPress={usarMiUbicacion}
                disabled={ubicando}
                accessibilityRole="button"
                accessibilityLabel="Usar mi ubicación actual"
                accessibilityState={{ disabled: ubicando, busy: ubicando }}
              >
                {ubicando ? (
                  <ActivityIndicator color={Colors.primary} />
                ) : (
                  <Ionicons name="locate" size={22} color={Colors.primary} />
                )}
              </TouchableOpacity>
            )}
          </View>

          <View style={[styles.pie, { paddingBottom: insets.bottom + spacing.md }]}>
            <View style={styles.resumen}>
              <Ionicons name="location" size={18} color={Colors.primary} />
              <View style={styles.resumenTexto}>
                {resolviendo ? (
                  <Text style={styles.resumenDireccion}>Buscando la dirección…</Text>
                ) : (
                  <Text style={styles.resumenDireccion} numberOfLines={2}>
                    {direccion || 'Movés el mapa para ubicar el local.'}
                  </Text>
                )}
                {punto && (
                  <Text style={styles.resumenCoords}>
                    {punto.latitude.toFixed(5)}, {punto.longitude.toFixed(5)}
                  </Text>
                )}
                {aviso && <Text style={styles.aviso}>{aviso}</Text>}
              </View>
            </View>

            <TouchableOpacity
              style={[styles.confirmar, !punto && styles.confirmarInactivo]}
              onPress={confirmar}
              disabled={!punto}
              accessibilityRole="button"
              accessibilityLabel="Confirmar ubicación"
              accessibilityState={{ disabled: !punto }}
            >
              {resolviendo ? (
                <ActivityIndicator color={Colors.white} />
              ) : (
                <Text style={styles.confirmarTexto}>Confirmar ubicación</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  label: {
    ...typography.small,
    color: Colors.textSecondary,
    marginBottom: 6,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
  },
  campo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
  },
  campoTexto: {
    flex: 1,
  },
  campoTitulo: {
    ...typography.body,
    fontSize: 14,
    color: Colors.textPrimary,
  },
  campoCoords: {
    ...typography.small,
    color: Colors.textDisabled,
  },
  campoVacio: {
    ...typography.body,
    fontSize: 14,
    color: Colors.textDisabled,
  },
  modal: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  barra: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
    backgroundColor: Colors.surface,
  },
  barraTitulo: {
    ...typography.bodyBold,
    flex: 1,
    textAlign: 'center',
  },
  barraHueco: {
    width: 24,
  },
  buscador: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
    backgroundColor: Colors.surface,
    zIndex: 10,
    ...clayShadow,
  },
  mapa: {
    flex: 1,
  },
  ubicarme: {
    position: 'absolute',
    right: spacing.md,
    bottom: spacing.md,
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...clayShadow,
  },
  pie: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    backgroundColor: Colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    gap: spacing.md,
    ...clayShadow,
  },
  resumen: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  resumenTexto: {
    flex: 1,
  },
  resumenDireccion: {
    ...typography.body,
    fontSize: 14,
  },
  resumenCoords: {
    ...typography.small,
    color: Colors.textDisabled,
  },
  aviso: {
    ...typography.small,
    color: Colors.warningText,
    marginTop: 4,
  },
  confirmar: {
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    ...clayPrimaryShadow,
  },
  confirmarInactivo: {
    opacity: 0.5,
  },
  confirmarTexto: {
    ...typography.bodyBold,
    color: Colors.white,
  },
})
