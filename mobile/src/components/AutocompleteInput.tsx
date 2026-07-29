import React, { useState, useRef, useEffect, useCallback } from 'react'
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { mapsService, type AddressResult } from '../services/maps'
import { Colors } from '../theme/colors'
import { clay, typography, radius, clayShadow } from '../theme/claymorphism'
import type { Coordinates } from '../types'

// Nominatim pide fair-use: no bombardear con requests por cada tecla.
const DEBOUNCE_MS = 450

interface AutocompleteInputProps {
  value: string
  onChangeText: (text: string) => void
  onSelectAddress: (address: string, coords: Coordinates) => void
  placeholder?: string
}

export const AutocompleteInput = ({ value, onChangeText, onSelectAddress, placeholder }: AutocompleteInputProps) => {
  const [results, setResults] = useState<AddressResult[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const requestIdRef = useRef(0)

  useEffect(() => {
    clearTimeout(debounceRef.current)

    if (value.trim().length < 3) {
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
  }, [value])

  const handleSelect = useCallback((result: AddressResult) => {
    setResults([])
    onSelectAddress(`${result.mainText}, ${result.secondaryText}`, result.coords)
  }, [onSelectAddress])

  return (
    <View>
      <View style={styles.inputWrapper}>
        <TextInput
          style={styles.input}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={Colors.textDisabled}
        />
        {isSearching && <ActivityIndicator size="small" color={Colors.textDisabled} style={styles.spinner} />}
      </View>

      {results.length > 0 && (
        <View style={styles.dropdown}>
          {results.map((result) => (
            <TouchableOpacity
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
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  resultSecondary: {
    ...typography.small,
  },
})
