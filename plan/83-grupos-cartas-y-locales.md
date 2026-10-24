# Ciclo 83 — Grupos, cartas y locales: franquicias y restaurantes con varios conceptos

> **Estado: plan, sin implementar.** Toca este repo (backend + app),
> `Restaurante-mandaditos` (panel) y `System-Comandas` (POS). Es la base del
> [plan 82](82-integracion-comandas.md): la integración con Comandas se apoya en
> este modelo y va después.

## Por qué

Hoy **ningún sistema sabe lo que es una franquicia**:

- En Mandaditos, `merchants` es un local físico con todo pegado: dirección,
  horario, radio, cuenta de cobro, carta, usuarios. Cinco locales de una marca
  son cinco comercios sin relación, con cinco cartas que se desordenan solas.
- En Comandas, `tenants` es la empresa, pero sin sedes dentro: una sola caja, un
  solo juego de mesas, un solo agente de impresión.

Y la realidad tiene dos formas distintas que el modelo tiene que cubrir sin
caminos especiales:

- **Franquicia idéntica**: diez locales que venden lo mismo.
- **Grupo con varios conceptos** (ejemplo hipotético, no es un cliente): El Jarrón tiene "Cevichería El Jarrón",
  "Pizzas El Jarrón" y "Parrillas El Jarrón", cada local vende uno distinto, y el
  del Centro vende dos desde la misma cocina.

La primera versión de este plan ponía la carta en la "marca" con excepciones por
local. Eso sirve para la franquicia idéntica y se rompe con El Jarrón, porque
mezcla **quién es el dueño** con **qué se vende**. Se separan.

## El modelo

```
Grupo "El Jarrón"                 ← dueño: usuarios de grupo, reportes consolidados
 │
 ├── Biblioteca de productos      ← cada producto existe UNA vez
 │     Ceviche clásico, Leche de tigre, Pizza americana,
 │     Parrilla para 2, Inca Kola 500 ml, Chicha morada...
 │
 ├── Cartas (lo que ve el cliente: nombre, logo, categorías, orden)
 │     "Cevichería El Jarrón"     → ceviches, leches, Inca Kola, chicha
 │     "Pizzas El Jarrón"         → pizzas, Inca Kola, chicha
 │     "Parrillas El Jarrón"      → parrillas, Inca Kola, chicha
 │
 └── Locales (donde se cocina, se cobra y se reparte)
       Local Malecón   → Cevichería
       Local Centro    → Pizzas + Parrillas       (una cocina, dos conceptos)
       Local Paita     → Cevichería
```

**Un local vende una o más cartas; una carta puede venderse en uno o más
locales.** Con eso:

| Caso | Cómo queda |
|---|---|
| Restaurante independiente (todos los de hoy) | 1 grupo, 1 carta, 1 local |
| Franquicia idéntica | 1 carta en 10 locales |
| Grupo con conceptos distintos | 3 cartas, cada local con la suya |
| Una cocina, dos conceptos (o cocina oculta) | 1 local con 2 cartas |
| Producto en todas las cartas (Inca Kola) | Un producto, referenciado por varias cartas. Se edita una vez |
| Plato propio de un franquiciado | Producto **exclusivo del local** (ver dueño y alcance) |

**No hay "comercio sin grupo".** Todo comercio pertenece a un grupo, aunque sea
de uno. Un solo camino de código.

## Opcional y progresivo

Ni Comandas ni las franquicias son obligatorias. Las dos cosas son independientes
y un restaurante puede estar en cualquiera de los cuatro casos:

| | Sin Comandas | Con Comandas |
|---|---|---|
| **Un local** (casi todos hoy) | Como hoy. Nada nuevo a la vista | Comanda automática y carta sincronizada (plan 82) |
| **Varios locales o cartas** | Grupo, cartas y locales solo en Mandaditos | Todo lo anterior, sincronizado con las sedes de Comandas |

**El grupo de uno es invisible.** Por dentro, un restaurante con un local es un
grupo con una carta y un local. En el panel no aparece "grupo", ni "cartas", ni
"locales": ve "Mi carta" y "Mi local", igual que hoy. No configura nada que no
usa.

