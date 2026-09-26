import './src/lib/cryptoPolyfill'

// `defineTask` tiene que correr al cargar el bundle, antes de que el sistema
// entregue cualquier evento: si se registrara recién al abrir la pantalla del
// repartidor, una actualización de ubicación que despierte la app la
// encontraría sin tarea y la descartaría. Va acá y no en `App`, que se monta
// después.
import './src/tasks/backgroundLocation'

import { registerRootComponent } from 'expo';

import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
