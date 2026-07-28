import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { typography } from '../theme/claymorphism'

/**
 * Flag: set to true once you add a Google Maps API key to AndroidManifest.xml
 * <meta-data android:name="com.google.android.geo.API_KEY" android:value="YOUR_KEY"/>
 */
export const MAPS_ENABLED = false

export const MapFallback = ({ style }: { style?: any }) => (
  <View style={[styles.fallback, style]}>
    <Ionicons name="map-outline" size={48} color={Colors.textDisabled} />
    <Text style={styles.fallbackText}>Mapa no disponible</Text>
    <Text style={styles.fallbackHint}>Configura Google Maps API key</Text>
  </View>
)

const styles = StyleSheet.create({
  fallback: {
    flex: 1,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  fallbackText: {
    ...typography.bodyBold,
    color: Colors.textSecondary,
  },
  fallbackHint: {
    ...typography.small,
    color: Colors.textDisabled,
  },
})