**Lo nuevo aparece cuando hace falta**, no antes:

| Acción del dueño | Qué pasa por dentro | Qué cambia en el panel |
|---|---|---|
| "Abrir otro local" | Local nuevo **en el mismo grupo**, vendiendo la carta que ya tiene (o eligiendo otra) | Aparece el selector de local y la vista "Todos los locales" |
| "Crear otra carta" (otro concepto) | Carta nueva en la misma biblioteca: puede reusar productos (la Inca Kola) sin duplicarlos | Aparece "Cartas" |
| "Conectar Comandas" | Plan 82, en cualquier momento | Campos de Comandas en solo lectura, estado de la conexión |
| "Desconectar Comandas" | Mandaditos se queda con la última copia y vuelve a ser editable | Vuelve como estaba |

**Abrir otro local más adelante no exige migrar nada.** Esa es la razón de que
todo comercio nazca en un grupo: el día que abre el segundo local, el grupo ya
existe, la carta ya existe y el local nuevo solo se cuelga de ellos. Si el grupo
se creara recién en ese momento, habría que mover productos, categorías y
promociones de un comercio a un grupo con el negocio funcionando.

**El local nuevo pasa por lo mismo que cualquier comercio**: nace en
`PENDING_REVIEW` (licencia y carné sanitario de ESE local), y conecta SU cuenta de
cobro antes de aparecer en el catálogo (`sin_cobro`). Lo único que hereda es la
carta. Como hoy las altas de comercio las hace el admin, "abrir otro local" es
una solicitud del dueño del grupo que el admin aprueba; la carta ya viene puesta.

En Comandas es igual: toda empresa tiene una sede por defecto, invisible mientras
sea la única. Abrir la segunda sede activa el selector.

## Cómo lo hacen otros

Fuentes al final. Lo que se toma de cada uno:

- **Toast** (POS de cadenas): cada producto tiene **dueño** (quién lo edita) y
  **alcance** (dónde está disponible), y el alcance siempre queda dentro del
  dueño. Para variar por local se usan **versiones, no copias**: las copias
  duplican el producto en los reportes. El precio por local es un permiso que el
  corporativo libera **producto por producto**, siempre con un precio de grupo de
  respaldo.
- **Deliverect** (integrador POS ↔ apps de delivery): una cuenta con **varias
  marcas**, y cada pedido lleva el ID de su marca. Así un local recibe pedidos de
  varios conceptos.
- **Square**: cada producto está en todos los locales salvo excluidos, y **cada
  variante** tiene excepciones por local: precio y agotado.
- **Uber Eats**: horarios de feriado sobre el horario normal.

## Dueño único, en tres niveles

| Nivel | Es dueño de |
|---|---|
| **Producto** (biblioteca del grupo) | Nombre, descripción, foto, precio base, variantes, grupos de opciones, código PLU, área de cocina, **si el local puede cambiar el precio** (`price_locked`) |
| **Carta** | Qué productos incluye, en qué categoría y orden, precio propio en esa carta (opcional), nombre y logo |
| **Local** | Precio propio (solo si el producto no está bloqueado), oculto en este local, **agotado por variante** |

**Precio:** local > carta > base. La Inca Kola cuesta S/ 5 de base, S/ 6 en la
carta Pizzas, y en Paita S/ 6.50 si el grupo no bloqueó su precio.

**Agotado es por local y por variante, no por carta.** Si se acaba la chicha en
el Centro, desaparece de Pizzas y de Parrillas a la vez: es la misma jarra. Si se
acaba el 1/4 de pollo, el entero sigue a la venta.

### Dueño y alcance de un producto

Como en Toast, el alcance nunca sale del dueño:

| Dueño (`owner_merchant_id`) | Quién lo edita | Dónde se puede vender |
|---|---|---|
| `NULL` → del grupo | Usuarios del grupo | Cualquier local que venda una carta que lo incluya |
| Un local | Ese local y el grupo | **Solo ese local**, aunque esté en una carta compartida |

