const { getDefaultConfig } = require('expo/metro-config')

// El alias `react-native-maps` → web/mapsMock.js murió con la migración a
// MapLibre (ciclo 14): ese paquete ya no existe. En web, MAPS_ENABLED es false
// y las pantallas caen a MapFallback, sin necesidad de mock alguno.
module.exports = getDefaultConfig(__dirname)
