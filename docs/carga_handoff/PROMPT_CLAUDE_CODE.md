# Prompt para Claude Code — Pantalla de carga de Mandaditos (y cuándo usarla frente a los skeletons)

> Copia esta carpeta completa dentro del repo de la app (por ejemplo `docs/carga_handoff/`) y pega en Claude Code:
> **"Lee `docs/carga_handoff/PROMPT_CLAUDE_CODE.md` y `docs/carga_handoff/SPEC.md` y ejecuta el trabajo."**

---

## Contexto

Mandaditos es una app de delivery de Paita, Piura (servicios Mandados y Courier), ya en producción. Quiero añadir una **pantalla de carga general** con identidad propia (una calle que baja sin parar mientras el repartidor avanza hacia arriba; logo, "Cargando", frases que rotan y puntos que pulsan) y, **igual de importante**, una **política clara de cuándo usar esa pantalla y cuándo usar skeletons**, porque la app **ya usa skeletons** en varias pantallas.

Este trabajo tiene dos entregables:

1. **Una investigación** (en el código de la app y en buenas prácticas de UX) que termina en un documento de política: `docs/loading_states_policy.md`.
2. **La implementación** de la pantalla de carga, conectada a los **dos momentos obligatorios**: **justo después de crear una cuenta** y **justo después de iniciar sesión**, antes de entrar a la **selección de mapas**.

**No rompas nada de la lógica existente.**

## Reglas no negociables

1. **Los skeletons existentes no se tocan.** No los reemplaces, no los edites, no les pongas la pantalla de carga encima. Donde hoy hay skeleton, sigue habiendo skeleton.
2. **No existe la variante "carga encima del contenido" (overlay).** Fue descartada a propósito: esa necesidad ya la cubren los skeletons. No la construyas, ni siquiera como parámetro.
3. **La pantalla de carga es solo para transiciones bloqueantes a pantalla completa** en las que el destino no puede mostrar nada útil todavía (ver Fase 1 y la matriz de decisión). No es un "spinner genérico" para cualquier `await`.
4. **Nunca apiles ni encadenes** carga + skeleton para los mismos datos: lo que la pantalla de carga precarga debe quedar disponible para el destino, de modo que éste no vuelva a cargarlo y muestre un skeleton justo después (parpadeo doble).
5. No toques el splash ni el login/registro más allá de **lo mínimo necesario** para redirigir a la pantalla de carga tras un éxito de autenticación.

## Qué hay en esta carpeta

```
PROMPT_CLAUDE_CODE.md      ← este archivo
SPEC.md                    ← medidas, colores, capas, estado lento, tablet, un solo reloj, accesibilidad, textos
assets/
  logo_mandaditos.png            ← logo a color (782×993)
  rider_top.png                  ← repartidor visto desde arriba, mira hacia ARRIBA (204×384)
  street_tile_phone.svg / street_tile_phone@3x.png    ← tile de calle 402×400 dp, sin costura vertical
  street_tile_tablet.svg / street_tile_tablet@2x.png  ← tile de calle 1180×480 dp, sin costura vertical
  waves_phone.svg / waves_tablet.svg                  ← olas azules del pie
reference/                 ← diseño aprobado, ábrelos en un navegador (SÍ se mueven)
  01_cargando.html  02_tarda_mas.html  03_tablet.html
  design_tokens_mandaditos.json
screenshots/               ← 01_cargando.png  02_tarda_mas.png  03_tablet.png  movimiento_cargando.png
```

Los HTML de `reference/` **no son código para la app** (no uses WebView ni los copies): son la referencia exacta de medidas, colores y movimiento. Todo el movimiento allí es CSS; en la app se replica con **un solo reloj** como describe `SPEC.md §5`.

Pantallas: **1** Cargando (teléfono) · **2** "Tarda más de lo normal" con botón Reintentar (teléfono) · **3** Cargando en tablet horizontal (≥ 840 dp).

---

## Fase 0 — Reconoce el proyecto ANTES de escribir código

