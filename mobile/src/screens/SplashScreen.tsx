import React from 'react'
import { View, ActivityIndicator, StyleSheet } from 'react-native'
import { SvgXml } from 'react-native-svg'
import { Colors } from '../theme/colors'
import { LOGO_FULL_XML } from '../assets/brandSvg'

export const SplashScreen = () => {
  return (
    <View style={styles.container}>
      <View style={styles.logoWrapper}>
        <SvgXml xml={LOGO_FULL_XML} width={252} height={182} />
      </View>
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
  logoWrapper: {
    borderRadius: 14,
    overflow: 'hidden',
    marginBottom: 32,
  },
})