Así el franquiciado de Paita agrega su "Ceviche de conchas negras" a la carta
Cevichería sin que aparezca en Malecón, y sin un mecanismo aparte.

### Lo que NO se hace: copiar

Cuando un local quiere algo distinto, se usa una excepción (precio, oculto,
agotado) o un producto exclusivo. **Nunca una copia del producto del grupo**: dos
"Ceviche clásico" partirían en dos todos los reportes por producto, y un cambio
de foto o de PLU llegaría a uno solo.

## Lo que ve el cliente

**Cada carta es una tarjeta** en el catálogo, con su nombre y logo. Al entrar, la
app elige el local: de los que venden esa carta, el que cubre la dirección de
entrega, está pedible (`SQL_COMERCIO_PEDIBLE`) y queda más cerca. Si ninguno
cubre, la carta sale "fuera de tu zona".

La franquicia idéntica y El Jarrón se ven igual: el cliente elige qué quiere
comer, no qué local le conviene.

- **Un pedido, una carta.** No se mezcla Pizzas con Parrillas en el mismo carrito,
  aunque salgan de la misma cocina. Mantiene el carrito simple (hoy es por
  comercio y pasa a ser por carta + local). Se abre después si los locales lo
  piden.
- **Si el cliente cambia de dirección** y el local resuelto cambia, el carrito se
  revalida contra la carta de ese local: precios y agotados pueden ser otros. Es
  la misma revalidación del checkout por `menu_version` que ya existe.
- **Calificación**: la tarjeta muestra la del local resuelto. Cada local atiende
  distinto; un promedio del grupo escondería al que atiende mal.
- **"Del mismo grupo"**: línea opcional bajo la tarjeta con las otras cartas del
  grupo. Para después.

## Lo que se queda en el local

Todo lo que es operativo o legal, sin cambios respecto a hoy:

- **Cuenta de cobro** (Mercado Pago o QR Yape). El dinero entra a quien vende, y
  en una franquicia cada franquiciado suele tener su propio RUC: cobrar con la
  cuenta de otro es el mismo problema por el que se descartó Culqi (ciclo 81). Una
  cadena con un solo RUC conecta la misma cuenta en cada local.
- Documentos (licencia, carné sanitario, RUC).
- Horario, radio de reparto, tiempo de preparación, abierto / pausado.
- **Horarios de feriado** (nuevo): excepciones con fecha sobre `merchant_hours`.
- Personal del local (`merchant_users`, como hoy).

Las regalías del franquiciador se acuerdan fuera de la app, como hoy la comisión
de plataforma.

## Roles

| Rol | Puede |
|---|---|
| **Dueño de grupo** (`GROUP_OWNER`) | Biblioteca de productos, cartas, qué locales venden qué carta, bloquear precios, promociones de grupo, reportes consolidados, ver todos los locales |
| **Gestor de grupo** (`GROUP_MANAGER`) | Lo mismo menos usuarios del grupo |
| **Dueño de local** (`OWNER`, como hoy) | Excepciones de su local, productos exclusivos, horario, cobro, personal, sus reportes. **No ve otros locales** |
| **Personal** (`STAFF`, como hoy) | Tablero y cocina de su local |

Conectar la cuenta de cobro de un local sigue siendo solo de **su** dueño: el
grupo no conecta cuentas de cobro ajenas.

## Salida de un local del grupo

Un franquiciado que deja la marca **no pierde nada y no se lleva nada ajeno**:

1. Se crea un grupo nuevo para el local.
2. Se copian a ese grupo los productos que vendía (los del grupo, como copia
   nueva; sus exclusivos, movidos), con sus excepciones como precios base.
3. Su historial queda intacto: `merchant_order_items` guarda nombre, precio y
   opciones como snapshot, así que el pedido viejo se lee igual aunque el producto
   original siga en el grupo anterior.
4. El grupo anterior no pierde ningún producto.

Aquí la copia sí es correcta: son dos negocios distintos a partir de ese día.

---

## Mandaditos — datos

`79_grupos_cartas_locales.sql`:

