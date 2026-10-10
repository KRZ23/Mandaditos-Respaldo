# Ciclo 80 — Calidad y seguridad: tokens, red de pruebas, cliente API y listas

> **Estado: planificado (2026-10-09).** Sale de revisar la app a fondo para una entrevista técnica
> de React Native: lo que un revisor externo señalaría primero. Nada de esto rompe la app hoy; son
> deudas que crecen con los usuarios de la prueba cerrada del [plan 79](79-lanzamiento-play.md).

Responsables: **C** = Claude (código), **D** = dueño (decisiones, pruebas en teléfono, paneles).

## Diagnóstico

Verificado en el código el 2026-10-09:

| # | Hallazgo | Dónde | Riesgo |
|---|---|---|---|
| 1 | Access y refresh token guardados en **AsyncStorage**, que no está cifrado | `mobile/src/store/authStore.ts` | En un teléfono rooteado o con backup, el refresh (30 días) se puede leer y usar |
| 2 | El **logout no revoca** el refresh en el servidor: solo lo borra del teléfono | No existe `POST /auth/logout` en `backend/src/routes/auth.ts` | Un refresh copiado sigue sirviendo hasta 30 días después de cerrar sesión |
| 3 | El **access token dura 7 días** (`JWT_EXPIRES_IN = '7d'`), aunque existe refresh con rotación desde el ciclo 42 | `backend/src/middleware/auth.ts` | Un access filtrado vale una semana; lo normal es 15–60 min |
| 4 | **Cero pruebas automatizadas** en `mobile/` y `backend/` | No hay `*.test.*` ni `*.spec.*` | Regresiones en refresh, carrito o pagos se descubren en producción |
| 5 | **Sin ESLint ni CI**: no hay configuración de lint ni `.github/workflows` | Raíz, `mobile/`, `backend/` | Nada impide mergear código que no compila |
| 6 | El cliente API **lanza objetos planos** (`throw { status, message } as ApiError`), no instancias de `Error` | `mobile/src/services/api.ts:160,192,195` | Sin stack trace; `instanceof` no funciona; los handlers globales los ven como "unknown" |
| 7 | `console.log` de **cada petición** (método + URL) también en producción | `mobile/src/services/api.ts` | Ruido en logcat y rutas con IDs visibles en el dispositivo |
| 8 | Listas que crecen se dibujan con **`ScrollView` + `.map()`**, sin virtualizar | `CourierOrdersScreen`, `MerchantScreen` (menú), `MerchantDashboardScreen` y otras | Scroll lento en gama baja cuando hay muchos pedidos o productos |
| 9 | Imágenes remotas con `Image` de RN, **sin caché en disco** | Fotos de comercios y productos | Recarga de imágenes y consumo de datos en cada visita |
| 10 | `useAuthStore()` **sin selector** en 4 lugares | `RootNavigator`, `client/ProfileScreen`, `driver/ProfileScreen`, `driver/HomeScreen` | Re-render de todo el árbol de navegación ante cualquier cambio del store |
| 11 | Pantallas de **más de 1000 líneas** | `ActiveDeliveryScreen` (1345), `client/HomeScreen` (1193), `TrackingScreen` (1088) | Difíciles de revisar y de probar |
| 12 | 30 usos de `any` / `as any` en `mobile/src` | Varios | Huecos en el tipado estricto |
| 13 | Tema estático (`Colors`) importado en 87 archivos, sin `ThemeProvider` | `mobile/src/theme/colors.ts` | Solo importa si llega modo oscuro o una segunda marca |
| 14 | El **dev build del emulador** está desactualizado: falla con `Cannot find native module 'ExpoAudio'` | Emulador `mandaditos` | No se puede hacer demo ni probar en el emulador |

## Fases

Orden por riesgo: primero lo que protege cuentas, después la red de pruebas que hace seguro
tocar lo demás.

### Fase 0 — Entorno (D + C)

- [ ] Recompilar el dev client en el emulador: `cd mobile && npx expo run:android`.

**Criterio:** la app abre en el emulador `mandaditos` sin pantalla roja.

### Fase 1 — Sesión segura (C, hallazgos 1–3)

1. **Tokens a SecureStore.** `expo-secure-store` ya está en `package.json`.
   - Un módulo `mobile/src/lib/tokenStorage.ts` con `getTokens`, `setTokens` y `clearTokens`.
     `authStore` y el `setTokenRefreshHandler` usan solo ese módulo.
   - **Migración:** al arrancar, si hay tokens en AsyncStorage y no en SecureStore, se copian y
     se borran de AsyncStorage. Nadie pierde la sesión al actualizar.
