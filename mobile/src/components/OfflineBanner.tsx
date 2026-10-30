import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { radius } from '../theme/claymorphism'

interface OfflineBannerProps {
  isConnected: boolean
  pendingCount?: number
}

export const OfflineBanner = ({ isConnected, pendingCount = 0 }: OfflineBannerProps) => {
  if (isConnected && pendingCount === 0) return null

  return (
    <View style={[styles.banner, isConnected ? styles.bannerSyncing : styles.bannerOffline]}>
      <Ionicons
        name={isConnected ? 'sync-outline' : 'cloud-offline-outline'}
        size={18}
        color={isConnected ? Colors.warning : Colors.textPrimary}
      />
      <Text style={[styles.text, isConnected && { color: Colors.warningText }]}>
        {isConnected
          ? `Sincronizando ${pendingCount} cambio(s)...`
          : 'Sin conexión — los datos se sincronizarán automáticamente'}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: radius.md,
  },
  bannerOffline: {
    backgroundColor: Colors.error,
  },
  bannerSyncing: {
    backgroundColor: Colors.warning + '15',
  },
  text: {
    fontSize: 13,
    color: Colors.textPrimary,
    fontFamily: 'NunitoSans_500Medium',
    fontWeight: '500',
    flex: 1,
  },
})
