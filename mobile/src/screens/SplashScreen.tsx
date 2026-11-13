import React from 'react'
import { View, StyleSheet } from 'react-native'

import { Colors } from '../theme/colors'
/**
 * Pantalla del navegador mientras se restaura la sesión.
 *
 * Queda debajo del splash animado (`components/splash`), que es la ÚNICA
 * pantalla de arranque: se queda encima hasta que la sesión vuelve, así que
 * esta no se llega a ver. Por eso es solo el fondo blanco del splash, sin logo
 * ni indicador. Antes mostraba el imagotipo con un spinner y, con la sesión
 * lenta, aparecía como un segundo splash distinto al animado.
 */
export const SplashScreen = () => <View style={styles.container} />

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.white,
  },
})
