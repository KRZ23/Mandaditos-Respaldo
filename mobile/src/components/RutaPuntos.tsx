import React from 'react'
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { radius, typography } from '../theme/claymorphism'

interface Punto {
  /** "RECOJO · Dulce Marea", "ENTREGA". */
  etiqueta: string
  direccion?: string | null
  /** Una línea más, debajo de la dirección (qué se lleva, quién recibe). */
  detalle?: string | null
}

interface RutaPuntosProps {
  recojo: Punto
  entrega: Punto
  /** Ícono del recojo: el local en Courier, el paquete en un mandado. */
  iconoRecojo?: keyof typeof Ionicons.glyphMap
  /** Si se pasa, la entrega se puede tocar para cambiarla. */
  onEditarEntrega?: () => void
  /** Sin fondo propio, para ir dentro de otra tarjeta. */
  plano?: boolean
}

/**
 * Recojo → entrega, con los mismos íconos que el mapa (2026-11-12).
 *
 * Antes la entrega iba como "Entrega: …" en texto suelto, sin ícono, mientras
 * el recojo tenía el suyo: no se leía como un recorrido. Ahora los dos puntos
 * tienen su ícono en círculo de color —naranja el recojo, azul marino la
 * bandera de la entrega, como en el mapa— unidos por una línea.
 */
export const RutaPuntos = ({ recojo, entrega, iconoRecojo = 'cube', onEditarEntrega, plano = false }: RutaPuntosProps) => {
  const filaEntrega = (
    <>
      <View style={styles.riel}>
        <View style={[styles.icono, { backgroundColor: Colors.textPrimary }]}>
          <Ionicons name="flag" size={15} color={Colors.white} />
        </View>
      </View>
      <View style={styles.datos}>
        <Text style={[styles.etiqueta, { color: Colors.textPrimary }]}>{entrega.etiqueta}</Text>
        <Text style={styles.direccion} numberOfLines={2}>
          {entrega.direccion || 'Sin dirección'}
        </Text>
        {entrega.detalle ? (
          <Text style={styles.detalle} numberOfLines={1}>
            {entrega.detalle}
          </Text>
        ) : null}
      </View>
      {onEditarEntrega ? <Ionicons name="create-outline" size={18} color={Colors.textSecondary} /> : null}
    </>
  )

  return (
    <View style={[styles.caja, plano && styles.plano]}>
      <View style={styles.fila}>
        <View style={styles.riel}>
          <View style={[styles.icono, { backgroundColor: Colors.mapStore }]}>
            <Ionicons name={iconoRecojo} size={15} color={Colors.white} />
          </View>
          <View style={styles.linea} />
        </View>
        <View style={[styles.datos, styles.datosRecojo]}>
          <Text style={[styles.etiqueta, { color: Colors.primaryText }]} numberOfLines={1}>
            {recojo.etiqueta}
          </Text>
          {recojo.direccion ? (
            <Text style={styles.direccion} numberOfLines={2}>
              {recojo.direccion}
            </Text>
          ) : null}
          {recojo.detalle ? (
            <Text style={styles.detalle} numberOfLines={1}>
              {recojo.detalle}
            </Text>
          ) : null}
        </View>
      </View>

      {onEditarEntrega ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Cambiar el punto de entrega"
          style={styles.fila}
          onPress={onEditarEntrega}
        >
          {filaEntrega}
        </TouchableOpacity>
      ) : (
        <View style={styles.fila}>{filaEntrega}</View>
      )}
    </View>
  )
}

const ICONO = 30

const styles = StyleSheet.create({
  caja: {
    backgroundColor: Colors.background,
    borderRadius: radius.lg,
    padding: 12,
  },
  plano: {
    backgroundColor: 'transparent',
    padding: 0,
  },
  fila: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  riel: {
    alignItems: 'center',
    alignSelf: 'stretch',
  },
  icono: {
    width: ICONO,
    height: ICONO,
    borderRadius: ICONO / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linea: {
    flex: 1,
    width: 2,
    minHeight: 12,
    marginVertical: 3,
    borderRadius: 1,
    backgroundColor: Colors.border,
  },
  datos: {
    flex: 1,
    paddingTop: 1,
  },
  datosRecojo: {
    paddingBottom: 14,
  },
  etiqueta: {
    ...typography.small,
    fontFamily: 'NunitoSans_800ExtraBold',
    letterSpacing: 0.5,
  },
  direccion: {
    ...typography.caption,
    color: Colors.textPrimary,
    marginTop: 1,
  },
  detalle: {
    ...typography.small,
    color: Colors.textSecondary,
    marginTop: 1,
  },
})