| Tabla / columna | Para qué |
|---|---|
| `merchant_groups` | `name`, `logo_file_name`, `created_at` |
| `merchants.group_id` `NOT NULL` | El local pertenece a un grupo |
| `group_users` | `(group_id, user_id, group_role)` |
| `menu_items.group_id` | El producto es de la biblioteca del grupo |
| `menu_items.owner_merchant_id` | `NULL` = del grupo; con valor = exclusivo de ese local |
| `menu_items.price_locked` | El local no puede cambiar el precio |
| `menu_items.plu` | Código estable, `UNIQUE (group_id, plu)`. Lo usa el plan 82 |
| `menu_lists` | Las cartas: `group_id`, `name`, `logo_file_name`, `is_published` |
| `menu_categories.list_id` | Las categorías pasan de ser del comercio a ser de la carta |
| `menu_list_items` | `(list_id, item_id, category_id, sort_order, price_override)` |
| `merchant_menu_lists` | Qué cartas vende cada local |
| `menu_item_local_overrides` | `(merchant_id, item_id, price, is_hidden)` |
| `menu_option_local_overrides` | `(merchant_id, option_id, price_delta, sold_out)` — agotado por variante |
| `merchant_hour_exceptions` | Feriados: fecha, cerrado o franja especial |
| `orders.menu_list_id` | De qué carta es el pedido (comanda, reportes, DW) |
| `menu_promotions` | Alcance `GRUPO` / `CARTA` además de los de hoy |

`menu_version` sigue siendo del local: sube con cualquier cambio que afecte lo que
ese local vende, venga del producto, de la carta o de su excepción.

**DW:** `dim_merchant` gana grupo y `fact_pedidos` gana `carta_key`. Antes de
tocar `fn_sincronizar_pedido`, leerla de la base (ver la advertencia de AGENTS.md).

### Migración sin pérdida

Cada comercio de hoy pasa a:

1. Un grupo con su mismo nombre y logo.
2. Una carta con su mismo nombre, con sus categorías y productos en el mismo orden.
3. Sus productos con `group_id` del grupo nuevo y `owner_merchant_id = NULL`.
4. El local vendiendo esa carta.

**Para el cliente no cambia nada**: mismo catálogo, mismos precios, mismos IDs de
producto. Se comprueba con `replay_schema.sh` y comparando el catálogo servido
antes y después, comercio por comercio. Se aplica primero en la base local
(regla de AGENTS.md) y a producción solo a propósito, con el dueño de acuerdo.

## Comandas — datos

| Cambio | Para qué |
|---|---|
| `tenant` = **grupo** (ya existe) | Sin cambio de concepto |
| `locations` (nueva) + sede por defecto en cada empresa | Igual que la empresa `kodigma` por defecto de la migración multi-tenant |
| `location_id` en lo operativo: `zones`, `tables`, `table_sessions`, `orders`, `shifts`, `transactions`, `cash_movements`, `printers`, `printer_mappings`, `print_agents`, `print_jobs` | Cada sede con su salón, su caja, su cuadre y sus comanderas |
| `BelongsToLocation` (scope global, como `BelongsToTenant`) | La sede sale de la sesión, nunca del request |
| `location_user` | Usuarios asignados a una o más sedes; admin sin sede = admin de grupo |
| `menus` (cartas), `menu_menu_items`, `location_menus` | Qué cartas vende cada sede: el mozo de la pizzería no ve ceviches |
| `menu_items.owner_location_id`, `price_locked`, `plu`, `version` | Mismo modelo de dueño y alcance; PLU y versión para el plan 82 |
| `location_item_overrides`, `location_variant_overrides` | Precio, oculto, agotado y **stock** por sede (hoy `stock`/`tracks_stock` están en el producto) |
| Reportes por sede y consolidados | `useReports` y las vistas materializadas ganan la dimensión sede |

> ⚠ **Es la parte más pesada de todo el plan**: toca el núcleo del POS (salón,
> caja, cuadre ciego, impresión). Se hace con la sede por defecto primero —todo
> sigue funcionando igual con una sede— y con los 262 tests de PHPUnit en verde
> antes de habilitar una segunda.