1. Detecta el stack (Flutter, React Native u otro), la gestión de estado, el sistema de rutas, la capa de red/repositorios y los tests existentes.
2. Mira cómo se manejan hoy tema/colores, tipografías (¿ya están empaquetadas Baloo 2 y Nunito por el login/splash?), assets e internacionalización.
3. Localiza los dos puntos de entrada: **registro** (crear cuenta) y **login**, y la **pantalla de selección de mapas** a la que llevan.
4. Resume en pocas líneas lo que encontraste y tu plan de archivos, y **continúa** sin esperar (solo pregunta si algo es ambiguo *y* riesgoso).

## Fase 1 — Investigación (obligatoria; produce `docs/loading_states_policy.md`)

Quiero que **la decisión "pantalla de carga vs skeleton" salga de evidencia**, no de intuición. Hazlo en dos frentes.

### 1A. Investigación en el código de la app

Reúne y documenta, con rutas de archivo reales:

- **Inventario de skeletons**: cada widget/pantalla que usa skeleton/shimmer hoy, qué datos espera, y desde qué pantalla se muestra. (Estos son los que NO se tocan.)
- **Inventario de otros indicadores de carga**: `CircularProgressIndicator`/`ActivityIndicator`, spinners en botones (p. ej. el estado "Ingresando…" del login), pull-to-refresh, barras de progreso, diálogos modales de "espere", etc.
- **Flujo de autenticación completo**: todas las rutas por las que se llega a "sesión iniciada" — login con correo, registro, login social si existe, "Recordarme"/restauración de sesión al abrir la app, verificación por código/OTP si existe. Anota cuál es el instante exacto en que la sesión queda realmente creada.
- **La pantalla de selección de mapas**: qué necesita para pintarse *de forma útil* (¿perfil del usuario? ¿direcciones guardadas? ¿zonas/área de servicio de Paita? ¿configuración remota/feature flags? ¿permiso de ubicación? ¿inicialización del SDK de mapas?) y **qué de eso puede cargarse después con skeleton** sin que la pantalla se sienta rota.
- **Tiempos reales** (si es viable medirlos con logs o con el entorno de pruebas/staging): cuánto tardan hoy login → sesión → datos previos al mapa en buena red y en red lenta/3G.

### 1B. Investigación de buenas prácticas de UX

Si tienes acceso web (WebSearch/WebFetch), consulta **fuentes primarias** y cita URL y fecha de consulta. Mi punto de partida (**debes verificar cada afirmación; marca en el documento cuáles verificaste y cuáles no**):

| Fuente | Qué buscar |
|---|---|
| Nielsen Norman Group — *Skeleton Screens 101* (`nngroup.com/articles/skeleton-screens/`) | Skeletons para cargas de página completa que tardan poco (menos de ~10 s); no mostrar skeleton en cargas muy rápidas (parpadean); spinner para un módulo/acción puntual; barra de progreso con estimación para esperas largas; skeleton "solo el marco" no recomendado; ojo con la accesibilidad de las animaciones. *(Esta la verifiqué.)* |
| Nielsen Norman Group — *Response Times: The 3 Important Limits* (`nngroup.com/articles/response-times-3-important-limits/`) | Umbrales ~0.1 s / ~1 s / ~10 s y qué feedback corresponde a cada uno. *(NO pude abrirla: verifícala.)* |
| Material Design 3 — Progress indicators (`m3.material.io/components/progress-indicators`) | Cuándo usar indicador determinado vs indeterminado; indicador lineal vs circular. |
| Apple HIG — *Loading* y *Progress indicators* (`developer.apple.com/design/human-interface-guidelines/`) | Mostrar contenido lo antes posible; evitar pantallas de carga que no aporten; qué se espera de un indicador. |
| WCAG 2.2 (SC 2.2.2 *Pause, Stop, Hide*; SC 4.1.3 *Status Messages*) y las guías de "reducir movimiento" de iOS/Android | Qué se exige para animaciones automáticas de más de 5 s y cómo anunciar estados de carga a lectores de pantalla. |

