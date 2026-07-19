import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { typography, clayShadow, radius } from '../theme/claymorphism'

interface Props {
  isOnline: boolean
  queueSize: number
  isSyncing: boolean
}

export const OfflineQueueBanner = ({ isOnline, queueSize, isSyncing }: Props) => {
  if (isOnline && queueSize === 0 && !isSyncing) return null

  const getMessage = () => {
    if (isSyncing) return `Sincronizando ${queueSize} pedido${queueSize !== 1 ? 's' : ''}...`
    if (!isOnline && queueSize > 0) return `${queueSize} pedido${queueSize !== 1 ? 's' : ''} pendiente${queueSize !== 1 ? 's' : ''}`
    if (!isOnline) return 'Sin conexión'
    return ''
  }

  const message = getMessage()
  if (!message) return null

  return (
    <View style={[styles.banner, isOnline ? styles.bannerSync : styles.bannerOffline]}>
      <Ionicons
        name={isSyncing ? 'sync-outline' : (isOnline ? 'wifi' : 'cloud-offline-outline')}
        size={16}
        color={isOnline ? Colors.success : Colors.warning}
      />
      <Text style={[styles.text, { color: isOnline ? Colors.success : Colors.warning }]}>
        {message}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginHorizontal: 16,
    marginTop: 8,
    borderRadius: radius.md,
    ...clayShadow,
  },
  bannerOffline: {
    backgroundColor: '#FFB02015',
  },
  bannerSync: {
    backgroundColor: '#00BFA615',
  },
  text: {
    ...typography.small,
  },
})
