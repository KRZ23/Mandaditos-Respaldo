import React, { useState, useRef, useEffect, useCallback } from 'react'
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator, type TextInputProps } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { mapsService, type AddressResult } from '../services/maps'
import { Colors } from '../theme/colors'
import { clay, typography, radius, clayShadow } from '../theme/claymorphism'
import type { Coordinates } from '../types'

// Nominatim pide fair-use: no bombardear con requests por cada tecla.
const DEBOUNCE_MS = 450

// Al tocar una sugerencia el TextInput pierde el foco un instante antes de que
// se dispare el onPress de la fila. Si cerramos el desplegable de inmediato, el
// toque cae al vacío y la sugerencia nunca se elige.
const BLUR_GRACE_MS = 150

interface AutocompleteInputProps {
  value: string
  onChangeText: (text: string) => void
  onSelectAddress: (address: string, coords: Coordinates) => void
  placeholder?: string
  /** Icono a la izquierda, para distinguir recojo de entrega de un vistazo. */
  icon?: keyof typeof Ionicons.glyphMap
  iconColor?: string
  /**
   * Campo a renderizar. Dentro de una hoja arrastrable hay que pasar
   * `BottomSheetTextInput`, si no la hoja no sabe que hay un input enfocado y
   * no se levanta con el teclado.
   */
  InputComponent?: React.ComponentType<TextInputProps>
  /** Para que el contenedor pueda hacerle sitio al desplegable de sugerencias. */
  onFocusChange?: (focused: boolean) => void
}

export const AutocompleteInput = ({
  value,
  onChangeText,
  onSelectAddress,
  placeholder,
  icon,
  iconColor,
  InputComponent = TextInput,
  onFocusChange,
}: AutocompleteInputProps) => {
  const [results, setResults] = useState<AddressResult[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [isFocused, setIsFocused] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const blurRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const requestIdRef = useRef(0)

  useEffect(() => {
    clearTimeout(debounceRef.current)

    // Solo buscamos mientras el usuario escribe en este campo. El texto también
    // llega por geocodificación inversa del punto elegido en el mapa, y eso no
    // debe gastar un request ni abrir el desplegable encima del mapa.
    if (!isFocused || value.trim().length < 3) {
      setResults([])
      setIsSearching(false)
      return
    }

    setIsSearching(true)
    const requestId = ++requestIdRef.current

    debounceRef.current = setTimeout(async () => {
      try {
        const found = await mapsService.autocomplete(value)
        if (requestIdRef.current === requestId) {
          setResults(found)
        }
      } catch {
        if (requestIdRef.current === requestId) setResults([])
      } finally {
        if (requestIdRef.current === requestId) setIsSearching(false)
      }
    }, DEBOUNCE_MS)

    return () => clearTimeout(debounceRef.current)
  }, [value, isFocused])

  useEffect(() => () => clearTimeout(blurRef.current), [])

  const handleFocus = useCallback(() => {
    clearTimeout(blurRef.current)
    setIsFocused(true)
    onFocusChange?.(true)
  }, [onFocusChange])

  const handleBlur = useCallback(() => {
    blurRef.current = setTimeout(() => {
      setIsFocused(false)
      onFocusChange?.(false)
    }, BLUR_GRACE_MS)
  }, [onFocusChange])

  const handleSelect = useCallback((result: AddressResult) => {
    clearTimeout(blurRef.current)
    setIsFocused(false)
    onFocusChange?.(false)
    setResults([])
    onSelectAddress(`${result.mainText}, ${result.secondaryText}`, result.coords)
  }, [onSelectAddress, onFocusChange])

  return (
    <View>
      <View style={styles.inputWrapper}>
        {icon && (
          <Ionicons
            name={icon}
            size={18}
            color={iconColor ?? Colors.textSecondary}
            style={styles.leadingIcon}
          />
        )}
        <InputComponent
          style={[styles.input, icon ? styles.inputWithIcon : null]}
          value={value}
          onChangeText={onChangeText}
          onFocus={handleFocus}
          onBlur={handleBlur}
          placeholder={placeholder}
          placeholderTextColor={Colors.textDisabled}
        />
        {isSearching && <ActivityIndicator size="small" color={Colors.textDisabled} style={styles.spinner} />}
      </View>

      {results.length > 0 && (
        <View style={styles.dropdown}>
          {results.map((result) => (
            <TouchableOpacity accessibilityRole="button"
              key={result.placeId}
              style={styles.resultRow}
              onPress={() => handleSelect(result)}
            >
              <Ionicons name="location-outline" size={16} color={Colors.textSecondary} />
              <View style={styles.resultText}>
                <Text style={styles.resultMain} numberOfLines={1}>{result.mainText}</Text>
                <Text style={styles.resultSecondary} numberOfLines={1}>{result.secondaryText}</Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  inputWrapper: {
    justifyContent: 'center',
  },
  input: {
    ...clay.input,
    width: '100%',
  },
  inputWithIcon: {
    paddingLeft: 42,
  },
  leadingIcon: {
    position: 'absolute',
    left: 16,
    zIndex: 1,
  },
  spinner: {
    position: 'absolute',
    right: 14,
  },
  dropdown: {
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    marginTop: 4,
    overflow: 'hidden',
    ...clayShadow,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  resultText: {
    flex: 1,
  },
  resultMain: {
    ...typography.caption,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  resultSecondary: {
    ...typography.small,
  },
})