Busca además, si encuentras buena evidencia, lo que se recomienda para **la pantalla inmediatamente posterior al login/registro** y para **apps de delivery/mapas** (onboarding y "bootstrap" tras autenticar). **Si no tienes acceso web, dilo explícitamente en el documento** y trabaja con la matriz de abajo marcada como *no verificada*.

### 1C. Matriz de decisión (hipótesis de partida — valídala, corrígela y cítala)

| Situación | Patrón | Notas |
|---|---|---|
| Espera < ~1 s | Nada (o un cambio de estado inmediato) | No mostrar indicador: parpadea y empeora la percepción. |
| Acción puntual en un control (tocar "Iniciar sesión", enviar un formulario, "agregar", refrescar) | **Spinner / estado de carga dentro del propio control** | Es el "Ingresando…" ya existente del login. |
| Pantalla con layout conocido (listas, tarjetas, inicio, pedidos, perfil) que carga ~1–10 s | **Skeleton** (los existentes) | Imita el layout real; se reemplaza por datos reales. |
| Un módulo dentro de una pantalla que carga aparte | Skeleton o spinner **local** a ese módulo | No bloquear toda la pantalla. |
| **Transición bloqueante a pantalla completa, sin layout útil que mostrar todavía, que depende de varias tareas previas** (el "bootstrap" tras autenticar, antes de la selección de mapas) | **Pantalla de carga (esta)** | Es el caso de uso de este trabajo. |
| Proceso largo y medible (> ~10 s: subir fotos, procesar un pago…) | Progreso **determinado** (barra/pasos) con estimación | Fuera de alcance: solo documentarlo. |
| Arranque en frío de la app | **Splash** (ya existe) | No duplicar el splash con la pantalla de carga. |
| Error / sin conexión | Estado de **error con Reintentar** | No es "cargando". |

### 1D. El documento `docs/loading_states_policy.md`

Debe contener, en español y corto de leer:

1. **Inventario** (de 1A): skeletons existentes (intocables) y demás indicadores, con rutas de archivo.
2. **Flujo de autenticación → selección de mapas**: diagrama o lista numerada con todas las rutas de entrada, el instante en que la sesión queda creada, y qué tareas se ejecutan antes de mostrar el mapa.
3. **Matriz de decisión final** (la de 1C, ya validada o corregida), con una columna "Ejemplo en Mandaditos" usando pantallas reales de esta app.
4. **Reglas de uso** en 8–10 viñetas máximo (por ejemplo: "si la pantalla destino tiene skeleton, no uses la pantalla de carga").
5. **Umbrales** elegidos (`kLoadingMinVisible`, `kSlowLoadThreshold`, `kTaskTimeout`) con su justificación y la marca *verificado / no verificado*.
6. **Usos futuros propuestos y NO implementados** (por si aparecen otros momentos que cumplan la regla bloqueante).
7. **Fuentes** (URL, fecha de consulta) y una lista honesta de lo que **no pudiste verificar**.

---

## Fase 2 — Implementación

### 2A. Qué construir

1. **`LoadingScreen`** (nombre a adaptar a las convenciones del repo) con dos estados visuales según `SPEC.md`:
   - **normal** (pantallas 1 y 3: teléfono y tablet horizontal, ≥ 840 dp);
   - **lento** (pantalla 2): mensaje "Esto está tardando más de lo normal", texto de apoyo y botón **Reintentar**.
2. **Motor de movimiento como funciones puras** (`LoadingMotion`): `t` (segundos) → desplazamiento de calle, oscilación y giro de la moto, rayitas, puntos y frases (fórmulas en `SPEC.md §5`). Sin UI, testeable.
3. **`LoadingGate` / `PostAuthBootstrap`**: el orquestador que ejecuta las tareas previas al mapa **en paralelo** y decide cuándo navegar (ver 2B).
4. **Cableado de los dos momentos obligatorios** (ver 2C).
5. **Constantes** en un solo archivo (fáciles de ajustar):
   - `kLoadingMinVisible ≈ 800 ms` — la pantalla se muestra **al menos** este tiempo para que no parpadee si todo responde al instante, y sale con un fundido de ~250 ms;
   - `kSlowLoadThreshold ≈ 8 s` — a partir de aquí pasa al estado **lento** (sin cancelar las tareas: si terminan mientras tanto, se continúa solo);
   - `kTaskTimeout ≈ 20 s` por tarea — convierte un cuelgue en un fallo reintentable.
   Son **supuestos ajustables**: valídalos con la investigación y con tiempos reales.

