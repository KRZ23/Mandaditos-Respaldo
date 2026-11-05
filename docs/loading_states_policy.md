# Estados de carga en Mandaditos: pantalla de carga o skeleton

Política del 2026-11-04. Responde una sola pregunta: **cuando algo tarda, ¿qué se le muestra a la
persona?** Diseño de la pantalla de carga: [`carga_handoff/SPEC.md`](carga_handoff/SPEC.md).

---

## 1. Inventario

### Skeletons (no se tocan)

Todos salen de `mobile/src/components/skeleton/` (`Skeleton.tsx`, `presets.tsx`). Qué preset copia a
qué tarjeta está en `AGENTS.md` → "Reglas de la pasada visual".

| Pantalla | Preset | Qué espera |
|---|---|---|
| `screens/client/MyErrandsScreen.tsx` | `OrderListSkeleton` | `GET /orders` |
| `screens/driver/HomeScreen.tsx` | `OrderListSkeleton` | `GET /orders/available` |
| `screens/courier/CourierOrdersScreen.tsx` | `OrderListSkeleton` | pedidos de Courier |
| `screens/courier/CourierHomeScreen.tsx` | `CourierHomeSkeleton` | promos, destacados, cerca de ti |
| `screens/courier/CategoryScreen.tsx` | `MerchantListSkeleton` | comercios de la categoría |
| `screens/courier/ComerciosScreen.tsx` | `MerchantGridSkeleton` | comercios |
| `screens/courier/MerchantScreen.tsx` | `MerchantDetailSkeleton` | ficha y carta del local |
| `screens/courier/ProductScreen.tsx` | `ProductDetailSkeleton` | producto y opciones |
| `screens/courier/PromotionsScreen.tsx` | `PromoListSkeleton` | promociones |
| `screens/admin/{Mandados,Personas,Documentos,Reembolsos,Merchants}Screen.tsx` | `RowListSkeleton` | listas del panel |

### Otros indicadores

- **Spinner dentro del control**: botón "Iniciar sesión" (`screens/auth/login/LoginForm.tsx`, estado
  "Ingresando"), verificación del código (`VerifyEmailScreen.tsx`), pagar, enviar, aceptar oferta.
  `ActivityIndicator` aparece en 31 archivos, casi todos en botones o en un módulo puntual.
- **Pull-to-refresh** (`RefreshControl`): las listas del cliente, del repartidor, de Courier y del panel.
- **Spinner local de un módulo**: "Buscando la dirección del punto…" en el mapa del cliente.
- **Splash animado** (`components/splash/`): arranque en frío, encima de la app mientras corre
  `restoreSession`.
- **Pantalla de carga** (nueva): `screens/loading/`. Solo entre la autenticación y el mapa del cliente.

## 2. De la autenticación al mapa

**Todas las entradas pasan por `abrirSesion()`** (`mobile/src/store/authStore.ts`). Ese es el instante en
que la sesión queda creada: tokens guardados, dueño de los datos verificado, `user` puesto.

1. **Login con correo**: `LoginScreen` → `authStore.login` → `abrirSesion`.
2. **Registro**: `RegisterScreen` → `authStore.register`. El registro **no abre sesión** (ciclo 76): manda un
   código → `VerifyEmailScreen` → `authStore.verifyEmail` → `abrirSesion`. La carga va **después** del código.
3. **Google**: `ContinuarConGoogle` → `loginWithGoogle` → `abrirSesion`.
4. **Vincular Google** (salida del 409 `usa_password`): `linkGoogle` → `abrirSesion`.
5. **Restaurar sesión al abrir la app**: `restoreSession`. **No** pasa por la carga: ese momento ya lo cubre
   el splash, y encadenar splash + carga sería mostrar dos pantallas de espera seguidas.

`abrirSesion` enciende `usePostAuthStore.pending` (solo si el rol es CLIENT) **antes** de poner el usuario,
y el `RootNavigator` muestra `PostAuthLoading` en lugar de la app. La carga **reemplaza** al login (atrás no
vuelve) y al terminar la reemplaza el mapa, con fundido de 250 ms en los dos cambios.

