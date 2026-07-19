import React from 'react'
import { View, Text, StyleSheet } from 'react-native'

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#1C2333',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    overflow: 'hidden',
  },
  text: {
    color: '#9BA3B5',
    fontSize: 12,
  },
})

function Placeholder({ style, children, ...props }) {
  return (
    <View style={[styles.container, style, { minHeight: 200 }]} {...props}>
      {children || <Text style={styles.text}>Mapa (web mock)</Text>}
    </View>
  )
}

export const MapView = Placeholder
export const Marker = ({ children }) => children || null
export const Polyline = () => null
export const Polygon = () => null
export const Circle = () => null
export const Callout = ({ children }) => children
export const Animated = { MapView: Placeholder, Marker: ({ children }) => children || null }
export const PROVIDER_GOOGLE = 'google'
export const UrlTile = () => null
export const Heatmap = () => null
export const Geojson = () => null
export const Overlay = () => null
export default { MapView: Placeholder, Marker: ({ children }) => children || null }
