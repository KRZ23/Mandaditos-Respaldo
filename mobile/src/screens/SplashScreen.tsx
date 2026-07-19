import React from 'react'
import { View, Text, ActivityIndicator, StyleSheet } from 'react-native'
import { Colors } from '../theme/colors'
import { typography } from '../theme/claymorphism'

export const SplashScreen = () => {
  return (
    <View style={styles.container}>
      <Text style={styles.logo}>Mandaditos</Text>
      <ActivityIndicator size="large" color={Colors.primary} />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: {
    ...typography.display,
    marginBottom: 24,
  },
})
