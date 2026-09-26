// ============================================================
// Config dinámica: lo que no puede ser igual en desarrollo y en producción
// ============================================================
// `app.json` sigue siendo la configuración base y la fuente de verdad de todo
// lo demás. Expo la lee primero, la normaliza y se la pasa a este archivo como
// `config`; acá solo se sobrescribe lo que depende del entorno.
//
// Hoy hay una sola cosa así, y es de seguridad.

/**
 * Perfil con el que EAS está compilando. En un `expo start` o un
 * `expo run:android` local no existe, y ahí sí queremos el modo permisivo:
 * es el caso de apuntar al backend de la LAN por HTTP.
 */
const perfil = process.env.EAS_BUILD_PROFILE
const esCompilacionDistribuible = perfil === 'preview' || perfil === 'production'

module.exports = ({ config }) => ({
  ...config,
  android: {
    ...config.android,
    // `usesCleartextTraffic` habilita HTTP sin cifrar. En desarrollo hace falta
    // para pegarle al backend en `http://192.168.x.x:3000`; en un APK que sale
    // de la máquina es un agujero: cualquiera en la misma red lee y modifica el
    // tráfico, JWT incluidos. Y contradice lo que se declare en el formulario
    // de Seguridad de los Datos de Play sobre cifrado en tránsito.
    usesCleartextTraffic: !esCompilacionDistribuible,
  },
})
