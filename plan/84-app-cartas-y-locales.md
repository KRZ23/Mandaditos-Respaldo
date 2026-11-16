# Ciclo 84 — La app con cartas y locales: el paso 5 del plan 83

> **Estado (2026-11-15): implementado.** Backend (A1–A5 y el logo de B), panel (B,
> spec 011) y app (C1, C2, C4, C5). Diferencias con lo planeado:
> - **C3 sin revalidar al cambiar de dirección:** desde el 2026-11-11 el checkout de
>   Courier no pide destino (se elige después de cocinar), así que el local queda
>   fijo desde el catálogo. `resolve` existe para cuando haga falta.
> - **`outOfZone` no se muestra todavía:** la app filtra esas tarjetas, igual que
>   la lista por local de antes.
> - **El inicio (productos de `/courier/discovery`) sigue por local.**
> - **Sin build:** es JS y sale por aire, siempre después del backend. Si el backend
>   no tiene `/catalog` (404), la app usa `GET /merchants`.
>
> Se apoya en el [plan 83](83-grupos-cartas-y-locales.md) (esquema 79, ya en
> producción) y en el [plan 82](82-integracion-comandas.md) (esquemas 80-81).

## Qué ve hoy la app (sin este plan)

| Caso | Hoy |
|---|---|
| Restaurante de un local y una carta (todos los actuales) | Igual que antes |
| Franquicia de 3 locales | 3 tarjetas, cada una con el nombre del **local** |
| Un local con 2 cartas (una cocina, dos conceptos) | 1 tarjeta, las dos cartas mezcladas (cada producto una vez, en su primera carta) |
| Ventas por carta de ese pedido | "Sin carta": la app no dice desde cuál pidió |
| Opción agotada en un local de un grupo con varios | Se muestra; el checkout la rechaza (`opcion_invalida`) |

## Qué cambia con este plan

1. **Tarjeta por carta** — el cliente elige qué comer ("Pizzas del Puerto"), no qué local.
2. **Local automático** — la app recibe ya resuelto el local que cubre la dirección y queda más cerca.
3. **Carrito por carta + local** — al cambiar de dirección, se revalida contra el local nuevo.
4. **El pedido lleva su carta** — ventas por carta correctas y comanda con el concepto correcto.
5. **Opciones del local** — la app pide las opciones de ese local: lo agotado no se muestra.

## Orden de entrega

```
1. Backend   (PR, desplegable en cualquier momento: la app vieja no lo nota)
2. Panel     (PR: logo y "publicada" de cada carta)
3. App       (rama lista; se mergea y se construye cuando haga falta)
```

Cada paso es aditivo. La app publicada sigue usando `GET /merchants`, el menú
por comercio y el checkout de siempre; la nueva usa las rutas nuevas. Las dos
conviven todo el tiempo que tarde la gente en actualizar.

---

## Parte A — Backend (aditivo, sin migración de datos)

### A1. Catálogo por carta — `GET /catalog`

`GET /catalog?lat&lng&kind?&q?` (JWT), la versión por carta de `GET /merchants`.

**Cómo resuelve el local de cada carta**, en una sola consulta:

1. Cartas publicadas (`menu_lists.is_published`) con al menos un local que las vende.
2. Por cada carta, sus locales **pedibles** (`SQL_COMERCIO_PEDIBLE`) cuyo radio cubre
   `(lat, lng)`; se queda con el **más cercano** (`DISTINCT ON (list_id) ORDER BY distancia`).
3. Si ningún local la cubre pero alguno está a menos de `CATALOGO_FUERA_DE_ZONA_KM`
   (env, 15 km), la carta sale con `outOfZone: true`. Más lejos, no sale.
4. Filtros `kind` (rubro del local) y `q` (nombre de la carta **o** de un producto suyo).

**Respuesta:**

```json
{ "cards": [{
  "listId": "…", "name": "Pizzas del Puerto", "logoUrl": "…", "kind": "RESTAURANTE",
  "groupId": "…",
  "outOfZone": false,
  "merchant": { "id": "…", "name": "Local Centro", "distanceKm": 1.2,
                "prepMinutes": 25, "rating": 4.6, "reviews": 31 },
  "promoCount": 2
}] }
```

