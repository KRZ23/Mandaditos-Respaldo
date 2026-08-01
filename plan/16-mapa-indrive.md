# Ciclo 16 — Pedido sobre el mapa (estilo inDrive)

**Depende de:** Ciclo 14 (MapLibre + OpenFreeMap) y, para poder verlo, del Ciclo 11 (build de dev-client).

## Motivo

La paleta y el lenguaje claymorphism estaban bien; lo que fallaba era la disposición. El cliente entraba al tab
**Inicio** y veía una lista de pedidos; para pedir algo tenía que ir al tab **Pedir**, un formulario con scroll
donde el mapa era una tarjeta de 140 px que **solo aparecía después** de haber elegido ambas direcciones
escribiéndolas. El mapa era el resultado del formulario, no la herramienta para llenarlo: no existía forma de
tocar el mapa para elegir un punto (cero `onPress`/`onRegionChange`/`draggable` en todo `mobile/src`).

Además, si el cliente escribía una dirección sin elegir una sugerencia del autocompletado, el pedido se creaba
**sin coordenadas** (`pickupLat`/`pickupLng` nulos), porque cada tecla hacía `setPickupCoords(null)`.

Ahora el cliente abre la app y ya está sobre el mapa eligiendo el punto de compra.

## El pin no se arrastra: se arrastra el mapa

`Marker` de `@maplibre/maplibre-react-native@11.3.6` **no tiene `draggable`** (props reales: `lngLat`, `anchor`,
`offset`, `onPress`, `selected`). El arrastre solo existe en `ViewAnnotation`, que en Android rasteriza la vista
a un bitmap.

Se implementó el patrón que usan inDrive, Uber y Yango: **el pin queda clavado al centro y el mapa se mueve por
debajo**. Se siente igual que arrastrar el punto, no depende del hit-test de una vista chica y el dedo nunca tapa
el lugar exacto que se está eligiendo.

## Hoja inferior arrastrable

`@gorhom/bottom-sheet` v5, con dos posiciones de reposo por paso (`32%`/`62%` al elegir punto, `48%`/`88%` en
detalles): se baja para ver el mapa completo y se sube para las sugerencias o el formulario. Al enfocar el
buscador sube sola, para que el desplegable no quede cortado.

Paquetes nuevos, con las versiones que el SDK 56 declara en `bundledNativeModules.json`:

| Paquete | Versión | Por qué |
|---|---|---|
| `@gorhom/bottom-sheet` | `^5.2.14` | la hoja |
| `react-native-gesture-handler` | `~2.31.1` | gestos (peer de la hoja) |
| `react-native-reanimated` | `4.3.1` | animación en el hilo de UI (peer de la hoja) |
| `react-native-worklets` | `0.8.3` | requerido por Reanimated 4 |

Notas de instalación:

- **No hace falta `babel.config.js`.** `babel-preset-expo` del SDK 56 agrega `react-native-worklets/plugin`
  solo por detectar el paquete instalado (`configs/expo.js`).
- **No hace falta tocar `newArchEnabled`.** RN 0.85 ya no trae arquitectura legacy, que es lo único que
  Reanimated 4 no soporta.
- `App.tsx` se envuelve en `GestureHandlerRootView`; sin eso la hoja no recibe gestos en Android.
- Son dos módulos nativos más: exigen `expo prebuild` y un dev-client nuevo — el mismo que ya pedía MapLibre.
- La hoja **no** maneja el teclado con `KeyboardAvoidingView`: lo hace ella con `keyboardBehavior="interactive"`,
  y poner las dos cosas desplaza el contenido doble. Por eso los campos de texto de dentro se renderizan con
  `BottomSheetTextInput` (`AutocompleteInput` y `ErrandDetailsSheet` reciben el componente por prop
  `InputComponent`, para seguir sirviendo también fuera de una hoja).

## Flujo

Tres pasos sobre el mismo mapa, sin cambiar de pantalla:

| Paso | Pin | Qué pide la hoja inferior |
|---|---|---|
| `pickup` | ámbar (`mapStore`) | dirección de compra (autocompletado + arrastre del mapa) |
| `delivery` | teal (`mapDelivery`) | dirección de entrega; arriba, la compra ya fijada y tocable para corregir |
| `details` | sin pin | descripción, presupuesto, tarifa y total, con la ruta OSRM dibujada |

Al abrir, el punto de compra ya está en la ubicación del dispositivo con su dirección resuelta: pedir un mandado
en el mismo sitio donde uno está no requiere tocar nada más que el CTA.

## Autocompletado: sigue vivo, ahora en los dos sentidos

- **mapa → texto**: al soltar el mapa, `useReverseGeocode` resuelve la dirección del punto y rellena el campo.
- **texto → mapa**: al elegir una sugerencia, la cámara vuela a `AddressResult.coords` (Nominatim ya las
  devuelve en el mismo request del autocomplete, sin geocodificar de nuevo).

