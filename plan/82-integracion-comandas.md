# Ciclo 82 — Integración con Comandas Codigma: comanda automática y carta sincronizada

> **Estado (2026-10-24): partes 1 y 2 hechas.** Ramas `feat/grupos-cartas-locales`
> aquí y en el panel; `feat/integracion-mandaditos` en Comandas (feature
> `25-integracion-mandaditos`). Probado de punta a punta en local con los tres
> sistemas levantados.
>
> - **Comanda automática** (esquema 80, `services/comandas.ts`).
> - **Ventas en Comandas**: cada delivery es un cobro con método `mandaditos`,
>   sin turno. Cuenta en reportes; nunca en el cuadre de caja.
> - **La vuelta**: pestaña Delivery en la caja de Comandas (Listo, ± minutos) y
>   avisos firmados `ready`, `prep`, `printed` → `POST /webhooks/comandas`.
> - **Carta sincronizada** (esquema 81, `services/cartaComandas.ts`): asistente
>   con foto previa y bitácora, avisos `product` con versión, reconciliación
>   cada 15 min, archivado en vez de borrado, 409 en los campos de Comandas.
>
> Pendiente: grupos de opciones propios en Comandas (hoy viajan como
> modificadores) y emparejar carta ↔ carta (hoy cada sistema decide qué carta
> lleva cada producto; Comandas manda si una sede lo vende). Especificado en
> Comandas: `.speckit/features/26-opciones-y-cartas-mandaditos/specify.md`.
>
> **Producción:** `MANDADITOS_WEBHOOK_URL=https://api.mandaditos.codigma.pe/webhooks/comandas`
> en los servicios `backend` **y** `worker` de Comandas (el aviso lo encola el
> backend y lo envía el worker). Sin ella no se avisa y todo lo demás funciona.
>
> **Plan original:** Toca tres repos: este (backend + app),
> `Restaurante-mandaditos` (panel del comercio) y `System-Comandas` (POS + agente
> de impresión).
>
> **Se apoya en el [plan 83](83-grupos-cartas-y-locales.md)**: grupos, cartas y
> locales. La integración vincula **grupo ↔ empresa**, **carta ↔ carta** y
> **local ↔ sede**, nunca comercio ↔ empresa a secas. El 83 va primero: hacer la
> integración sobre el 1:1 de hoy obligaría a rehacerla.
>
> **La integración es opcional.** Un restaurante sin Comandas sigue exactamente
> como hoy. Y no hace falta tener varios locales para conectarla: un restaurante
> de un local es un grupo de uno con una carta y una sede (ver "Opcional y
> progresivo" en el plan 83), y se vincula igual.

## Por qué

Un restaurante que usa las dos cosas hoy trabaja doble: el pedido de Courier
aparece en el tablero del panel de Mandaditos y alguien lo vuelve a teclear en el
POS para que salga por la comandera. Y mantiene dos cartas: cambia un precio o se
le agota un plato en Comandas y la app sigue vendiéndolo al precio viejo.

Comandas ya resuelve la parte difícil de imprimir: `PrintingService::dispatchKot`
reparte la comanda por área (cocina, barra), hay cola con reintentos, y el
`print-agent` en Go retira los trabajos desde el local sin abrir puertos. Lo que
falta es que el pedido de Mandaditos entre a ese camino, y que las dos cartas
dejen de ser dos.

## Cómo lo hacen otros

Toast, Deliverect, Uber Eats, Square, Rappi y PedidosYa coinciden en lo que
importa aquí (fuentes al final):

- **El POS es la fuente de verdad de la carta** y los canales de venta cuelgan de
  él. Deliverect importa la carta del POS; PedidosYa la recibe del POS vía
  integradores.
- **Los productos se cruzan por un código estable (PLU)**, no por el nombre.
- **El pedido dice de qué marca es y qué tipo es** (delivery, recojo) y eso sale
  impreso.
- **El POS devuelve el estado y ajusta el tiempo de preparación.**
- **Avisos cortos y lectura después**: Uber Eats responde 200 al instante y lee
  el pedido de un enlace.
- **Un local que falla se pausa solo** (Uber Eats tras dos pedidos no listos;
  Rappi lo saca de línea si no acepta en ~4,5 min).
- **Publicar la carta entera reemplaza la anterior** (Uber Eats, Deliverect): un
  error vacía la tienda. Por eso aquí los cambios van producto por producto.

## Las reglas que no se rompen

1. **Sin integración, cada sistema es dueño de su carta.** Nadie depende del otro.
2. **Con integración, cada campo tiene UN dueño.** Nunca dos sistemas editan el
   mismo dato: eso es un conflicto sin árbitro y, tarde o temprano, un dato
   perdido.
3. **Sincronizar no pierde datos.** Nada se borra, nada se pisa sin que quede el
   valor anterior, y el primer emparejamiento se previsualiza antes de aplicarse.

---

## Parte 1 — La comanda automática

```
pago confirmado ─► anunciarPedidoPagado ─► fila en outbox (misma transacción)
                                              │
                          barrido Node (15 s, backoff, tope de intentos)
                                              ▼
            POST {comandas}/api/integrations/mandaditos/orders  (token del grupo)
                                              ▼
            Order en Comandas (sede del local, source = 'mandaditos', sin mesa)
                                              ▼
                     dispatchKot ─► print-agent DE ESA SEDE ─► comanderas
```

**El gancho es uno solo:** `anunciarPedidoPagado` (`services/cobroComercio.ts`).
Lo alcanzan los dos caminos de cobro, Mercado Pago y el QR confirmado a mano
(`pagoManual.ts`).

**Outbox, no llamada directa.** `anunciarPedidoPagado` corre dentro del webhook o
de la conciliación de un pago. Si Comandas está caído, el cobro no puede fallar
ni quedarse colgado esperando un timeout. Se escribe la fila en
`merchant_order_dispatch` y la entrega la hace un barrido, igual que el anuncio a
la flota en `orderSweep`.

**Idempotencia en las dos puntas.** Mandaditos manda `order_id` como
`external_id`. Comandas guarda `(tenant_id, source, external_id)` con índice
único: un reintento después de un timeout devuelve la orden que ya existe, no
imprime otra comanda.

**A qué sede va.** A la vinculada al local que vendió (`merchant_location_links`).
Cada sede tiene su agente de impresión y sus comanderas (plan 83).

**Qué viaja.** Código corto, **carta** (para que la cocina sepa de qué concepto
es en un local con dos), ítems con su **código PLU**, cantidades, opciones como
`modifiers`, notas, minutos de preparación prometidos y la marca de tipo. El
encabezado impreso queda así:

```
DELIVERY · Pizzas El Jarrón · #A7K2
PAGADO — MANDADITOS
```

**Sin dirección ni teléfono del cliente**: la cocina no los necesita, igual que
el tablero de hoy.

**Anular.** Cancelación o reembolso total de comida ya enviada →
`POST .../orders/{externalId}/cancel` → `dispatchVoid` imprime "ANULADO" en las
mismas comanderas. Va por la misma outbox.

**Contabilidad en Comandas.** Entra pagado con método `MANDADITOS`. Cuenta en
ventas y reportes por producto; **no** toca el cuadre ciego de caja, porque ese
dinero nunca pasó por el cajón.

**Cuando falla.** Tras el tope de intentos el pedido queda marcado "comanda no
impresa": aviso en el tablero del panel y botón Reimprimir. El tablero sigue
funcionando siempre: la integración agrega un camino, no reemplaza el que hay.

**Pausa automática.** Si un local acumula comandas sin imprimir (Comandas caído,
agente apagado, sede sin impresora), Mandaditos lo **pausa solo** con
`paused_until` —que ya existe y vence sola— y avisa al dueño. Vender lo que la
cocina no ve es peor que dejar de vender un rato. Umbral inicial: 2 comandas
seguidas fallidas o una sin imprimir por más de 5 min, como variables de entorno.
Se despausa sola al volver a imprimir, o a mano desde el panel.

**Vuelta (Comandas → Mandaditos).** Avisos firmados (HMAC) por el mismo canal de
la Parte 2:

| Evento en Comandas | Efecto en Mandaditos |
|---|---|
| Cocina marca listo | `merchant_orders` → `READY`, como si lo tocara el panel |
| Cocina ajusta minutos | Mismo efecto que la ruta de ajuste de preparación que ya existe (solo en `PREPARING`) |
| Impreso confirmado por el agente | Se limpia "comanda no impresa" y cuenta para despausar |

---

## Parte 2 — La carta sincronizada

El modelo de carta —biblioteca de productos del grupo, cartas que los
referencian, excepciones por local y por variante— está en el
[plan 83](83-grupos-cartas-y-locales.md). Aquí solo va qué sistema es dueño de
cada dato cuando hay integración, y cómo viajan los cambios.

### Quién es dueño de qué

| Dato | Sin integración | Con integración |
|---|---|---|
| Producto: nombre, precio base, **código PLU**, área de cocina, variantes | Cada uno | **Comandas** |
| Qué productos vende cada sede (cartas y su contenido) | Cada uno | **Comandas**: el salón lo necesita para operar |
| Precio por local, y si el local puede cambiarlo | Cada uno | **Comandas** |
| Agotado por local y por variante | Cada uno | **Comandas** (agotado en salón = agotado en la app) |
| Precio delivery | — | **Mandaditos**, opcional (`delivery_price`; NULL = el de Comandas) |
| Grupos de opciones ("elige 2 cremas", "+ queso") | Mandaditos | **Mandaditos** |
| Foto, descripción, logo de la carta, orden y categorías visibles | Mandaditos | **Mandaditos** |
| Publicado en la app | Mandaditos | **Mandaditos** |
| Promociones | Mandaditos | **Mandaditos** |

Resumen: **Comandas manda lo operativo, Mandaditos lo comercial.**

En el panel, los campos que manda Comandas quedan de solo lectura con la leyenda
"se edita en Comandas". El servidor lo impone también: un `PUT` del panel sobre
un campo de Comandas en un producto vinculado responde 409, no lo ignora en
silencio.

**Por qué las opciones se quedan en Mandaditos.** Comandas solo tiene variantes
(una opción excluyente con precio propio) y modificadores de texto libre en la
orden. Los grupos con mínimo y máximo de Mandaditos no tienen dónde vivir allá.
Llevarlos a Comandas es lo correcto a largo plazo —el mozo también los
necesita—, pero es una funcionalidad del POS y no de la integración. Mientras
tanto viajan en la comanda como `modifiers`, que Comandas ya imprime.

**Por qué el precio delivery es de Mandaditos.** Es habitual cobrar en delivery
más que en salón. Y es lo que evita perder datos al vincular: si los dos lados
tienen el mismo producto con precios distintos, el de Mandaditos no se pisa,
pasa a `delivery_price` y el local decide si lo quita.

### Activar: una vez por grupo

Como en Uber Eats: el dueño del grupo conecta Comandas **una sola vez** (token de
integración generado en Comandas, se muestra una vez), y en la misma pantalla
empareja **local ↔ sede** y **carta ↔ carta**. No se pega un token por local.
Un local sin sede emparejada sigue funcionando como hoy, sin comanda automática.

### Vincular la carta: el asistente

Vincular nunca aplica nada directamente. Se corre **una vez por grupo**, no por
local. Son tres pasos:

1. **Foto de seguridad.** Se guarda la carta completa de los dos lados en
   `menu_sync_snapshots` (JSON), antes de tocar una fila.
2. **Propuesta.** Primero cruza por **código PLU** donde los dos lados lo
   tengan. Lo que queda, por nombre normalizado (sin tildes, minúsculas,
   similitud), y dentro del producto, variantes contra opciones. Cada producto
   cae en una de cuatro bandejas:

   | Bandeja | Propuesta por defecto | Alternativas |
   |---|---|---|
   | Pareja segura (mismo PLU, o nombre casi idéntico) | Vincular | Separar |
   | Pareja dudosa | **Nada hasta que el local elija** | Vincular / tratar como distintos |
   | Solo en Comandas | Crear en Mandaditos **oculto** | Dejar fuera |
   | Solo en Mandaditos | Crear en Comandas, pidiendo `food`/`drink` (sugerido por el nombre de la categoría) | Dejar fuera |

   Los casos de "uno de los dos está vacío" son este mismo asistente con todo en
   las dos últimas bandejas. No son un camino aparte.
3. **Aplicar.** El local ve la propuesta completa con las diferencias campo por
   campo y confirma. Al vincular, **el PLU de Comandas se copia a Mandaditos**
   (o Comandas genera uno para lo creado desde Mandaditos): desde ahí todo se
   cruza por código y renombrar "Pollo 1/4" ya no rompe nada. Se aplica en una
   transacción por lado; si Comandas falla a la mitad, Mandaditos no queda
   vinculado a medias.

**Lo que viene de Comandas entra oculto.** No todo se vende por delivery:
productos `internal`, cerveza sin licencia de reparto, el menú del día de salón.
Publicar es una decisión del local, no un efecto de vincular.

### Las garantías de no perder datos

| Riesgo | Cómo se evita |
|---|---|
| Un valor de Mandaditos pisado por el de Comandas al vincular | Cada valor que cambia queda en `menu_sync_log` (antes / después / origen). Precio distinto → `delivery_price`, no se descarta |
| Un producto borrado en Comandas | Se **oculta** en Mandaditos (`is_archived`), nunca se borra: `merchant_order_items` lo referencia y el historial quedaría huérfano |
| Una foto o descripción perdida | Son de Mandaditos; la sincronización no las escribe. Solo si están vacías se copia la imagen de Comandas |
| Un emparejamiento equivocado | Desvincular un producto devuelve sus valores desde el log; la foto inicial permite reconstruir la carta entera |
| Avisos que llegan desordenados | Cada aviso trae la versión del producto; se aplica solo si es mayor que la guardada |
| Un aviso perdido deja la carta desfasada | Reconciliación completa cada 15 min contra `GET /menu` de Comandas, además de los avisos |
| Una carta entera reemplazada por error | No existe "publicar carta completa": los cambios viajan producto por producto |
| Desvincular el grupo | Mandaditos conserva la última copia de cada producto y vuelve a ser editable. Nada desaparece de la app |
| Dos personas aplicando el asistente a la vez | `pg_advisory_xact_lock` por grupo, como el tope de adjuntos del ciclo 41 |

### Cómo viajan los cambios

- **Comandas → Mandaditos: aviso corto, lectura después.** El aviso solo dice
  `{ kind: 'product', id, version }` (o `availability`, `location_menu`).
  Mandaditos responde 200 al instante, encola, y lee el estado actual con
  `GET /menu/products/{id}`. Así un aviso nunca trae datos viejos y el orden de
  llegada no importa: manda la versión. Aplica los campos de los que Comandas es
  dueño, escribe el log y sube `merchants.menu_version` (el caché de la app ya la
  usa, ciclo 44).
- **Mandaditos → Comandas:** solo en el asistente (crear en Comandas). Ya
  vinculados, Mandaditos no escribe la carta de Comandas.
- **Agotado:** mismo canal, pero es lo que más importa que llegue rápido. Si el
  aviso falla, la reconciliación lo corrige en menos de 15 min.

---

## Datos nuevos

**Mandaditos** — `80_integracion_comandas.sql` (el `79_` es del plan 83):

| Tabla / columna | Para qué |
|---|---|
| `group_integrations` | Grupo ↔ empresa de Comandas: `base_url`, token cifrado (`secretBox`, `PAYMENT_TOKEN_KEY`), `status`, `linked_at`, `last_ok_at`, `last_error` |
| `merchant_location_links` | Local ↔ sede. `UNIQUE` en las dos columnas |
| `menu_list_links` | Carta ↔ carta de Comandas |
| `menu_items.plu` | Código estable, copiado de Comandas al vincular. `UNIQUE (group_id, plu)` |
| `menu_items.synced_version` | Última versión aplicada de Comandas |
| `menu_variant_links` | Variante ↔ `comandas_variant_id` |
| `menu_items.delivery_price`, `is_archived` | Precio propio de delivery; ocultar sin borrar |
| `menu_sync_snapshots` | Carta completa de los dos lados al vincular |
| `menu_sync_log` | Cada campo cambiado: antes, después, origen, quién |
| `merchant_order_dispatch` | Outbox: `order_id`, `kind` (`CREATE`/`CANCEL`), intentos, próximo intento, último error, `comandas_order_id`, `printed_at` |
| `integration_inbox` | Avisos recibidos de Comandas, para responder 200 al instante y procesar después |

**Comandas** — migraciones Laravel:

| Cambio | Para qué |
|---|---|
| `orders.source`, `orders.external_id`, `UNIQUE (tenant_id, source, external_id)` | Idempotencia de la comanda |
| Orden sin mesa (canal delivery) con carta y tipo en el payload del KOT | Hoy `dispatchKot` asume `table` y `session` |
| `menu_items.plu` (`UNIQUE` por empresa) y `version` que sube en cada cambio | Cruce por código y orden de los avisos |
| `integration_tokens` (solo hash, se muestra una vez) | Mismo patrón que el token del print-agent |
| Outbox de avisos hacia Mandaditos | Cambios de carta, agotado, listo, minutos, impreso |
| `GET /api/integrations/mandaditos/menu` y `/menu/products/{id}` | Lectura después del aviso y reconciliación |
| Método de pago `MANDADITOS` fuera del cuadre de caja | Reportes sin descuadre |

## Orden de trabajo

Requiere el plan 83 (pasos 1-3 de ese plan) antes de empezar.

1. **Comandas:** orden con `source`/`external_id`, canal sin mesa, encabezado con
   carta y tipo, token de integración, `POST /integrations/mandaditos/orders` y
   `/cancel`. PHPUnit.
2. **Mandaditos:** `80_integracion_comandas.sql`, activación por grupo, outbox,
   gancho en `anunciarPedidoPagado` y en reembolsos, barrido de entrega, pausa
   automática. Pruebas en `npm test` contra un Comandas simulado (mismo patrón
   que el MP simulado del ciclo 81).
3. **Panel:** conectar el grupo, emparejar local ↔ sede, estado de la conexión,
   "comanda no impresa" y Reimprimir. **Aquí ya hay valor en producción**: la
   comanda sale sola, con ruteo por categoría como respaldo.
4. **Carta:** PLU y versión en Comandas, `GET /menu`, asistente de vinculación con
   previsualización, snapshots, log y campos de solo lectura en el panel.
5. **Carta en vivo:** avisos cortos con versión, `integration_inbox`,
   reconciliación de 15 min, agotado por variante y local.
6. **Vuelta:** listo, minutos de preparación e impreso confirmado.
7. **Después, en Comandas:** grupos de opciones propios. Cuando existan, su dueño
   pasa a ser Comandas y se migran con el mismo asistente.

## Abierto

- Si en vez de pegar el token se hace un flujo de autorización tipo OAuth, como
  Uber Eats. Pegar el token alcanza para el piloto.
- Comandas como centro del ecosistema: con estas piezas (carta con código, pedido
  con carta y tipo, estado de vuelta, agotado por local), un restaurante en
  Comandas podría sumar PedidosYa o Rappi a través de un integrador como
  Deliverect sin rehacer nada. No es de este ciclo.

## Fuentes

- Toast: [MLM](https://support.toasttab.com/en/article/Copying-Menus-to-Other-Locations-Using-Multi-Location-Management), [owner/target y versiones](https://doc.toasttab.com/doc/platformguide/platformMenuManagerMenuAndMultiLocationRestaurants.html), [precio por local](https://support.toasttab.com/en/article/Location-Specific-Pricing-Master-Menu-Management-1492786563831)
- Deliverect: [marcas](https://developers.deliverect.com/v1.1-restaurants/docs/how-to-handle-account-brands), [integración POS](https://resources.developers.deliverect.com/en/articles/13628895-pos-integration-overview), [order webhook](https://developers.deliverect.com/reference/post-orders-webhook), [PedidosYa](https://www.deliverect.com/en/integrations/pedidosya), [Rappi](https://help.deliverect.com/en/articles/7979380-rappi-integration-overview)
- Uber Eats: [Marketplace APIs](https://developer.uber.com/docs/eats/introduction), [subir carta por tienda](https://developer.uber.com/docs/eats/references/api/v2/put-eats-stores-storeid-menu), [pedidos](https://developer.uber.com/docs/eats/guides/order-integration), [webhooks](https://developer.uber.com/docs/eats/guides/webhooks), [auto-pausa](https://merchants.ubereats.com/ar/en/resources/learning-center/store-integration)
- Square (foro de desarrolladores): [presencia por local](https://developer.squareup.com/forums/t/set-present-locations-for-item-and-item-variation/14913), [agotado por variante y local](https://developer.squareup.com/forums/t/clarification-on-catalog-api-sold-out-and-track-inventory-behavior-for-variation-location-overrides/26282)
- Rappi: [Partners API (catálogo de terceros, no oficial)](https://apis.io/apis/rappi/partners-api/)
- PedidosYa: sin documentación pública; [Sinqro](https://sinqro.com/store/pedidosya) describe el emparejamiento automático o manual
