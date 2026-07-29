# Ciclo 05 — Screens de Cliente

**Depende de:** Ciclo 04 (auth funcional)
**Habilita:** Ciclo 07 (tracking), Ciclo 09 (pagos)

**Ref:** RF-02, RF-03, RF-04, RF-05

## Tareas

### 5.1 ClientHomeScreen
- Lista de órdenes activas del cliente
- Estado visual de cada orden (PENDING, IN_TRANSIT, DELIVERED, etc.)
- Pull-to-refresh
- Botón flotante "Nuevo Mandado" → navega a CreateErrand
- Card con resumen: destino, repartidor asignado, estado, monto

### 5.2 CreateErrandScreen
- Formulario:
  - Descripción del producto a comprar
  - Dirección de compra (pickup) con autocompletado (Nominatim/OSM, ver Ciclo 14)
  - Dirección de entrega (delivery) con autocompletado
  - Presupuesto estimado (input numérico, máximo 100 PEN)
- Preview en mapa de las 2 ubicaciones
- Botón "Solicitar Mandado" → llama a `orderStore.createOrder()`
- Confirmación y redirección a TrackingScreen

### 5.3 TrackingScreen
- Mapa con:
  - Pin de pickup (ámbar #FFB020)
  - Pin de delivery (teal #00BFA6)
  - Pin del repartidor en tiempo real (coral #FF6B40)
  - Ruta calculada entre origen y destino
- Barra de estado del pedido (PENDING → ASSIGNED → IN_TRANSIT → DELIVERED)
- Info del repartidor (nombre, foto, vehículo)
- Botón "Confirmar Recibido" cuando el estado es DELIVERED
  - Al confirmar → gatilla captura de Stripe (RF-04)

### 5.4 ClientProfileScreen
- Datos personales (nombre, email, teléfono)
- Historial de mandados completados
- Calificaciones dadas a repartidores
- Botón de cerrar sesión

### 5.5 Componentes compartidos
- **OrderStatusBadge** — badge con color según estado
- **MapPreview** — mapa embebido con 2 puntos
- **AutocompleteInput** — input con autocompletado (Nominatim/OSM, ver Ciclo 14)
- **DriverInfoCard** — card con info del repartidor
- **EmptyState** — estado vacío para listas

### Criterio de aceptación
- Flujo completo: crear mandado → ver en mapa → tracking → confirmar entrega
- Autocompletado de direcciones funcional
- Mapa muestra pines con colores de la paleta
- Pull-to-refresh en home

**[SKILL]:** react-native-expert, ui-design-system

---

## Implementación real (5.2 y 5.5, cerrado tras Ciclo 14)

5.2 y 5.5 quedaron marcados ✅ en `_index.md` desde el arranque del proyecto, pero
`CreateErrandScreen` solo generaba coordenadas fake al escribir 5+ caracteres — sin
autocomplete ni mapa real, sin llamar a `mapsService` (que a su vez era puro stub). Se
cerró de verdad recién junto con la migración de mapas del Ciclo 14:

- **`AutocompleteInput`** (`src/components/AutocompleteInput.tsx`) — debounce 450ms,
  llama `mapsService.autocomplete()` (Nominatim), dropdown de resultados, descarta
  responses obsoletas de requests en vuelo (race condition al tipear rápido).
- **`MapPreview`** (`src/components/MapPreview.tsx`) — mapa MapLibre real con 2 pines
  (compra/entrega), reusa los wrappers de `MapViewSafe.tsx` del Ciclo 14.
- **`AddressResult`** (`src/services/maps.ts`) — se le agregó `coords: Coordinates`
  para no tener que geocodificar de nuevo al seleccionar una sugerencia (Nominatim ya
  devuelve lat/lon en el mismo request de autocomplete).
- **Bug arreglado de paso**: `orderStore.ts` tenía su propio `CreateOrderInput`
  duplicado del de `orderService.ts`, sin `pickupCoordinates`/`deliveryCoordinates` —
  el backend y `orderService.create()` ya soportaban esos campos, pero el store los
  descartaba antes de llegar ahí. Pedidos nuevos ahora sí guardan lat/lng real en
  `orders.pickup_lat/lng` y `delivery_lat/lng` (antes siempre quedaban `NULL`).
- **Bug de tipos arreglado**: `CreateErrandScreen` navega a `Payment`, que vive como
  hermano de `ClientTabs` en el stack raíz (`RootNavigator.tsx`), no dentro del tab
  navigator de `ClientTabs`. El tipo de `useNavigation` usaba solo
  `BottomTabNavigationProp<ClientTabParamList>`, que no conoce pantallas del stack
  padre — cambiado a `CompositeNavigationProp<BottomTabNavigationProp<...>,
  NativeStackNavigationProp<RootStackParamList>>`, patrón estándar de React Navigation
  para navegar desde un tab a una pantalla del stack contenedor.
