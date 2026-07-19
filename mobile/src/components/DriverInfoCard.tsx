import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { clay, clayShadow, radius } from '../theme/claymorphism'

interface DriverInfoCardProps {
  driverName: string
  driverPhone?: string
  vehicleType?: string
  rating?: number
}

export const DriverInfoCard = ({
  driverName,
  driverPhone,
  vehicleType,
  rating,
}: DriverInfoCardProps) => {
  return (
    <View style={styles.card}>
      <Ionicons name="person-circle-outline" size={48} color={Colors.primary} />
      <View style={styles.info}>
        <Text style={styles.name}>{driverName}</Text>
        {driverPhone && <Text style={styles.detail}>{driverPhone}</Text>}
        {vehicleType && <Text style={styles.detail}>{vehicleType}</Text>}
        {rating !== undefined && (
          <View style={styles.ratingRow}>
            <Ionicons name="star" size={14} color={Colors.warning} />
            <Text style={styles.ratingText}>{rating.toFixed(1)}</Text>
          </View>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    ...clayShadow,
  },
  info: {
    marginLeft: 12,
    flex: 1,
  },
  name: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  detail: {
    fontSize: 14,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  ratingText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.warning,
    marginLeft: 4,
  },
})
