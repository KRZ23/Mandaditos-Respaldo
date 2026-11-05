# Prompt para Claude Code — Rediseño del Login de Mandaditos

> Copia esta carpeta completa dentro del repo de la app (por ejemplo `docs/login_handoff/`) y pega en Claude Code:
> **"Lee `docs/login_handoff/PROMPT_CLAUDE_CODE.md` y `docs/login_handoff/SPEC.md` y ejecuta el trabajo."**

---

## Contexto

Mandaditos es una app de delivery de Paita, Piura (servicios Mandados y Courier). Ya tengo la pantalla de login funcionando; quiero **rediseñar solo su interfaz** con el diseño aprobado que está en esta carpeta, y añadirle un **banner animado**: un mapa de calles con un repartidor en moto que recorre las calles **al azar** mientras el usuario está en el login, hasta que entra al panel principal.

La app ya está en producción en Paita: **no rompas nada de la lógica existente**.

## Qué hay en esta carpeta

```
PROMPT_CLAUDE_CODE.md      ← este archivo
SPEC.md                    ← medidas, colores, estados, algoritmo del repartidor, tablet, accesibilidad
assets/
  logo_mandaditos.png      ← logo a color (782×993)
  rider_top.png            ← repartidor visto desde arriba, mira hacia ARRIBA (204×384)
  pin.svg                  ← pin del mapa (28×36, la punta está abajo al centro)
  map_phone.svg            ← mapa estático del banner del teléfono (402×330)
  map_tablet.svg           ← mapa estático del panel de tablet (620×820, sin <pattern>)
  waves_phone.svg / waves_tablet.svg  ← olas azules del pie
reference/                 ← diseño aprobado, ábrelos en un navegador
  01_login.html  02_escribiendo.html  03_error.html  04_ingresando.html  05_tablet.html
  design_tokens_mandaditos.json
screenshots/               ← capturas de cada estado (teléfono ×4 y tablet)
```

Los HTML de `reference/` **no son código para la app** (no uses WebView ni los copies): son la referencia exacta de medidas, colores y del movimiento. El motor del repartidor funcional está en el `<script>` de esos HTML (función `boot`), ya probado: nunca sale de las calles y nunca da media vuelta.

## Paso 0 — Reconoce el proyecto ANTES de escribir código

1. Detecta el stack (Flutter, React Native u otro), la gestión de estado, el sistema de rutas y **dónde está hoy el login** (pantalla, controlador/bloc/provider/viewmodel, validaciones, llamada de autenticación, "Recordarme", recuperar contraseña, registro).
2. Mira cómo se manejan hoy: tema/colores, tipografías, assets, internacionalización y tests.
3. Resume en pocas líneas lo que encontraste y tu plan de archivos, y **continúa** sin esperar (solo pregunta si algo es ambiguo y riesgoso).

## Alcance

**Mantener tal cual (lógica):** email, contraseña con ojo para mostrar/ocultar, Recordarme, ¿Olvidaste tu contraseña?, Iniciar sesión, ¿No tienes cuenta? Regístrate, texto "Paita, Piura", validaciones, navegación y llamadas a la API existentes.

**Cambiar (UI):** layout, estilos, estados visuales (normal, foco, error, cargando), banner animado y variante de tablet horizontal, siguiendo `SPEC.md`.

**No tocar:** el splash screen (es otro trabajo) ni ninguna otra pantalla.

## Qué construir

1. **Pantalla de login de teléfono** con la jerarquía banner → hoja blanca → olas, y los 4 estados de `SPEC.md §2`.
2. **Widget `LoginBanner`** reutilizable (mapa + pulsos + estela + pines + repartidor + halo + logo + tagline) con un parámetro de velocidad (`1.0` normal, `2.2` cargando).
3. **Motor de recorrido aleatorio** (`RoamEngine`) como **lógica pura, sin UI** y testeable: grafo de calles, caminata aleatoria sin media vuelta (seguir recto pesa ×2), esquinas redondeadas, muestreo por distancia. Detalle exacto en `SPEC.md §3`.
4. **Variante de tablet horizontal** (≥ 840 dp de ancho) con panel de mapa a la izquierda y formulario a la derecha (`SPEC.md §4`), y las reglas de adaptación de `SPEC.md §5`.
5. **Conexión con el estado real de la pantalla:**
   - cargando (se envió el login) → velocidad ×2.2 con transición suave (~400 ms) y campos/botón deshabilitados;
   - error de credenciales → estado "Datos incorrectos", velocidad vuelve a ×1, el aviso se limpia al editar;
   - **login exitoso → el banner se destruye con la pantalla y el repartidor se detiene** (liberar ticker/animaciones; sin fugas).