**Qué corre la carga** (`PostAuthLoadingScreen.tsx`, en paralelo):

| Tarea | ¿Bloquea? | Por qué |
|---|---|---|
| Pedidos del cliente (`orderStore.preloadOrders`) | Sí | Si hay un mandado en curso, el mapa abre con su seguimiento; sin la lista abriría en "pedir" y saltaría. El drawer ve `ordersFetchedAt` y no los vuelve a pedir |
| Ubicación (`precalentarUbicacion`) | Hasta 2 s | Solo si el permiso **ya** estaba dado: el diálogo es del mapa. Con ella el mapa abre centrado en la persona. Es la misma lectura única de `useDeviceLocation`: el mapa no la repite |
| Llave E2EE, socket, token push | No | Ya los lanza `abrirSesion` sin esperar |
| Estilo y teselas del mapa | No | MapLibre los descarga y cachea por su cuenta |

**Repartidor, comercio y admin no pasan por la carga.** Sus portadas ya tienen skeleton
(`OrderListSkeleton`, `RowListSkeleton`…) y la regla 1 de abajo lo prohíbe.

**Tiempos medidos** (simulador iOS + backend local, 2026-11-04): del `POST /auth/login` al mapa
pintado, ~0,8 s, es decir, el mínimo visible. **No medido** en red lenta ni en un teléfono real.

## 3. Matriz de decisión

| Situación | Patrón | Ejemplo en Mandaditos |
|---|---|---|
| Espera < 1 s | Nada | Cambiar de pestaña, abrir un mandado ya cargado |
| Acción puntual en un control | Spinner en el propio control | "Iniciar sesión" → "Ingresando", pagar, enviar mensaje |
| Pantalla con layout conocido, 1–10 s | **Skeleton** | Mis mandados, Courier, portada del repartidor, panel |
| Un módulo dentro de una pantalla | Spinner o skeleton local | "Buscando la dirección del punto…" en el mapa |
| Transición bloqueante a pantalla completa, sin layout útil, con varias tareas previas | **Pantalla de carga** | Login / verificación del registro → mapa del cliente |
| Proceso largo y medible (> 10 s) | Progreso determinado con estimación | Subir documentos del repartidor (hoy sin barra: ver §6) |
| Arranque en frío | Splash | `components/splash/` |
| Error o sin conexión | Estado de error con Reintentar | Estado lento de la carga; `ScreenState` en las listas |

## 4. Reglas

1. **Si la pantalla destino tiene skeleton, no se usa la pantalla de carga.**
2. La pantalla de carga es solo para transiciones **bloqueantes a pantalla completa**. No es un spinner
   genérico para cualquier `await`.
3. **No existe una variante "encima del contenido"**: eso es trabajo del skeleton.
4. **Nunca carga + skeleton para los mismos datos**: lo que precarga la carga queda en el store y el destino
   no lo vuelve a pedir (`ordersFetchedAt`).
5. **No se espera un permiso del sistema** dentro de la carga: el diálogo va en la pantalla que lo explica.
6. Lo que no hace falta para pintar el destino se lanza **sin esperar**.
7. Fallo de red: reintento automático y luego estado lento con **Reintentar**. Fallo de sesión (401/403):
   cierre limpio y login, nunca "revisa tu conexión".
8. **Atrás deshabilitado** mientras carga, y la carga reemplaza a la pantalla anterior.
9. **Reducir movimiento** deja todo quieto y legible. Las frases rotativas no se anuncian.
10. **No se duplica el splash**: restaurar la sesión no pasa por la carga.

## 5. Umbrales (`mobile/src/screens/loading/loadingConfig.ts`)