### 2B. Comportamiento del orquestador

- Solo bloquea por lo que **la selección de mapas necesita de verdad** para pintarse de forma útil (lo averiguado en 1A). Todo lo demás (token de notificaciones, analíticas, datos secundarios) se lanza **sin esperar** o se deja al skeleton del destino.
- **No esperes a que el usuario responda un permiso del sistema** (p. ej. ubicación) dentro de la pantalla de carga: el diálogo corresponde a la pantalla de mapas.
- Los datos obtenidos se **entregan al destino** (estado/caché/repositorio compartido) para que éste **no los vuelva a pedir**.
- Si una tarea **falla** por red/servidor/timeout: reintenta automáticamente con espera creciente mientras la pantalla sigue visible; al pasar `kSlowLoadThreshold` (o al primer fallo no recuperable) muestra el estado **lento**. **Reintentar** vuelve al estado normal, reinicia el cronómetro del umbral y **vuelve a ejecutar solo lo que falló**.
- Si el fallo es de **sesión** (401/403, cuenta inválida), **no** muestres "revisa tu conexión": cierra la sesión en limpio y vuelve al login con el mensaje existente de la app.
- **Navegación**: la pantalla de carga **reemplaza** a la anterior (login/registro) para que el botón atrás no regrese a ella; el **atrás está deshabilitado** mientras carga (Android: botón/gesto; iOS: deslizar para volver). Al terminar, reemplaza hacia la selección de mapas.
- Si el usuario sale de la app mientras carga, las tareas continúan o se reanudan; el reloj de animación se pausa.

### 2C. Los dos momentos obligatorios (y los que se deduzcan)

1. **Después de crear una cuenta**: cuando el registro termina y la sesión queda creada (si hay verificación por código, **después** de verificarla, no antes) → pantalla de carga → selección de mapas.
2. **Después de iniciar sesión**: éxito de autenticación → pantalla de carga → selección de mapas.

Pasa **todas** las rutas de "sesión iniciada" que encontraste en 1A (login social, etc.) por **un único punto de entrada** (`PostAuthBootstrap`), no copies la lógica en cada pantalla. Para la **restauración de sesión al abrir la app** (cuando ya hay sesión guardada): el splash ya cubre ese momento; **no lo implementes ahí**, solo documenta en la política qué recomiendas y por qué.

**Continuidad visual:** el login ya muestra un mapa con el repartidor; usa un fundido cruzado corto (~250 ms) entre el login/registro y la pantalla de carga para que se sienta una sola secuencia.

### 2D. Guía de implementación

**Si es Flutter** (lo más probable):
- Registra los assets en `pubspec.yaml` (p. ej. `assets/loading/`). Las fuentes Baloo 2 (800) y Nunito (600/800) ya deberían estar empaquetadas por el login; si no, empaquétalas.
- **Precarga** `street_tile_*`, `rider_top.png` y `logo_mandaditos.png` **antes** de navegar (p. ej. al abrir login/registro con `precacheImage` o decodificando una vez a `ui.Image`), para que la pantalla aparezca **ya pintada**, sin "pop-in".
- Calle en scroll: pinta con un `ImageShader` del tile (`TileMode.repeated` en vertical, `TileMode.clamp` en horizontal) y una matriz de escala + traslación `offsetY = (t·v) mod tileH`; escala *cover* según `SPEC.md §4`.
- **Un solo `Ticker`** (`SingleTickerProviderStateMixin`) con `t` real; **un solo `CustomPainter`** con `repaint:` a un `ValueNotifier`/`Listenable`, dentro de un `RepaintBoundary`. **Nada de `setState` por frame.** Los textos (título, frases, mensaje lento, botón) son widgets normales encima del painter para accesibilidad y fuentes.
- Pausa con `WidgetsBindingObserver` (segundo plano) y `TickerMode` (ruta tapada).
- **Reducir movimiento**: `MediaQuery.of(context).disableAnimations` → modo estático de `SPEC.md §5`.
- Atrás deshabilitado con `PopScope(canPop: false)` (o `WillPopScope` si el proyecto está en una versión anterior).
- Semántica: decorado en `ExcludeSemantics`; bloque de texto con `Semantics(liveRegion: true)`; "Reintentar" como botón real ≥ 48 dp.