El bucle entre ambos se corta con el flag `userInteraction` de `ViewStateChangeEvent`: `onCenterSettled` solo
emite cuando el mapa lo movió el usuario, nunca cuando lo movimos nosotros. Sin eso, elegir una sugerencia
disparaba una geocodificación inversa que pisaba la etiqueta elegida con el `display_name` crudo de Nominatim.

`AutocompleteInput` solo busca **mientras el campo está enfocado**, si no cada arrastre del mapa habría gastado
también un request de búsqueda. El desplegable se cierra con 150 ms de gracia tras el blur: sin ese margen, el
toque sobre una sugerencia se perdía porque la fila desaparecía antes de que llegara el `onPress`.

## Límites de Nominatim y OSRM

Los mismos del ciclo 14, y este flujo los toca mucho más seguido:

- Geocodificación inversa con **debounce de 600 ms** y **omitida si el punto se movió menos de 15 m**. Arrastrar
  el mapa emite coordenadas a ritmo de frame; sin ese filtro sería bulk geocoding.
- La ruta (OSRM) se calcula **solo en el paso de detalles**, con los dos puntos ya fijos — nunca durante el
  arrastre.
- Atribución de OpenStreetMap reposicionada a la esquina superior derecha (`attributionPosition`): por defecto
  caía debajo de la hoja inferior, o sea invisible.

## Archivos

| Archivo | Acción |
|---|---|
| `src/components/CenterPinMap.tsx` | nuevo — mapa a pantalla completa con pin fijo al centro |
| `src/hooks/useReverseGeocode.ts` | nuevo — punto → dirección, con debounce y filtro por distancia |
| `src/hooks/useDeviceLocation.ts` | nuevo — permiso + posición del **cliente** (antes solo la pedía el repartidor) |
| `src/hooks/useRoutePreview.ts` | nuevo — trazado e info de OSRM (extraído de `MapPreview`) |
| `src/store/errandDraftStore.ts` | nuevo — borrador del mandado |
| `src/components/ErrandDetailsSheet.tsx` | nuevo — absorbe el formulario de `CreateErrandScreen` |
| `src/screens/client/HomeScreen.tsx` | reescrito — es el mapa |
| `src/screens/client/MyErrandsScreen.tsx` | nuevo — la lista que estaba en `HomeScreen` |
| `src/components/AutocompleteInput.tsx` | búsqueda condicionada al foco, icono e `InputComponent` opcionales |
| `App.tsx` | envuelto en `GestureHandlerRootView` |
| `src/components/MapViewSafe.tsx` | expone `PIURA_CENTER`, `fromLngLat`, tipo `MapRef` |
| `src/screens/client/CreateErrandScreen.tsx` | eliminado |
| `src/components/MapPreview.tsx` | eliminado (sin consumidores) |
| `web/mapsMock.js` + alias de `metro.config.js` | eliminados (código muerto desde el ciclo 14) |

Tabs del cliente: **Pedir** (el mapa) · **Mis Mandados** · **Seguimiento** · **Perfil**. La clave
`CreateErrand` de `ClientTabParamList` pasó a `MyErrands`.

### Detalles que hay que respetar si se toca esto

- El overlay del pin va con **`pointerEvents="none"`**. Si recibe toques, el mapa deja de arrastrarse justo donde
  el usuario está apuntando.
- La hoja tapa la parte de abajo, así que el centro de la pantalla **no** es el centro visible del mapa. El alto
  que tapa sale del `onChange` de la hoja (`containerHeight - position`, donde `position` es la Y de su borde
  superior) y se pasa como `contentInset={{ bottom }}`, que es lo que alinea el "centro" de MapLibre con el pin.
  Se recalcula al soltar la hoja, no durante el arrastre: seguir el gesto frame a frame sería sacudir el mapa
  para nada, porque nadie coloca el pin mientras arrastra la hoja. Si en algún dispositivo no cuadrara, la
  salida garantizada es `MapRef.unproject([x, y])` sobre el píxel exacto del pin.

### Bug encontrado: el pin "se va hacia arriba"

El pin (overlay) y la cámara (MapLibre) dependen de la misma `bottomInset`, pero se mueven de forma
**asíncrona**: el pin sigue a la hoja al instante (es un estilo), mientras que la cámara solo respeta el
`contentInset` **al momento de animar**. Cada vez que la hoja cambiaba de posición —cambio de paso, el arranque
con `sheetHeight` por defecto hasta que llega el `onChange`, el teclado, volver al tab— el punto bajo el pin
quedaba en un píxel distinto al centro de la cámara y **el pin quedaba arriba, apuntando a cualquier lado**.

Fix en `CenterPinMap.tsx`: se guarda la coordenada bajo el pin (`lastCenterRef`, actualizada en cada
`onRegionDidChange`); cuando `bottomInset` cambia ≥ 4 px, con pin visible y mapa en reposo, tras 250 ms de
debounce (la animación de la hoja) se re-centra la cámara con `easeTo` a esa coordenada, **sin cambiar el
zoom**. En el paso `details` no corre (no hay pin y el `fitBounds` de la ruta es el que manda). El
`userInteraction=false` del `easeTo` garantiza que no se dispare `onCenterSettled` ni geocodificación inversa.

