# Ciclo 14 — Migración de mapas: Google Maps → MapLibre + OpenFreeMap

**Depende de:** Ciclo 11 (Build expo-dev-client, aún ⏳ Pendiente — esta migración lo hace obligatorio, ya no opcional)

## Motivo

`react-native-maps` nunca funcionó en este proyecto: `MAPS_ENABLED` estaba hardcodeado en `false` en
`MapViewSafe.tsx` porque el proveedor Android de react-native-maps exige una API key de Google Maps
con facturación habilitada, y Google Cloud exige un prepago obligatorio (S/100) que el proyecto
(independiente, sin presupuesto para eso) no puede asumir. MapLibre GL Native + OpenFreeMap son
gratuitos, sin API key, sin tarjeta de crédito, y renderizan igual en Android y iOS (un solo motor,
no "Apple Maps en iOS / algo distinto en Android").

Además, `src/services/maps.ts` (geocode, reverseGeocode, calculateRoute, calculateDistance,
autocomplete) eran puros stubs con datos fake — nada lo consumía todavía, así que se reescribieron
en el mismo ciclo sin riesgo para pantallas existentes.

## Paquetes

| Paquete | Acción | Versión |
|---|---|---|
| `@maplibre/maplibre-react-native` | agregado | `^11.3.6` |
| `@mapbox/polyline` | agregado (decodifica el polyline de OSRM) | última |
| `@types/mapbox__polyline` | agregado (dev) | última |
| `expo-dev-client` | ya presente en package.json, ahora registrado en `app.json > plugins` | `~56.0.20` |
| `react-native-maps` | eliminado (código muerto, nunca se ejecutó) | — |

## `app.json`

`plugins` ahora incluye `"@maplibre/maplibre-react-native"` (agregado automáticamente por
`expo install`) y `"expo-dev-client"`. Sin props de configuración iniciales.

## Cambio de flujo de desarrollo — IMPORTANTE

MapLibre React Native **no funciona en Expo Go** (requiere módulo nativo). A partir de este ciclo:
- `npx expo prebuild --clean` genera `android/`/`ios/` con MapLibre enlazado.
- Iteración diaria: `npx expo start --dev-client` (ya no `expo start` a secas).
- Build de Android: `npx expo run:android` (local, esta máquina tiene Linux) o
  `eas build --profile development --platform android`.
- Build de iOS: **requiere Mac con Xcode** — no es posible desde esta máquina Linux. Usar
  `eas build --profile development --platform ios` (requiere cuenta de Apple Developer para
  registrar el dispositivo, aunque sea build de desarrollo — costo/proceso aparte del problema de
  Google Cloud, pendiente de planificar). No existe `eas.json` todavía — crear con perfil
  `development` mínimo cuando se llegue a ese paso.

## Estilo de mapa (OpenFreeMap)

| Variable | Uso | Valor por defecto |
|---|---|---|
| `EXPO_PUBLIC_MAP_STYLE_URL` | Style URL de MapLibre (`mapStyle` prop) | `https://tiles.openfreemap.org/styles/liberty` |

Sin API key, sin límite de requests documentado por OpenFreeMap. Cambiar de estilo o pasar a
self-hosting = cambiar `.env`, no código (mismo principio del Ciclo 13).

## `src/components/MapViewSafe.tsx`

Primitivas de bajo nivel. Exporta:
- `MAPS_ENABLED` (`Platform.OS !== 'web'` — MapLibre no tiene renderer web)
- `MAP_STYLE_URL`
- `MapView`/`Camera`/`Marker` (re-exportados de la librería)
- `MapPin` (reemplaza `pinColor`), `RoutePolyline` (reemplaza `Polyline`)
- `toLngLat(coord)` — MapLibre usa `[longitude, latitude]`, al revés del tipo `Coordinates` de la app
- `fitCameraToPoints(camera, points, duration)` — encuadra varios puntos con `fitBounds`
- `MapFallback` (se mantiene, para el target `web`)

Detalles que MapLibre impone y hay que respetar:
- **`RoutePolyline` recibe `id` obligatoriamente único por mapa.** MapLibre indexa sources y layers
  por id; con los ids hardcodeados, dos polilíneas en el mismo mapa colisionaban.
- **Descarta trazados de menos de 2 puntos.** Un LineString de GeoJSON exige 2+; con uno solo,
  MapLibre nativo tira `A line string must have two or more coordinate points` (pasaba con la
  primera coordenada GPS del repartidor).
- **La cámara no tiene prop `region` reactivo.** Se mueve por ref: `easeTo` para seguir al
  repartidor, `fitBounds` para encuadrar el trayecto. `fitCameraToPoints` cae a `easeTo` con zoom
  fijo cuando los puntos casi coinciden, porque `fitBounds` sobre un rectángulo degenerado da un
  zoom inservible.

## `src/components/DeliveryMap.tsx`

Mapa de negocio, compartido por `TrackingScreen` (cliente) y `ActiveDeliveryScreen` (driver), que
antes duplicaban el JSX, el `cameraRef` y el effect de encuadre. Encapsula cámara, pines y
polilíneas.

Comportamiento de la cámara: con posición del repartidor la sigue; sin ella encuadra el trayecto
compra → entrega (antes quedaba fija en Piura, y un pedido en Trujillo se veía fuera de cuadro).

Los pines solo se renderizan si el pedido tiene coordenadas — antes caían a `?? PIURA_REGION` y
dibujaban pines falsos en Piura.

| Prop | Uso |
|---|---|
| `storeCoords` / `deliveryCoords` / `currentLocation` | pines; `null` = no se dibuja |
| `trail` | rastro GPS ya recorrido |
| `trailStyle` | el rastro es protagonista para el cliente (coral sólido, default) y contexto para el driver, que pasa `{ color: textDisabled, dashed: true }` para que no compita con las rutas |
| `routeToStore` / `routeToDelivery` | tramos navegables (solo los usa el driver) |