**Si es React Native:** `react-native-svg`/Skia para la calle y Reanimated (`useFrameCallback`/shared values) para el movimiento en el hilo UI; funciones puras en TypeScript; mismas reglas de pausa, accesibilidad, back deshabilitado (`BackHandler`, `gestureEnabled: false`) y limpieza.

---

## Fase 3 — Pruebas

- **Unitarias** de `LoadingMotion`: periodicidad de la calle (offset en `t = 0` y `t = tileH/v` coincide), valores de oscilación/giro, curvas de rayitas, puntos y frases en `t` conocidos, y modo lento.
- **Orquestador** (con tareas simuladas y reloj falso): 
  - tareas rápidas → la pantalla se ve **al menos** `kLoadingMinVisible` y luego navega;
  - tareas lentas → pasa al estado **lento** al llegar a `kSlowLoadThreshold` y, si terminan después, **continúa sola**;
  - fallo → reintentos y estado lento; **Reintentar** vuelve a ejecutar solo lo fallido y reinicia el umbral;
  - fallo de sesión → vuelve al login sin mostrar "revisa tu conexión";
  - no se vuelven a pedir al destino los datos ya precargados.
- **Widget/integración**: tras **login exitoso** y tras **registro exitoso** se muestra la pantalla de carga y luego la selección de mapas; el botón atrás no hace nada mientras carga; no se puede volver al login/registro.
- **Accesibilidad**: reducir movimiento → modo estático; el lector anuncia "Cargando" y el mensaje lento; el botón es enfocable.
- **No regresión de skeletons**: comprueba con `git diff --stat` que **ningún archivo de skeleton cambió**, y que ninguna pantalla con skeleton pasa a mostrar la pantalla de carga.
- **Golden tests** (opcional pero recomendado) de los estados normal/lento en teléfono y tablet, comparados con `screenshots/`.
- Corre los tests existentes y confirma que siguen pasando.

## Criterios de aceptación

1. Tras **crear una cuenta** y tras **iniciar sesión** aparece la pantalla de carga y luego la selección de mapas; no se puede volver a login/registro con atrás.
2. La pantalla coincide con `reference/*.html` y `screenshots/*.png` en teléfono y tablet horizontal; se mueve con fluidez (sin `setState` por frame) y respeta "reducir movimiento".
3. Si tarda más de `kSlowLoadThreshold`, pasa al estado lento con **Reintentar** funcional; si el servidor responde antes de pulsarlo, continúa sola.
4. **Ningún skeleton existente fue modificado**, y no existe variante overlay.
5. Los datos precargados no se piden dos veces (no hay "carga → skeleton" seguido para los mismos datos).
6. Existe `docs/loading_states_policy.md` completo, con fuentes y con lo no verificado marcado.
7. Tests nuevos pasan y los existentes no se rompen.

## Al terminar, entrégame un resumen corto con

- Archivos creados y modificados (y por qué se tocó cada archivo existente).
- Las **decisiones** que tomaste y por qué (qué tareas bloquean la selección de mapas y cuáles no; valores finales de `kLoadingMinVisible`, `kSlowLoadThreshold`, `kTaskTimeout`).
- Lo que **verificaste** en las fuentes y lo que **no pudiste verificar**.
- Los usos futuros que propones **sin implementar**, y cualquier duda abierta.