| Constante | Valor | Justificación | Estado |
|---|---|---|---|
| `LOADING_MIN_VISIBLE_MS` | 800 ms | NN/g: con menos de ~1 s un indicador parpadea y empeora la percepción. Si se abre la carga, que se lea | Verificado (NN/g, *Skeleton Screens 101*) |
| `LOADING_FADE_MS` | 250 ms | Fundido corto entre login → carga → mapa (handoff) | Decisión de diseño |
| `SLOW_LOAD_THRESHOLD_MS` | 8 s | Por debajo del límite de atención de ~10 s: avisar y ofrecer salida antes de perder a la persona | Verificado el límite de 10 s (NN/g, *Response Times*); los 8 s son decisión propia |
| `TASK_TIMEOUT_MS` | 20 s | Convierte un cuelgue en un fallo reintentable. Sin medir en red real | No verificado |
| `TASK_RETRY_DELAYS_MS` | 1 s, 2 s, 4 s | Espera creciente; agotada, la decisión pasa a la persona | Decisión propia |
| `LOCATION_SOFT_CAP_MS` | 2 s | La ubicación mejora el mapa pero no lo bloquea | Decisión propia |

## 6. Usos futuros propuestos (no implementados)

- **Cambio de modo** (cliente ↔ repartidor ↔ comercio, `switchRole`): solo si el destino no tuviera
  skeleton. Hoy repartidor y comercio lo tienen, así que no aplica.
- **Volver de un deep link de pago** (`/pagos/retorno`) mientras se concilia con Mercado Pago: hoy el
  seguimiento de Courier ya tiene su estado; revisar si alguna vez queda en blanco.
- **Subida de documentos del repartidor**: no es pantalla de carga sino progreso determinado (§3).
- **Restauración de sesión lenta**: si `restoreSession` empezara a tardar varios segundos, mejor un
  estado lento en el propio splash que encadenar la carga.

## 7. Fuentes

Consultadas el 2026-11-04.

| Fuente | Qué se tomó | Estado |
|---|---|---|
| NN/g — *Skeleton Screens 101* · https://www.nngroup.com/articles/skeleton-screens/ | Skeleton solo para cargas de página completa; spinner para un módulo; barra de progreso para procesos y esperas largas; < 1 s no mostrar nada; < 10 s skeleton; el skeleton de "solo marco" no se recomienda; las animaciones pueden distraer y ser un problema de accesibilidad | Verificado |
| NN/g — *Response Times: The 3 Important Limits* · https://www.nngroup.com/articles/response-times-3-important-limits/ | 0,1 s instantáneo; 1 s flujo de pensamiento (más allá, indicar que se trabaja); 10 s límite de atención (más allá, porcentaje y forma de interrumpir) | Verificado |
| WCAG 2.2 SC 2.2.2 *Pause, Stop, Hide* · https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html | Aplica a movimiento automático de más de 5 s **en paralelo con otro contenido**. Su propio ejemplo dice que una animación de carga que es el único contenido no necesita pausa | Verificado |
| WCAG 2.2 SC 4.1.3 *Status Messages* · https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html | El estado de espera es un mensaje de estado: debe llegar al lector sin mover el foco (live region) | Verificado |
| Apple HIG — *Loading* · https://developer.apple.com/design/human-interface-guidelines/loading (leído por su JSON) | "Show something as soon as possible"; dejar hacer otras cosas mientras carga; si la espera es inevitablemente larga, dar algo que ver; animaciones de carga propias recomendadas para juegos | Verificado |
| Material (vía Android Developers) — *Progress indicators* · https://developer.android.com/develop/ui/compose/components/progress | Determinado = cuánto falta; indeterminado = se está trabajando, sin decir cuánto | Verificado (no la página de m3.material.io) |
| Material 3 — https://m3.material.io/components/progress-indicators | Guía original de uso | **No verificado**: la página se carga con JavaScript y no devolvió texto |
| Guías de "reducir movimiento" de iOS y Android | Se usa `useReducedMotion` de Reanimated, que lee el ajuste del sistema | **No verificado** contra la documentación de Apple o Google |
| Recomendaciones específicas para la pantalla posterior al login en apps de delivery o mapas | — | **No encontré evidencia primaria**. La decisión sale de las reglas generales de arriba |