## Orden de trabajo

1. **Mandaditos, grupos:** `merchant_groups`, `merchants.group_id`, `group_users`
   y la migración "un grupo por comercio". Sin cambio visible.
2. **Comandas, sedes:** `locations`, sede por defecto, `location_id` y
   `BelongsToLocation` en lo operativo, usuarios por sede.
3. **Cartas en los dos sistemas:** biblioteca, cartas, dueño y alcance,
   excepciones por local y por variante, precio bloqueable. Migración "una carta
   por comercio" en Mandaditos y "una carta por empresa" en Comandas.
4. **Roles de grupo y reportes consolidados**, en el panel y en Comandas.
5. **App:** tarjeta por carta, resolución del local por dirección, carrito por
   carta + local, feriados.
6. **Plan 82** sobre local ↔ sede y carta ↔ carta.

## Estado (2026-10-24)

Hecho en backend y panel, rama `feat/grupos-cartas-locales` (los dos repos):

- `79_grupos_cartas_locales.sql`: grupo, cartas, excepciones por local y por
  variante, feriados, `orders.menu_list_id`, `fn_carta_del_local` (única fuente
  de qué vende un local y a cuánto) y `fn_franjas_hoy`. Triggers: todo comercio
  nace con grupo y carta; el dueño del único local es dueño del grupo.
- Rutas `/merchant/:id/group/...` (cartas, biblioteca, abrir local, equipo,
  ventas por local y por carta), excepciones del local y feriados.
- Panel (spec 004): sección Mi grupo, carta con permisos de franquiciado,
  feriados, cambio de local.
- **La app no cambia** y sigue funcionando: mismas rutas y respuestas. Con un
  local que vende varias cartas, la app vieja las ve fusionadas (cada producto
  una vez, en su primera carta).

Pendiente: promociones de grupo/carta (hoy siguen siendo por local), DW
(`dim_merchant` con grupo, `carta_key`), salida de un local del grupo, la app
(paso 5) y el plan 82.

## Para después

- Grupos de locales por región (Toast: Corporativo > Franquicias Norte > Boston).
  Con un piloto en Paita sobra.
- Cambios de precio programados.
- Un pedido con varias cartas del mismo local.
- "Del mismo grupo" en el catálogo.
- Regalías del franquiciador cobradas dentro (Mercado Pago `marketplace_fee`).

## Abierto

- **¿Hay franquiciados con RUC propio en el piloto, o solo cadenas propias?** El
  modelo sirve para los dos; con solo cadenas propias, el rol "dueño de local que
  no ve otros locales" puede esperar.

## Fuentes

- Toast: [MLM](https://support.toasttab.com/en/article/Copying-Menus-to-Other-Locations-Using-Multi-Location-Management), [owner/target y versiones](https://doc.toasttab.com/doc/platformguide/platformMenuManagerMenuAndMultiLocationRestaurants.html), [precio por local](https://support.toasttab.com/en/article/Location-Specific-Pricing-Master-Menu-Management-1492786563831), [habilitar precio por local](https://doc.toasttab.com/doc/platformguide/adminEnablingAndSettingLocationSpecificPrices.html), [estaciones de preparación por sede](https://support.toasttab.com/en/article/Managing-Prep-Stations-with-Multi-Location-Management)
- Deliverect: [marcas por cuenta](https://developers.deliverect.com/v1.1-restaurants/docs/how-to-handle-account-brands), [marcas virtuales](https://pos.toasttab.com/integrations/deliverect)
- Square (foro de desarrolladores): [presencia por local](https://developer.squareup.com/forums/t/set-present-locations-for-item-and-item-variation/14913), [agotado por variante y local](https://developer.squareup.com/forums/t/clarification-on-catalog-api-sold-out-and-track-inventory-behavior-for-variation-location-overrides/26282)
- Uber Eats: [Marketplace APIs (horarios de feriado, pausa)](https://developer.uber.com/docs/eats/introduction)