Ambas pantallas tienen un botón para abrirlo a pantalla completa en un `Modal` — el mapa del driver
vive dentro de un `ScrollView` y quedaba cortado, difícil de manipular.

## Rutas navegables del repartidor

`useNavigationRoute(origin, destination)` (`src/hooks/useNavigationRoute.ts`) calcula el trazado con
`mapsService.calculateRoute` y lo mantiene al día mientras el origen se mueve.

**Recalcula solo si cambia el destino o si el origen se movió más de 150 m.** El demo server de OSRM
admite ~1 req/s y el GPS emite cada 7 s o cada 10 m (varias veces por segundo en moto); sin ese
throttle lo estaríamos abusando.

Dos tramos, con los mismos colores que los pines y la tarjeta de direcciones:

| Tramo | Color | Origen → destino |
|---|---|---|
| hacia la compra | ámbar (`mapStore`) | repartidor → tienda, solo antes de llegar a la tienda |
| hacia la entrega | teal (`mapDelivery`) | tienda → entrega mientras va a comprar; repartidor → entrega una vez que salió con el producto |

El cliente no calcula rutas navegables: serían llamadas extra a OSRM por cada cliente mirando su
pedido, y ya ve la posición del repartidor en vivo.

### La ruta no es la más corta

OSRM optimiza por `weight_name: "routability"` — tiempo de viaje ajustado por tipo de vía, no
distancia. Y **el demo server ignora el perfil de la URL**: `/driving/`, `/bike/` y `/foot/`
devuelven resultado idéntico (verificado), porque solo tiene cargado el perfil de auto. Para una app
de delivery en moto eso importa: puede evitar pasajes o vías peatonales que una moto sí usaría.
Tampoco hay tráfico en tiempo real (velocidades estáticas de OSM) ni rutas alternativas.

Perfiles reales de moto/bici requieren salir del demo server — ver el camino de upgrade a
OpenRouteService más abajo.

## `src/services/maps.ts` — reemplazo de los 5 stubs

| Método | Fuente real | Endpoint |
|---|---|---|
| `geocode` | Nominatim | `GET https://nominatim.openstreetmap.org/search?q=...&format=json&limit=1&countrycodes=pe` |
| `reverseGeocode` | Nominatim | `GET https://nominatim.openstreetmap.org/reverse?lat=...&lon=...&format=json&addressdetails=1` |
| `autocomplete` | Nominatim | `GET .../search?q=...&format=json&limit=5&countrycodes=pe&addressdetails=1` |
| `calculateRoute` | OSRM demo server | `GET https://router.project-osrm.org/route/v1/driving/{lon1},{lat1};{lon2},{lat2}?overview=full&geometries=polyline` |
| `calculateDistance` | cálculo local (Haversine) | sin red |

Interfaces `IMapsService`/`RouteInfo`/`AddressResult` **conservan su forma original**; a
`AddressResult` se le agregó `coords` para no geocodificar de nuevo al elegir una sugerencia
(Nominatim ya devuelve lat/lon en el mismo request de autocomplete). La clase pasó a
`FreeMapsService`.

También exporta `decodePolyline(encoded)` (OSRM devuelve polyline codificado, precisión 5) y
`haversineMeters(a, b)`, que usa el throttle por distancia de `useNavigationRoute`.

### Límites y advertencias (verificados contra las políticas oficiales)

- **Nominatim**: máx. 1 req/seg, `User-Agent` real obligatorio (ya seteado en el código, no el
  default de la librería HTTP), atribución "© OpenStreetMap contributors" visible donde se muestren
  resultados, autocomplete debe llevar debounce (≥400ms) cuando se conecte a una UI — Nominatim
  clasifica requests periódicos sin debounce como "bulk geocoding" y los desalienta explícitamente.
- **OSRM demo server**: máx. 1 req/seg, **"restricted to reasonable, non-commercial use-cases"** (cita
  textual de la política oficial) y "no guarantees wrt. uptime, latency, or data updates". Mandaditos
  es un servicio comercial → **este endpoint es solo para desarrollo/staging, nunca para producción.**
  Camino de upgrade documentado: OpenRouteService (openrouteservice.org), tier gratuito de 2000
  requests/día, requiere registro gratuito pero sin tarjeta de crédito. Cambio limitado a la
  implementación de `calculateRoute`/`calculateDistance`, misma interfaz.

## Criterio de aceptación

- `TrackingScreen` y `ActiveDeliveryScreen` renderizan un mapa real (tiles de OpenFreeMap visibles) en
  un build de dev-client instalado en un dispositivo Android físico o emulador.
- El pin del repartidor y la polyline de ruta se mueven en tiempo real siguiendo `driverLocation` /
  `currentLocation` de los hooks existentes (`useClientTracking`, `useDriverGps`) — sin tocar la
  lógica de esos hooks.
- `mapsService.geocode('Plaza de Armas, Piura')` devuelve coordenadas reales de Piura (no un hardcode
  fijo).
- `npm ls react-native-maps` no devuelve resultados.
- Un pedido fuera de Piura (ej. Trujillo) se ve encuadrado, no con la cámara fija en Piura.
- El repartidor ve dos tramos de distinto color (ámbar hacia la compra, teal hacia la entrega) y
  puede abrir el mapa a pantalla completa desde el botón de la esquina superior izquierda.
- Con una sola coordenada GPS no aparece `A line string must have two or more coordinate points` en
  los logs de MapLibre.
- iOS: build vía EAS (no local, sin Mac disponible) renderiza el mismo estilo de mapa que Android.
