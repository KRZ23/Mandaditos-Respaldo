# Ciclo 88 — Pulido visual: barra del sistema, contraste, tipografía y lector de pantalla

> **Estado: implementado en la rama `claude/pulido-visual`.** Solo la app, sin
> cambios de backend ni de base. No agrega dependencias nativas: entra en la
> próxima build de EAS sin rebuild especial del dev-client.

## Por qué

En los teléfonos Android que usan los **tres botones** de navegación, en vez de
gestos, la barra del sistema se comía lo de abajo de la pantalla: el botón
flotante de Courier, "Proceder al pago" en el carrito, "Aceptar y continuar" en
los términos obligatorios, el último elemento de casi todas las listas.

La causa es una sola. Expo 56 dibuja **de borde a borde** en Android, sin opción
de apagarlo, y la app no tiene barra de pestañas inferior que absorba ese
espacio (la navegación va por el drawer y el pager). Cada pantalla tenía que
dejar el hueco por su cuenta y casi ninguna lo hacía: había `paddingBottom: 40`
o `bottom: 24` escritos a mano, que sirven en el teléfono de quien los escribió.
Con gestos la barra mide ~16-24 dp y no se nota; con tres botones mide 48 dp.

Con la misma pasada se revisó el resto de lo visual: contraste, tipografía,
tamaños táctiles y lo que anuncia el lector de pantalla.

## Fuentes

No hay una skill de buenas prácticas de React Native instalada en la cuenta. Se
usaron como referencia, sin instalarlas, las guías públicas de:

- **Expo** (`expo/skills`: `expo-design-system`, su auditoría y la lista de
  "native slop", y `expo-native-ui`).
- **Vercel** (`vercel-labs/agent-skills`: `react-native-skills`).
- **Callstack** (`react-native-best-practices`), que es casi todo rendimiento y
  aportó poco acá.

Se aplicaron adaptadas al sistema que ya existe (claymorphism, NunitoSans,
`theme/colors.ts`). No se introdujo un segundo sistema de tokens ni se cambió la
identidad visual.

## Hallazgos

Auditoría estática sobre las 103 vistas (`.tsx`) de `mobile/src`, más lectura
de cada pantalla:

| Qué | Antes | Después |
|---|---|---|
| Pantallas y hojas que no respetaban la barra inferior | ~35 | 0 conocidas |
| Estilos de texto que caían a la fuente del sistema (sin `fontFamily`) | 57 | 0 |
| Estilos que pedían un grosor que la familia cargada no tiene | 60 | 0 |
| Texto de color con contraste < 4.5:1 | 113 estilos + insignias | 0 |
| Tocables sin rol para el lector de pantalla | 263 | 0 (los que quedan son fondos marcados `accessible={false}`) |
| Botones de solo ícono sin etiqueta | 28 | 0 |
| Botones con área táctil < 44 px | 6 | 0 |

### Los que pegaban más fuerte

1. **Términos obligatorios en Android.** `TermsModal` usaba el `SafeAreaView`
   de `react-native`, que **solo existe en iOS**: en Android no hacía nada y
   "Aceptar y continuar" —el único botón de una compuerta obligatoria— quedaba
   debajo de la barra.
2. **FAB de Courier.** Fijo a 24 px del borde, quedaba debajo de la barra. Al
   subirlo, en el mapa tapaba el botón de confirmar de la hoja; ahí ahora va
   apilado sobre el botón de centrar y viaja con el borde de la hoja.
3. **Hojas que agrupaban todo.** Los fondos `Pressable` de las hojas (y la caja
   interior con `onPress={() => {}}`) son accesibles por defecto: agrupaban la
   hoja entera en un solo elemento, y en iOS VoiceOver no llegaba a los botones
   de adentro.
4. **Hueco sobre el teclado.** El campo del chat y las hojas con texto sumaban
   el inset de la barra con el teclado abierto: 34 px vacíos en iPhone, 48 en
   un Android de tres botones.
5. **`pageSheet` en iOS.** Los modales del admin (nuevo repartidor, comercios)
   sumaban la barra de estado; en iOS esa hoja ya nace debajo de ella y quedaba
   un hueco de ~47 px.

## Qué cambió

### Barra del sistema — `hooks/useBottomSpace.ts`

```ts
const bottomSpace = useBottomSpace()
bottomSpace.scroll          // paddingBottom del contenido de un ScrollView/FlatList
bottomSpace.scrollWithFab   // lo mismo cuando un FAB flota sobre el final
bottomSpace.footer          // paddingBottom de un pie fijo (botón, resumen)
bottomSpace.inset           // el inset crudo
usePageSheetTop()           // margen superior dentro de un Modal pageSheet
```

Toda pantalla con scroll o pie fijo lo usa. **Ningún `paddingBottom` de final
de pantalla vuelve a escribirse con un número.**

### Teclado — iOS y Android

- iOS: `KeyboardAvoidingView` con `behavior="padding"` en todo modal u hoja con
  campo de texto.