## Guía de implementación

**Si es Flutter** (lo más probable):
- Registra los assets en `pubspec.yaml` (p. ej. `assets/login/`). Mapa y pin con `flutter_svg` (añádelo solo si no está). Empaqueta Baloo 2 (800) y Nunito (600/700/800) como fuentes de la app, o reutiliza `google_fonts` si el proyecto ya lo usa.
- Capa estática: `SvgPicture.asset('…/map_phone.svg')` (en tablet, `map_tablet.svg`).
- Capa dinámica: **un solo `CustomPainter`** con `repaint:` a un `ValueNotifier`/`Listenable` (pulsos, estela, rumbo y repartidor), dentro de un `RepaintBoundary`. **Nada de `setState` por frame.** Decodifica `rider_top.png` una sola vez como `ui.Image` (con `targetWidth` ≈ 3× el tamaño mostrado) y dibújalo con `canvas.save/translate/rotate/drawImageRect`.
- Reloj: un `Ticker` (`SingleTickerProviderStateMixin`) con `dt` real entre frames (limitado a 50 ms). Pausa con `WidgetsBindingObserver` (app en segundo plano) y `TickerMode` (ruta tapada).
- Movimiento reducido: `MediaQuery.of(context).disableAnimations` → repartidor estático, sin pulsos.
- La pantalla es un `CustomScrollView`/`SingleChildScrollView` (`keyboardDismissBehavior: onDrag`); las olas van en `SliverFillRemaining(hasScrollBody: false)` alineadas abajo, con `IgnorePointer`.
- Semántica: banner en `ExcludeSemantics`; logo con label "Mandaditos"; aviso de error con `Semantics(liveRegion: true)`; ojo con label "Mostrar/Ocultar contraseña"; `AutofillGroup` + `autofillHints`.

**Si es React Native:** `react-native-svg` para mapa/pines/estela y Reanimated (`useFrameCallback`/shared values) para mover el repartidor en el hilo UI; `RoamEngine` en TypeScript puro. Mismas reglas de pausa, accesibilidad y limpieza.

Organiza los archivos siguiendo la estructura existente del proyecto (feature de auth/login). Sin dependencias pesadas nuevas.

## Pruebas que debes escribir/ejecutar

- **Unit tests de `RoamEngine`** (con semilla fija): (a) todas las posiciones muestreadas caen sobre las calles o dentro de la curva de una esquina; (b) nunca visita el cruce (0,0); (c) nunca da media vuelta (cambio de rumbo > 100° entre muestras consecutivas); (d) distancia recorrida ≈ `SPEED · tiempo · factor`; (e) el camino se extiende y se recorta sin crecer sin límite.
- **Widget tests** de los estados: normal, error (aviso visible y campos en error), cargando (campos deshabilitados, spinner, velocidad ×2.2) y que al destruir la pantalla el ticker queda liberado.
- **Golden tests** (si el proyecto ya los usa) de los 4 estados en teléfono y del layout de tablet, comparando contra `screenshots/`.
- Ejecuta el analizador/linter y la suite completa de tests existente; todo debe pasar.

## Criterios de aceptación

- Visualmente igual a `screenshots/` en iPhone (≈390–430 dp), Android compacto (360 dp) y tablet horizontal (1180×820 y ~1280×800).
- El repartidor **solo circula por las calles**, elige al azar en cada cruce, dobla con esquinas redondeadas, **no hace círculos ni vuelve sobre sus pasos**, y se ve distinto en cada apertura.
- A 60 fps sin jank en un Android de gama media; sin trabajo en CPU cuando el banner no está visible o la app está en segundo plano.
- No hay regresiones en autenticación, Recordarme, recuperar contraseña ni registro.
- Accesible: zonas táctiles ≥ 44 dp (48 en Android), contrastes del diseño respetados, texto del sistema al 130 % sin desbordes, movimiento reducido respetado.

## Al terminar

Dame un resumen corto: archivos creados/modificados, cómo probar cada estado, resultado de los tests y cualquier decisión que hayas tomado donde la referencia no decía nada. No cambies el diseño por iniciativa propia; si algo de la referencia no es posible en el stack, propón la alternativa más cercana y dilo.
