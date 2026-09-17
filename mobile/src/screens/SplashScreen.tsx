import React from 'react'
import { View, Image, ActivityIndicator, StyleSheet } from 'react-native'
import { Colors } from '../theme/colors'

/**
 * El logo sale de `assets/logo-lockup.png`, la marca vigente. Antes dibujaba
 * `LOGO_FULL_XML` de `assets/brandSvg`, que es el logotipo anterior —el
 * repartidor corriendo sobre fondo oscuro—, así que el icono de la app y la
 * pantalla de arranque mostraban dos marcas distintas.
 */
export const SplashScreen = () => {
  return (
    <View style={styles.container}>
      <Image source={require('../../assets/logo-lockup.png')} style={styles.logo} />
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
    // Relación del lockup: 806x1024.
    width: 200,
    height: 254,
    resizeMode: 'contain',
    marginBottom: 32,
  },
})