### Bug encontrado: el pin desaparece al volver de otra pestaña

El mismo `bottomInset`, por el otro extremo. El área del pin va de `top: 0` a `bottom: bottomInset`, o sea
mide `containerHeight - sheetHeight`. Con `keyboardBehavior="interactive"` la hoja sube **por encima de su
snap point** cuando aparece el teclado: `position` se acerca a 0, `sheetHeight` al alto del contenedor, y esa
área **colapsa a cero con el pin clipeado**. No reaparece al cambiar de pestaña y volver porque
`@gorhom/bottom-sheet` no vuelve a emitir `onChange` si no cambió de posición — el `sheetHeight` inflado se
queda pegado en el estado.

Fix en `HomeScreen.tsx`: el pin, el `contentInset` del mapa y el botón de ubicación usan `mapInset`, que limita
`sheetHeight` al 62% del contenedor (el snap point más alto de la selección). En reposo no cambia nada; solo
evita que el teclado deje el mapa sin área visible.

- El borrador vive en un store, no en la pantalla: con el mapa como tab de inicio, ir a mirar los pedidos y
  volver no puede borrar el punto recién elegido.
- **El pin manda sobre las coordenadas.** El texto del campo es una etiqueta; escribir a mano ya no anula las
  coordenadas (que era el origen de los pedidos sin `pickupLat`).

## Simplificación de la navegación

En inDrive la pantalla principal **es** el mapa y el viaje en curso no vive en una pestaña aparte: aparece como
estado sobre el mismo mapa. Dos ajustes en esa dirección:

- **El seguimiento deja de ser un destino permanente.** La pestaña solo se muestra cuando algún pedido está en
  `ASSIGNED`, `PURCHASING`, `IN_TRANSIT` o `DELIVERED` (`selectHasTrackableOrder`). Mientras el pedido busca
  repartidor no hay posición que mostrar. La ruta sigue registrada —se oculta con `tabBarButton: () => null`,
  no se desregistra— porque "Mis Mandados" navega a ella para ver el estado, editar la tarifa o cancelar.
- **Los cancelados desaparecen de la lista.** El servidor los borra, pero `selectVisibleOrders` los filtra
  igual: cubre la ventana entre cancelar y refrescar, y el caso de que cancele la otra parte. El historial del
  perfil ya filtraba por `COMPLETED_CONFIRMED`, así que ahí no aparecían.

Ambos selectores viven en `orderStore`. `selectVisibleOrders` devuelve un array nuevo por llamada y **exige
`useShallow`**; `selectHasTrackableOrder` devuelve un booleano y no lo necesita.

## Áreas seguras

`react-native-safe-area-context` estaba instalado pero sin un solo uso: todos los encabezados llevaban
`paddingTop` fijo (52/60/80), que en un notch alto deja el contenido pegado a la barra de estado. Ahora
`App.tsx` monta `SafeAreaProvider` (sin él los insets salen en cero) y cada pantalla aplica
`insets.top + margen`: 16 en los encabezados normales, 32 en los perfiles, que llevan avatar centrado. El
`ChatInput` usa `insets.bottom` para no quedar bajo la barra de gestos, y la tarjeta superior del mapa usa
`insets.top` porque flota sobre la barra de estado.

## Web

MapLibre no tiene renderer web (`MAPS_ENABLED === false`). En ese target no se monta la hoja arrastrable —sin
mapa debajo no hay nada que despejar— sino un panel fijo a pantalla completa sobre `MapFallback`, y el pedido se
completa solo con el autocompletado.

## Criterio de aceptación

- Al abrir la app como cliente, el mapa ocupa la pantalla, centrado en la ubicación del dispositivo (Piura si se
  niega el permiso), con el pin ámbar al centro y la hoja pidiendo la dirección de compra.
- Arrastrar el mapa levanta el pin y, al soltar, el campo se rellena solo. Varios arrastres seguidos producen
  **un** request a Nominatim, no uno por frame.
- Elegir una sugerencia del autocompletado mueve la cámara **y el texto elegido no se sobrescribe** con la
  geocodificación inversa.
- El pedido creado llega al backend con `pickupLat`/`pickupLng`/`deliveryLat`/`deliveryLng` pobladas, incluso si
  el cliente nunca escribió una dirección.
- Cambiar de tab y volver conserva paso, direcciones y coordenadas.
- La hoja se arrastra entre sus dos posiciones y, al soltarla abajo, el pin se recentra en el área de mapa que
  quedó libre (no se queda apuntando al centro geométrico de la pantalla).
- Al tocar el buscador la hoja sube sola y el teclado no tapa el campo — sin doble desplazamiento.
- `npx tsc --noEmit` sin errores; `npm ls react-native-maps` sin resultados.