- **Grupo de uno**: la carta se llama como el comercio (la migración 79 la creó así)
  y su logo cae al del comercio → la tarjeta es idéntica a la de hoy.
- **Calificación y promociones**: las del **local resuelto** (plan 83, "Lo que ve el
  cliente": un promedio del grupo escondería al local que atiende mal).
- **Logo**: `menu_lists.logo_file_name` → si falta, el del grupo → si falta, el del local.
- **Paginación**: igual que `/merchants` (`CATALOG_PAGE_SIZE`).

### A2. Menú de una carta en un local — `GET /merchants/:id/menu?listId=`

`fn_carta_del_local(p_merchant, p_list)` ya acepta la carta. La ruta:

- valida que el local venda esa carta (404 si no);
- devuelve solo sus categorías y productos (sin el `DISTINCT ON` entre cartas);
- agrega `listId`, `listName` y `listLogoUrl` a la respuesta.

Sin `listId`, la respuesta es la de hoy (app vieja).

### A3. Resolver de nuevo el local — `GET /catalog/lists/:listId/resolve?lat&lng`

Mismo criterio que A1 para una sola carta. `{ merchantId, merchantName, distanceKm,
menuVersion }`, o `409 { code: 'fuera_de_zona' }`. Lo usa el carrito al cambiar de dirección.

### A4. Checkout con carta — `menuListId` opcional

`POST /merchants/:id/checkout` acepta `menuListId`. Si viene:

- el local tiene que vender esa carta (`409 carta_no_disponible`);
- cada línea tiene que estar en esa carta o ser exclusivo del local (`409 linea_no_vendible`);
- el precio sale de `fn_carta_del_local(local, carta)` — el `price_override` de **esa**
  carta, no el de la primera;
- se guarda en `orders.menu_list_id` (hoy se deduce con `cartaDelPedido`).

Sin `menuListId`, como hoy.

La comanda ya usa `orders.menu_list_id` para el nombre de la carta (plan 82), así que
el concepto correcto sale impreso sin tocar `services/comandas.ts`.

### A5. Opciones por local

Ya está: `GET /menu-items/:id/options?merchantId=` aplica el agotado y el recargo
del local. Solo cambia la app (C5).

### Pruebas (`npm test`)

- Franquicia de 3 locales: cada dirección recibe su local más cercano que la cubre.
- Ningún local cubre: `outOfZone`; muy lejos: no sale.
- Local con 2 cartas: 2 tarjetas, cada una con su menú; un producto en las dos cartas con
  `price_override` distinto cobra el de la carta pedida.
- Grupo de uno: la tarjeta coincide con la de `GET /merchants` (nombre, distancia, promos).
- Carta no publicada: no sale en el catálogo, pero la app vieja la sigue viendo por comercio.
- `resolve`: cambia de local al moverse de zona; `409` fuera de zona.
- Checkout con `menuListId` ajena al local o con un producto de otra carta: 409.

---

## Parte B — Panel (prerequisito de la tarjeta por carta)

Hoy una carta no tiene logo ni se puede despublicar desde el panel.

| Qué | Dónde |
|---|---|
| Subir el logo de una carta | `POST /merchant/:id/group/lists/:listId/logo` (mismo bucket público que el logo del comercio, `merchantImages.ts`) + botón en `FilaCarta` |
| Publicar / despublicar una carta | El backend ya acepta `isPublished` en `PUT …/group/lists/:listId`; falta el interruptor en `FilaCarta` |
| Vista previa | "Así te verán tus clientes" de Configuración, por carta |

Despublicar es la forma de preparar una carta nueva sin que la vean los clientes, y de
pausar un concepto sin pausar el local.

---

## Parte C — App

Archivos que se tocan:
`services/merchantService.ts`, `store/courierStore.ts`, `store/cartStore.ts`,
`types/navigation.ts`, `screens/courier/{CourierHome, Comercios, Category, Promotions,
Merchant, Product, Cart, Checkout}Screen.tsx`, `CourierOrdersScreen.tsx` ("volver a pedir").

### C1. Tarjeta por carta

- `merchantService.getCatalog(lat, lng, kind?, q?)` → `CatalogCard[]`.
- `courierStore`: cachea tarjetas por la misma clave `lat,lng[,kind]`; `getMerchants` queda
  solo para lo que siga pidiendo por comercio.
- Las listas (inicio, comercios, categoría, promociones) pintan `card.name` y `card.logoUrl`,
  y debajo, chico: "Local Centro · 1,2 km · 25 min".
- `outOfZone`: tarjeta gris, "Fuera de tu zona", sin navegar.
- Navegación: `Merchant: { id: string; listId?: string }`. `listId` opcional para que los
  enlaces viejos (notificaciones, historial) sigan abriendo.

### C2. Local automático

- La pantalla de la carta recibe `{ id: merchantId, listId }` ya resueltos por el catálogo y
  pide `GET /merchants/:id/menu?listId=`.
- Encabezado: nombre y logo de la **carta**; línea "Te atiende Local Centro · a 1,2 km".
- Cerrado o pausado: el mismo aviso de hoy (`available`), pero con el nombre del local.

### C3. Carrito por carta + local

`cartStore`:

- Nuevos campos: `listId: string | null` (además de `merchantId` y `menuVersion`).
- Cambiar de carta vacía el carrito, igual que hoy al cambiar de comercio (un pedido, una
  carta: plan 83).
- `persist`: `STORAGE_VERSION = 2` con `migrate` (los carritos viejos quedan con `listId: null`
  y siguen el camino de hoy).

Al cambiar la dirección de entrega en el checkout:

1. `GET /catalog/lists/:listId/resolve?lat&lng`.
2. Mismo local: nada.
3. Otro local: se vuelve a pedir su menú y se recorre el carrito línea por línea (los
   productos tienen el mismo id en todos los locales del grupo):
   - lo que el local nuevo no vende o tiene agotado sale del carrito;
   - lo que cambió de precio se actualiza;
   - una hoja propia (no `Alert`, regla del ciclo 29) dice qué cambió antes de pagar.
4. `409 fuera_de_zona`: el checkout no deja pagar y ofrece cambiar la dirección.

`menuVersion` pasa a ser la del local nuevo; el 409 `menu_changed` del checkout sigue
siendo la red de seguridad.

### C4. El pedido lleva su carta

`CheckoutInput.menuListId = cart.listId` (si hay). Nada más en la app.

### C5. Opciones del local

`getMenuItemOptions(itemId, merchantId)` → `/menu-items/:id/options?merchantId=`.
`ProductScreen` ya tiene `merchantId` en sus parámetros.

> C5 es independiente y chico: puede ir en cualquier build anterior, sin esperar al resto.

### Verificación antes de la build

- `npx tsc --noEmit` en `mobile/`.
- Recorrido en el emulador contra el backend local, con datos de prueba de franquicia
  (3 locales, 2 cartas, un local con las dos):
  - tres direcciones distintas → tres locales resueltos;
  - dirección sin cobertura → tarjeta "Fuera de tu zona";
  - carrito armado en una zona y dirección cambiada a otra → hoja con los cambios;
  - pedido pagado → en el panel, venta en la carta correcta; con Comandas, la comanda
    con el concepto correcto;
  - opción agotada en un local → no aparece en el producto.
- Un comercio de un local y una carta: todas las pantallas iguales a la versión anterior.
- Notificación vieja (`merchant_order_*`) y "volver a pedir" del historial: abren sin `listId`.

### Build

Cambio de JS y de tipos, sin módulos nativos: build de EAS normal (`production`) y
publicación en Play. Sin `expo-updates`, la gente con la versión anterior sigue en el
camino de hoy hasta que actualice, y eso funciona (ver la tabla del principio).

## Fuera de alcance

- "Del mismo grupo" bajo la tarjeta (otras cartas del grupo) — plan 83, para después.
- Mezclar dos cartas en un carrito — se abre si los locales lo piden.
- Elegir el local a mano — la resolución automática es la regla; si un cliente lo pide,
  se agrega "Cambiar local" con la lista de los que cubren su dirección.
