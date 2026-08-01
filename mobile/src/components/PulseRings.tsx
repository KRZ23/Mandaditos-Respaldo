import React, { useEffect, useRef, useState } from 'react'
import { Animated, AppState, Easing, StyleSheet, View } from 'react-native'
import { Colors } from '../theme/colors'

/** Diámetro máximo de la onda, en píxeles. */
const SIZE = 160
/** Duración de un ciclo completo de una onda. */
const DURATION = 2400
const RING_COUNT = 3

interface PulseRingsProps {
  color?: string
  /** Detiene la animación sin desmontar (p. ej. al perder conexión). */
  paused?: boolean
}

/**
 * Ondas expansivas para el estado "buscando repartidor", estilo inDrive.
 *
 * Tres anillos desfasados un tercio de ciclo cada uno, así siempre hay una onda
 * a media expansión y el efecto se lee como continuo en vez de como pulsos
 * sueltos. El desfase se aplica una sola vez, al arrancar: dentro del bucle
 * cambiaría el periodo de cada anillo y los tres se irían separando.
 *
 * `useNativeDriver: true`: la animación corre en el hilo de UI, que es lo que
 * hace que no se entrecorte mientras el mapa procesa gestos o llegan eventos de
 * socket. Por eso anima solo `transform` y `opacity` — las únicas propiedades
 * que el driver nativo admite.
 */
const PulseRingsBase = ({ color = Colors.primary, paused = false }: PulseRingsProps) => {
  // Un valor por anillo, creado una sola vez.
  const progress = useRef(
    Array.from({ length: RING_COUNT }, () => new Animated.Value(0)),
  ).current

  // Las animaciones del driver nativo no siempre se reanudan al volver de
  // segundo plano —volver de la pasarela de pago dejaba las ondas quietas—.
  // Cambiar esta marca reinicia el efecto de abajo.
  const [restartKey, setRestartKey] = useState(0)
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setRestartKey((k) => k + 1)
    })
    return () => sub.remove()
  }, [])

  useEffect(() => {
    if (paused) return

    // El bucle envuelve SOLO el `timing`, y el desfase inicial queda fuera.
    //
    // Con el `delay` dentro del bucle pasaban dos cosas: el valor terminaba el
    // primer ciclo en 1 y las iteraciones siguientes no tenían nada que animar
    // —`resetBeforeIteration` devuelve a cero la animación que envuelve, y
    // envolvía a la secuencia entera, no al `timing`—, así que la onda se veía
    // una sola vez; y el periodo de cada anillo habría sido `DURATION + su
    // desfase`, con lo que los tres se habrían ido separando ciclo a ciclo.
    const animations = progress.map((value, index) =>
      Animated.sequence([
        Animated.delay((DURATION / RING_COUNT) * index),
        Animated.loop(
          Animated.timing(value, {
            toValue: 1,
            duration: DURATION,
            easing: Easing.out(Easing.ease),
            useNativeDriver: true,
          }),
        ),
      ]),
    )
    animations.forEach((a) => a.start())

    return () => {
      animations.forEach((a) => a.stop())
      progress.forEach((v) => v.setValue(0))
    }
  }, [paused, progress, restartKey])

  return (
    // `pointerEvents="none"`: el overlay no debe robarle los gestos al mapa.
    <View style={styles.container} pointerEvents="none">
      {progress.map((value, index) => (
        <Animated.View
          key={index}
          style={[
            styles.ring,
            {
              borderColor: color,
              opacity: value.interpolate({
                inputRange: [0, 0.15, 1],
                outputRange: [0, 0.45, 0],
              }),
              transform: [
                {
                  scale: value.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.25, 1],
                  }),
                },
              ],
            },
          ]}
        />
      ))}
      <View style={[styles.core, { backgroundColor: color }]} />
    </View>
  )
}

/**
 * Memoizado a propósito: va dentro de un `Marker` de MapLibre, y cada
 * reconciliación de ese subárbol re-adjunta la vista nativa. Con
 * `useNativeDriver` la animación queda entonces enganchada a una vista que ya
 * no está en pantalla: sigue corriendo, pero las ondas desaparecen. Pasaba al
 * subir la tarifa desde la hoja de espera, que re-renderiza toda la pantalla.
 */
export const PulseRings = React.memo(PulseRingsBase)

const styles = StyleSheet.create({
  container: {
    width: SIZE,
    height: SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    borderWidth: 2,
  },
  core: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 3,
    borderColor: Colors.surface,
  },
})
