# Ciclo 29 — Que la app diga cuando algo falla

**Depende de:** Ciclo 28 (el servidor ya manda mensajes útiles y llegan intactos)

> **ESTADO: IMPLEMENTADO** (4 fases).

## Qué había

Un `ErrorBoundary` montado en la raíz, y **eso solo captura errores de render**. No ve una petición
HTTP fallida, ni un callback de socket, ni una promesa que nadie esperó — o sea, no ve nada de lo que
falla de verdad en esta app. Su botón "Reintentar" hacía `setState({ hasError: false })`, así que
volvía a montar el mismo árbol con el mismo estado: con un error determinista reventaba otra vez al
instante y parecía que el botón no hacía nada.

Alrededor, **tres mecanismos descoordinados** y uno que era el silencio:

| Mecanismo | Usos | Problema |
|---|---|---|
| `Alert.alert` del sistema | 12 | Caja de Android en medio de una app claymorphism — lo mismo que se pidió quitar en el ciclo 24 |
| Franjas hechas a mano | 3 | Una por pantalla, cada una con su estado y sus estilos |
| Texto inline | 2 | Solo en login y registro |
| **Nada** | 43 `catch` | 9 seguidos en `orderStore` apagaban el spinner y devolvían `false` |

Si fallaba crear un mandado, cargar la lista o subir la tarifa, la pantalla se quedaba quieta y el
usuario no tenía forma de saber si había pasado algo.

---

## Lo que se hizo

### 1. Un canal único

- **`store/feedbackStore.ts`** — vive fuera de React, así que se llama igual desde un store, un
  servicio o el handler global, que es donde están casi todos los `catch`. Máximo tres avisos a la
  vez y sin repetidos: una ráfaga de fallos —la cola offline reintentando— podía tapar la pantalla
  con el problema en vez de con la app.
- **`utils/errorMessage.ts`** — traduce cualquier error a algo legible.
- **`components/FeedbackOverlay.tsx`** — franja arriba que se va sola, montada **fuera del
  navegador** para que funcione con el mapa a pantalla completa y con las hojas inferiores abiertas.
- **`lib/globalErrorHandler.ts`** — recoge lo que no captura nadie.

### 2. Quién manda en el texto del error

La regla que ordena todo esto:

- **En los 4xx manda el servidor.** Desde el ciclo 28 sus mensajes llegan intactos, y saben cosas que
  la app no puede saber: por qué venció una oferta, cuánto hay que esperar tras un 429, cuál de los
  dos teléfonos está mal.
- **En los 5xx no.** Un error del servidor puede traer detalles del motor de base de datos o rutas
  internas, y eso no es asunto de quien usa la app. Se sustituye por un texto fijo.
- **Los textos técnicos nunca se muestran**: `Network error`, `Internal server error`,
  `Invalid token` y compañía se filtran aunque vengan en un 4xx.

### 3. No todo fallo es un error

| Situación | Cómo se muestra | Por qué |
|---|---|---|
| Encolado por falta de red | **Info**, no error | La cola lo va a reenviar. Pintarlo en rojo le diría que perdió lo que hizo, que es lo contrario de lo que pasó |
| 401 sesión vencida | **Aviso**, y el texto de "vuelve a iniciar sesión" | `restoreSession` ya devuelve al login; un aviso rojo encima de esa pantalla no aporta |
| Sondeos que fallan (`refresh` de ofertas) | **Nada** | Corre al enfocar la pantalla; un aviso por cada vuelta sin red sería insoportable |
| Acción explícita del usuario | **Error** | Tocó un botón y no pasó nada: el silencio es lo peor que puede ocurrir |

### 4. `ErrorBoundary` con reintento de verdad

`resetKey` en la `key` del subárbol: React tira lo que había y lo construye de cero. Y a partir del
segundo intento fallido deja de ofrecer el botón — insistir con el mismo gesto es hacer perder el
tiempo; ahí lo que toca es reiniciar la app.

---

## Dos bugs que aparecieron al revisar

**1. El límite de intentos se mostraba como contraseña equivocada.** `authStore.login` descartaba el
error real y lanzaba siempre `new Error('Invalid credentials')`. Con el límite del ciclo 28, a quien
se pasaba de intentos se le decía:

> Credenciales inválidas. Verifica tu email y contraseña.

Es decir, se le pedía que siguiera probando **justo cuando probar otra vez alarga su propio bloqueo**.
Ahora el error se relanza intacto y la pantalla distingue 429, 401 y fallo de red.

**2. Subir la tarifa era optimista y nunca revertía.** `updateDeliveryFee` actualizaba la pantalla al
instante y, si el servidor rechazaba, devolvía `false` sin deshacer nada. El cliente se quedaba
viendo una tarifa que el servidor nunca aceptó, mientras los repartidores seguían viendo la anterior.
Ahora se revierte al valor previo y se avisa.

---

## Lo que sigue en silencio, a propósito

Quedan `catch` mudos, y está bien que queden:

- Sondeos y refrescos automáticos (`useSearchInsights`, `bidStore.refresh`).
- Fuego y olvido: registrar el token de push, publicar la clave del chat.
- `restoreSession`: al abrir la app con sesión vencida, lo correcto es ir al login sin ruido.
- `MapViewSafe`: si el mapa no carga ya hay un aviso propio en pantalla.

La regla para los que vengan: **avisa si el usuario tocó algo y no pasó lo que esperaba.** Si fue la
app la que decidió consultar por su cuenta, calla y reintenta.

---

## Pendiente

- **No hay reporte remoto.** Todo va a `console`. Un error en el teléfono de un repartidor no llega a
  ninguna parte. Con Sentry o similar, `globalErrorHandler` y `ErrorBoundary` ya son los dos únicos
  sitios donde habría que engancharlo.
- **Sin reintento en el propio aviso.** Un "no pudimos cargar" podría traer un botón de reintentar en
  la franja; hoy hay que repetir el gesto a mano.