2. **`POST /auth/logout`** en el backend: recibe el refresh, lo marca `revoked_at = now()` y
   responde 204 aunque el token no exista (no revela nada). El `logout` del `authStore` lo llama
   **antes** de borrar los tokens locales; si falla por red, el logout local sigue igual.
3. **Access token corto:** bajar `JWT_EXPIRES_IN` de `7d` a `15m` (decisión del dueño). El refresh sigue con `fetch` en `apiService`.
   - Antes de bajarlo, verificar que también se renuevan:
     - el **socket**: hoy recarga el token con `updateSocketToken()` tras cada refresh; confirmar
       qué pasa si el socket reconecta con un token vencido;
     - la **tarea de ubicación en segundo plano**: confirmar que sus peticiones pasan por
       `apiService`, que es lo que hace el refresh;
     - la **cola offline**: las peticiones encoladas no pueden llevar el header `Authorization`
       viejo guardado.
   - Si alguno no se renueva, se arregla en esta fase antes de bajar el TTL.

**Criterios de aceptación:**
- Tras actualizar la app, un usuario con sesión iniciada sigue dentro sin volver a loguearse.
- Ya no queda ningún token en AsyncStorage (verificable con un log de desarrollo).
- Después del logout, `POST /auth/refresh` con el refresh anterior responde 401.
- Con `JWT_EXPIRES_IN=2m` en local: navegar, dejar la app 5 minutos en segundo plano con un
  mandado activo y volver. Siguen llegando la ubicación y el chat, sin volver al login.

#### Hecho (2026-10-09, rama `feat/80-calidad-y-seguridad`)

- `mobile/src/lib/tokenStorage.ts`: único acceso a los tokens, en SecureStore con
  `AFTER_FIRST_UNLOCK` (la tarea de ubicación corre con la pantalla bloqueada). Migra una vez
  desde AsyncStorage: primero escribe en SecureStore y luego borra.
- `POST /auth/logout` (`revokeRefreshToken`). El `logout` del `authStore` lo llama después de
  desregistrar la push (que puede necesitar renovar con ese refresh) y espera como máximo 3 s.
- `JWT_EXPIRES_IN` = `15m`, con `JWT_EXPIRES_IN` del entorno solo para probar en local.
- Al revisar los consumidores del token aparecieron más sitios que se rompían con 15 minutos,
  además de los tres previstos:
  - **Socket:** `auth` pasó a ser una función que lee el token del store en cada (re)conexión.
    Si el handshake responde `Invalid token`, renueva con el refresh compartido y reconecta
    una vez. El refresh silencioso **ya no fuerza la reconexión**: con 15 minutos cortaba el
    tiempo real cada cuarto de hora.
  - **Ubicación en segundo plano:** carga los tokens desde SecureStore si despertó con la app
    cerrada, renueva antes de enviar y reintenta una vez ante un 401. Importa `authStore` para
    que el handler que guarda los tokens rotados esté registrado. Sin cola, a propósito.
  - **Cola offline:** ya no guarda `Authorization` en disco; al sincronizar, un 401 renueva
    y reintenta una vez.
  - **`fetch` directos con el token** (foto de perfil, adjuntos cifrados del chat, documentos
    del repartidor, recibo, visor de documentos del admin): usan `apiService.getValidToken()`,
    que renueva si al token le queda menos de un minuto.
  - `apiService` devolvía error ante un **204** (hacía `json()` sin cuerpo y lo reintentaba
    como error de red): ahora devuelve `undefined`.
- Verificado contra el Postgres local (Docker, puerto 55432): acceso de 15 min; el refresh
  rota; el refresh reutilizado → 401; logout → 204; refresh tras logout → 401; logout con un
  token inexistente → 204. `tsc --noEmit` limpio en `mobile/` y `backend/`.