- Android: **nada**, a propósito. Expo deja `adjustResize` por defecto y el
  `Modal` de React Native lo fija también en su ventana
  (`ReactModalHostView.kt`: `SOFT_INPUT_ADJUST_RESIZE`): el sistema achica la
  ventana solo. Sumar `padding` desplazaría dos veces. Es lo que indica la guía
  de teclado de Expo 56 y el patrón que ya seguían el chat y el login.
- `hooks/useKeyboardVisible.ts`: lo pegado al borde inferior deja de sumar el
  inset de la barra mientras el teclado está abierto.

### Contraste — `theme/colors.ts`

Los acentos siguen para **rellenos, iconos y bordes**. Para **texto** hay una
variante un tono más oscura, ≥ 4.5:1 sobre `surface`, `background` y `chipBg`:

| Acento | Como texto daba | Token de texto | Da |
|---|---|---|---|
| `primary` `#F15A24` | 3.1:1 sobre crema | `primaryText` `#BD3F17` | 5.0 |
| `success` `#00BFA6` | 2.3:1 | `successText` `#007A6B` | 4.9 |
| `warning` `#F7941D` | 2.3:1 | `warningText` `#A85200` | 5.1 |
| `error` `#FF4757` | 3.3:1 | `errorText` `#CC2B3B` | 4.9 |
| `info` `#3B82F6` | 3.7:1 | `infoText` `#2563EB` | 4.8 |

Además `textSecondary` pasó de `#64748B` (4.44:1 sobre crema, a un pelo) a
`#5E6B7E` (5.0:1), y `textDisabled` de `#94A3B8` (2.4:1) a `#7C8AA0` (3.3:1).

`legible(color)` convierte un acento en su variante de texto, para las
insignias cuyo color sale de un mapa por estado (el mismo color pinta el fondo
tenue, el punto y la letra).

### Tipografía

Cada estilo de texto declara la familia NunitoSans de su peso
(`NunitoSans_400Regular` / `500Medium` / `700Bold` / `800ExtraBold`). Sin
`fontFamily` el texto salía en Roboto o San Francisco; con un `fontWeight` que
la familia del `typography.*` no tiene (`small` es 500 y se le pedía 700),
Android lo engorda a la fuerza e iOS puede caer a la fuente del sistema.

### Lector de pantalla

- `accessibilityRole="button"` en todos los tocables; etiqueta en los de solo
  ícono (cerrar, volver, menú, +/− del carrito, carrito, mis pedidos…).
- Fondos y cajas de hojas con `accessible={false}`.
- Estrellas: el perfil del repartidor anuncia "4.5 de 5 estrellas"; al
  calificar se anuncia cuál está elegida.
- Tarjetas con un botón interior que repite la acción de la tarjeta: el
  interior queda fuera del lector, para no anunciar dos botones iguales.

## Cómo se verificó

- `tsc --noEmit` en 0 después de cada bloque.
- La auditoría estática (scripts en el scratchpad de la sesión, sobre el AST de
  TypeScript) vuelta a correr al final: las cifras de la columna "Después".
- Capturas en Expo web con un arnés temporal que inyecta un inset inferior de
  48 px y dibuja la barra de tres botones encima: Perfil, Mis Mandados,
  Carrito, Términos y Ganancias, antes (código de `main`) y después. Las
  pantallas con mapa no se pueden pintar en web.

**Falta probarlo en teléfonos de verdad**, y es lo que decide: un Android con
tres botones, uno con gestos, un iPhone con barra inferior y uno chico (SE).
Lo que más conviene mirar:

1. El mapa del cliente: el FAB de Courier sobre el botón de centrar, subiendo y
   bajando con la hoja.
2. Términos obligatorios, Carrito, Producto y Pago: el botón de abajo entero.
3. Los modales de código (entrega y relevo) y las hojas de motivo con el
   teclado abierto, en los dos sistemas.
4. El chat con el teclado abierto: sin hueco entre el campo y el teclado.
5. Con el tamaño de letra del sistema al máximo: nada cortado.

## Lo que queda (decisiones, no defectos)

- **Texto blanco sobre los botones de color.** Blanco sobre el naranja de marca
  da 3.4:1 y sobre el teal 2.3:1; AA pide 4.5:1 para texto de 16 px. Arreglarlo
  es oscurecer el relleno de los botones (`primaryDark` `#D14A1A` da 4.46:1,
  casi; un tono más lo cruza), y eso cambia la marca: lo decide el dueño.
- **`TouchableOpacity` → `Pressable`.** Las guías de Expo y Vercel lo
  recomiendan, pero son ~300 componentes y el resultado visual es el mismo. No
  vale la pena por sí solo; conviene hacerlo al tocar cada pantalla.
- **Los correos** (ciclo 87) usan todavía `#64748B` para el texto secundario.
  Ahí el fondo es blanco y da 4.76:1, así que no es un defecto.
