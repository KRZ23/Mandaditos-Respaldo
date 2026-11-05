import React from 'react'
import { Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native'
import { Colors } from '../../theme/colors'
import { typography, radius, spacing } from '../../theme/claymorphism'

export interface FilterOption<T> {
  valor: T
  etiqueta: string
}

interface FilterChipsProps<T> {
  opciones: readonly FilterOption<T>[]
  valor: T
  onChange: (valor: T) => void
  /** Se lee con lector de pantalla antes del grupo. */
  accessibilityLabel?: string
}

/**
 * Fila de filtros de las pantallas de admin.
 *
 * Cada pantalla los dibujaba a su manera: Mandados con `flexWrap`, que los
 * partía en dos renglones y empujaba la lista hacia abajo; Personas y Turnos
 * en una fila rígida, donde el último chip se sale de pantalla sin forma de
 * alcanzarlo; Comercios con scroll horizontal, que es lo correcto. Encima los
 * chips no median ni se pintaban igual entre sí.
 *
 * Esta es la única forma: una sola línea que se desplaza, con el alto fijo
 * para que la lista no salte al cambiar de filtro.
 */
export function FilterChips<T extends string | undefined>({
  opciones,
  valor,
  onChange,
  accessibilityLabel,
}: FilterChipsProps<T>) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.fila}
      contentContainerStyle={styles.contenido}
      accessibilityLabel={accessibilityLabel}
    >
      {opciones.map((opcion) => {
        const activo = opcion.valor === valor
        return (
          <TouchableOpacity
            key={opcion.etiqueta}
            style={[styles.chip, activo && styles.chipActivo]}
            onPress={() => onChange(opcion.valor)}
            accessibilityRole="button"
            accessibilityLabel={opcion.etiqueta}
            accessibilityState={{ selected: activo }}
          >
            <Text style={[styles.texto, activo && styles.textoActivo]}>{opcion.etiqueta}</Text>
          </TouchableOpacity>
        )
      })}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  fila: {
    // `flexShrink: 0` es lo que importa acá. En una columna, la lista hermana
    // lleva `flex: 1` y se queda con todo el alto; un ScrollView trae
    // `flexShrink: 1` por defecto, así que lo aplastaba y los chips salían
    // cortados por abajo. `flexGrow: 0` evita lo contrario —que se estire y
    // se coma el alto de la lista—, pero por sí solo no impedía el aplaste.
    flexGrow: 0,
    flexShrink: 0,
  },
  contenido: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
    gap: spacing.sm,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.full,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  chipActivo: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  texto: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  textoActivo: {
    color: Colors.white,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
  },
})