- Prueba en el emulador (dev build nuevo, backend local con `JWT_EXPIRES_IN=2m`):
  - **Migración:** la app abrió con la sesión del build anterior y en `RKStorage` (AsyncStorage)
    ya no queda ningún token.
  - **Logout** desde la compuerta de términos: llamó a `/auth/logout`, el refresh quedó
    revocado en la base y la app volvió al login.
  - **Socket:** con el acceso vencido se cortó y se volvió a prender la red; hubo **un** refresh
    (sin duplicados) y el socket se reconectó solo.
  - **REST:** con el acceso vencido, abrir Mis Mandados hizo **un** refresh y la pantalla cargó
    sin volver al login.
  - **Ubicación en segundo plano** (`driver@mandaditos.pe`, turno de prueba local): En Línea,
    app en segundo plano y pantalla apagada durante 4,5 minutos con GPS simulado en movimiento.
    `driver_gps_track` se actualizó cada 20–50 s sin cortes, y el refresh rotó **una vez** cada
    vez que el acceso vencía (23:30:29 y 23:32:32 UTC); el punto siguiente ya llegó con el
    token nuevo.
  - Nota de la prueba: al activar el interruptor hay que esperar a que termine
    (`getCurrentPositionAsync` puede tardar en el emulador) antes de salir de la app; si no,
    la tarea no llega a arrancar. Es el comportamiento de siempre, no de este ciclo.

#### Hallazgo nuevo en la prueba

15. **El borrador del mandado sobrevive al logout:** al entrar con otra cuenta en el mismo
    teléfono se ve la descripción y las direcciones del borrador del usuario anterior
    (`errandDraftStore`, persistido). Al revisarlo apareció algo peor: **las dos colas offline**
    también sobrevivían, y lo encolado por un usuario se habría sincronizado con el token del
    siguiente, en su nombre.
    **Arreglado (D lo pidió en la fase 1):** `limpiarDatosDeUsuario()` en `authStore` resetea
    el borrador, el carrito y los pedidos ocultos, y vacía `QueueManager` (`clear()`) y
    `offlineStorage` (`clearAll()`). Corre en el logout y también al entrar si el usuario es
    otro (`mandaditos_ultimo_usuario`), porque cuando el refresh vence la app vuelve al login
    sin pasar por el logout. Verificado en el emulador: tras el logout, `errand-draft`,
    `mandaditos-cart`, `hidden-orders` y la cola quedaron vacíos en `RKStorage`.

### Fase 2 — Red de pruebas y CI (C, hallazgos 4–5)

1. **Mobile: Jest (`jest-expo`) + React Native Testing Library.** Primeras pruebas, en las
   piezas con más lógica:
   - `cartItemKey`: misma comida con distinta nota u opciones = líneas distintas; mismas opciones
     en otro orden = misma línea.
   - `cartStore`: agregar de otro comercio limpia el carrito; `getSubtotal` suma las opciones;
     `updateQuantity(0)` borra la línea.
   - `ApiService`: **tres 401 simultáneos disparan un solo `/auth/refresh`** (single-flight) y
     las tres peticiones reintentan con el token nuevo; si el refresh falla, ninguna entra en
     bucle; un 404 lanza error y no devuelve el cuerpo como dato.
2. **Backend: Vitest + Supertest** contra la base local en Docker:
   - El refresh rota: el refresh viejo ya no sirve después de usarse.
   - Un refresh emitido antes de un reset de contraseña (`token_version`) es rechazado.
   - `/auth/logout` revoca (fase 1).
3. **ESLint + Prettier** en `mobile/` y `backend/`, con configuración mínima (la de Expo en
   mobile). Primero se arreglan los errores; las advertencias pueden quedar.
4. **GitHub Actions** en cada PR, requerido para mergear a `main`: `tsc --noEmit` en los dos proyectos, lint y pruebas. El
   backend necesita un servicio Postgres en el workflow.

**Criterios:** un PR con un error de tipos o una prueba rota queda en rojo. La prueba de
single-flight falla si se quita `refreshEnVuelo` de `api.ts`.

### Fase 3 — Cliente API (C, hallazgos 6–7)

1. `class ApiError extends Error` con `status`, `code`, `queued` y `retryAfterMinutes`. Los
   tres `throw { ... } as ApiError` pasan a `throw new ApiError(...)`. Quien hoy pregunta
   `'status' in err` sigue funcionando, porque la clase tiene esos campos.
2. Los `console.log` de cada petición, solo bajo `__DEV__`. Los `console.error` se quedan.
   Nunca se registran headers ni cuerpos.

**Criterio:** las pruebas de la fase 2 siguen verdes y el logcat de un build `preview` no
muestra `[API] GET ...`.

### Fase 4 — Rendimiento (C, hallazgos 8–10)

1. **Listas que crecen a `FlatList`**: los pedidos de `CourierOrdersScreen`, el menú de
   `MerchantScreen` y los pedidos de `MerchantDashboardScreen`. Con `keyExtractor` estable,
   item en `React.memo` y `renderItem` con `useCallback`. Las listas cortas y fijas (opciones de
   un producto, pocos chips) se quedan en `ScrollView`: no vale la pena.
