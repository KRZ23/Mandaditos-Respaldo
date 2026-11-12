import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { clay, radius } from '../theme/claymorphism'
import type { DeliveryStatus } from '../types'
import { DELIVERY_STEPS, DELIVERY_STATUS_INDEX } from '../config/deliveryProgress'

interface DeliveryStepIndicatorProps {
  currentStatus: DeliveryStatus
}

export const DeliveryStepIndicator = ({ currentStatus }: DeliveryStepIndicatorProps) => {
  const activeIndex = DELIVERY_STATUS_INDEX[currentStatus]

  return (
    <View style={styles.container}>
      {DELIVERY_STEPS.map((step, index) => {
        const isCompleted = index < activeIndex
        const isActive = index === activeIndex
        const isFuture = index > activeIndex

        return (
          <React.Fragment key={step.key}>
            <View style={styles.step}>
              <View
                style={[
                  styles.circle,
                  isCompleted && styles.circleCompleted,
                  isActive && styles.circleActive,
                  isFuture && styles.circleFuture,
                ]}
              >
                <Ionicons
                  name={isCompleted ? 'checkmark' : step.icon}
                  size={18}
                  color={
                    isCompleted || isActive
                      ? Colors.textPrimary
                      : Colors.textDisabled
                  }
                />
              </View>
              <Text
                style={[
                  styles.label,
                  (isCompleted || isActive) && { color: Colors.textPrimary },
                  isFuture && { color: Colors.textDisabled },
                ]}
              >
                {step.label}
              </Text>
            </View>
            {index < DELIVERY_STEPS.length - 1 && (
              <View
                style={[
                  styles.line,
                  index < activeIndex && styles.lineActive,
                ]}
              />
            )}
          </React.Fragment>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'center',
    paddingVertical: 20,
    paddingHorizontal: 16,
    ...clay.card,
    borderRadius: radius.lg,
  },
  step: {
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  circle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleCompleted: {
    backgroundColor: Colors.success,
  },
  circleActive: {
    backgroundColor: Colors.primary,
  },
  circleFuture: {
    backgroundColor: Colors.surface,
    borderWidth: 2,
    borderColor: Colors.border,
  },
  label: {
    fontSize: 11,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
    textAlign: 'center',
    color: Colors.textSecondary,
  },
  line: {
    flex: 1,
    height: 2,
    backgroundColor: Colors.border,
    marginTop: 12,
    marginHorizontal: 4,
  },
  lineActive: {
    backgroundColor: Colors.success,
  },
})