2. **`expo-image`** para las fotos de comercios y productos (`MerchantPhoto` y similares), con
   caché en disco y `placeholder` mientras carga.
3. **Selectores en `useAuthStore`**: `useAuthStore((s) => s.user)` y similares en los 4 lugares;
   `useShallow` cuando se lea más de un campo.

**Criterio:** con 100 pedidos de prueba en la base local, el scroll de Mis Pedidos se mide en un
build `preview` (no en desarrollo) en el emulador de gama baja, antes y después. El resultado se
anota en este plan.

### Fase 5 — Mantenibilidad (C, hallazgos 11–12)

1. Partir las tres pantallas de más de 1000 líneas en subcomponentes y hooks, **sin cambiar el
   comportamiento**: el mapa, la tarjeta del pedido y las acciones del repartidor salen a
   archivos propios. Una pantalla por PR, para que el diff se pueda revisar.
2. Bajar los 30 `any`: tipar con los tipos de `src/types` o con `unknown` + narrowing. Donde
   sea inevitable (librería mal tipada), un comentario que diga por qué.

**Criterio:** ningún archivo de `screens/` supera las 600 líneas, el conteo de `any` baja a menos
de 5 y la app se prueba a mano en los tres flujos tocados (cliente pide, repartidor entrega,
seguimiento).

## Fuera de este ciclo

- **ThemeProvider y modo oscuro (hallazgo 13).** No hay pedido de modo oscuro ni segunda marca.
  Si llega, el camino es un `ThemeContext` + `useThemeStyles(makeStyles)` y migrar los 87
  archivos pantalla por pantalla.
- **Detección de reuso del refresh** (si llega un refresh ya revocado, revocar toda la familia de
  la sesión). Es buena práctica; se evalúa después de la fase 1.
- **FlashList.** Solo si `FlatList` no alcanza tras la fase 4.

## Transición en producción (pendiente de cerrar)

Los builds de la prueba cerrada anteriores al ciclo 80 **no aguantan un acceso de 15 minutos**:

| Parte del build viejo | Qué pasa con 15 min |
|---|---|
| Ubicación en segundo plano | Manda el token guardado sin renovarlo: 401 a los 15 min, y a los 5 min más el barrido deja al repartidor desconectado en plena entrega |
| Socket | Reconecta en cada refresh; si cae la red y vuelve sin una petición REST de por medio, queda caído hasta la siguiente |
| Subidas (fotos, documentos) | Pueden fallar con 401 si el token del momento venció |
| Pantallas REST | Bien: el refresh en 401 existe desde el ciclo 42 |

Por eso el código dice 15 minutos pero **producción sigue con 7 días** mientras dure la transición.

**Hecho (2026-10-09):**

- Railway, servicio `backend`: `JWT_EXPIRES_IN=7d` (sin redesplegar; toma efecto con el
  despliegue del PR #10).
- Build `production` nuevo en EAS con el código del ciclo 80, para subir a la prueba cerrada.

**Cuando todos los testers tengan el build nuevo** (Play Console → Estadísticas / versiones
instaladas: ninguna instalación activa con un versionCode anterior al del build del ciclo 80):

1. Railway → servicio `backend` → Variables: **borrar `JWT_EXPIRES_IN`**. Se redespliega solo
   y el acceso pasa a 15 minutos.
2. Comprobar: login en el teléfono, decodificar el token (`exp - iat` = 900 s) y un repartidor
   En Línea con la pantalla apagada más de 15 minutos que no quede desconectado.
3. Cambiar el comentario de `JWT_EXPIRES_IN` en `backend/src/middleware/auth.ts`: quitar el uso
   de transición y dejar solo el de pruebas locales.
4. Marcar esta sección como cerrada.

Si alguien sigue con un build viejo cuando se borra la variable, lo único que le falla es lo de
la tabla de arriba; se arregla actualizando la app.

## Decisiones del dueño (2026-10-09)

1. **Access token de 15 minutos.** El refresh se queda como está: **con `fetch` en `apiService`**,
   sin Axios ni librerías de interceptores. Se conserva el single-flight (`refreshEnVuelo`).
2. **El CI corre en cada PR** y es **obligatorio para mergear a `main`**: los checks de la fase 2
   se marcan como requeridos en la protección de la rama `main` (lo configura D en GitHub).
3. **Los cambios salen en un build de desarrollo** (`npx expo run:android` / perfil `development`).
   *Actualizado el mismo día:* también se sube un build `production` a la prueba cerrada, con
   la transición de arriba para no dejar sin servicio a quien siga con el build viejo.
