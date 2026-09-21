# Ciclo 69 — La oferta se planta delante, y la notificación lleva a ella

## Contexto

El ciclo 68 hizo que el evento `bid:new` llegara a toda la app, pero lo único que lo mostraba
fuera del seguimiento era un toast de tres segundos. Una oferta dura dos minutos y hay que
**decidir** sobre ella: mirar el precio, ver quién es, elegir. Un toast que se va solo no alcanza.

Y la notificación push, que era el respaldo para la app en segundo plano, tampoco servía: el
backend la manda con `type: 'new_bid'`, un tipo que **la app no conocía**, así que tocarla no
llevaba a ninguna parte.

## Alcance

| Componente | Qué se hace |
|---|---|
| Backend | La push de oferta dice "pedido" o "mandado" según el rubro, y lo manda en los datos |
| Esquema | `order_bids.created_at/expires_at` pasan a `TIMESTAMPTZ` |
| Mobile — push | Tipo `new_bid` y enrutado al seguimiento que corresponda |
| Mobile — hoja | `OfertaEntranteSheet`: la oferta sobre cualquier pantalla, con "Elegir" |
| Mobile — navegación | `CourierModule` estaba mal tipado y su navegación anidada no llegaba |

## 1. La hoja

`OfertaEntranteSheet` se dibuja **sobre** el navegador, no dentro de una pantalla: ese es el
punto. Muestra hasta tres ofertas con `BidRow` —la misma fila que usan el seguimiento de Courier
y la hoja de búsqueda de mandados—, y se puede elegir repartidor sin ir a ningún lado.

`ofertasStore` decide cuándo aparece:

- **Silenciados**: la pantalla del pedido ya las muestra. Taparle al usuario la lista que está
  mirando no le añade nada y le quita media pantalla. `useSilenciarOfertas` lo hace con
  `useFocusEffect` en el seguimiento de Courier y en la búsqueda de mandados.
- **Descartados**: cerró la hoja de ese pedido. No vuelve a saltar hasta que llegue una oferta
  *nueva* — insistir con la misma es lo que enseña a cerrar sin leer.
- **Uno a la vez**: dos hojas apiladas no se leen. Gana el pedido con la oferta más barata.

### El selector que colgó la app

`pedidoConOfertasVisible` arma un objeto nuevo en cada llamada. Pasado como selector de zustand
v5 —que compara por identidad— cada render producía "otro" estado y el componente se
re-renderizaba sin parar:

```
Maximum update depth exceeded ... at OfertaEntranteSheet
```

Pantalla negra. Se arregló seleccionando los trozos de estado por separado, que sí son estables,
y calculando en un `useMemo`. Queda anotado en el propio store para que nadie lo vuelva a pasar
como selector.

## 2. La cuenta atrás decía 301:59

`order_bids.expires_at` era `timestamp` sin zona. La sesión de Postgres corre en UTC, así que lo
guardado es hora UTC; el backend corre en `America/Lima`, y `new Date(valor)` lo leía como hora
local. El `toISOString()` que viajaba a la app iba **cinco horas al futuro**.

El servidor nunca se equivocó —compara en SQL, donde los dos lados son naive—, pero la app sí:
una oferta de dos minutos mostraba `301:59`, y la poda local de vencidas no se disparaba nunca.
Una oferta muerta seguía ofreciendo el botón de elegir hasta que llegara el `bid:gone` del
barrido.

`67_ofertas_con_zona.sql` las pasa a `TIMESTAMPTZ` reinterpretando lo guardado como UTC.

> Hay más columnas `timestamp` sin zona en el esquema (`orders.created_at`, entre otras). Esta
> migración toca solo las que estaban rompiendo algo a la vista.

## 3. `CourierModule` no llevaba al seguimiento

Estaba tipado como `NavigatorScreenParams<CourierStackParamList>`, y no era cierto: la ruta que
existe ahí es el **drawer**, cuya única pantalla es `Main`. Navegar con
`{ screen: 'CourierTracking' }` no coincidía con nada y el drawer caía en su pantalla inicial.

Por eso tocar la notificación de "tu pedido está listo" (ciclo 44) nunca llevó al seguimiento —el
defecto llevaba ahí desde entonces, callado—. Ahora hay `CourierDrawerParamList` y los tres
sitios navegan anidando bien:

```ts
navegar('CourierModule', {
  screen: 'Main',
  params: { screen: 'CourierTracking', params: { orderId } },
})
```

`navigationRef` existe porque la hoja vive fuera de cualquier pantalla y ahí `useNavigation` no
tiene de dónde colgarse.

## Verificación

Con los dos emuladores en sesión y el cliente fuera del seguimiento:

| Caso | Resultado |
|---|---|
| Oferta de S/ 7.00 | La hoja sube con "Tenés una oferta", nombre, precio y botón Elegir |
| Segunda oferta | Se apilan las dos, ordenadas por precio |
| Cuenta atrás tras la migración | `1:59` y bajando, en vez de `301:59` |
| Toast + hoja | Conviven: el toast avisa, la hoja deja actuar |
| "Ver el pedido" | Cae en el seguimiento de Courier del pedido correcto, con la navegación anidada corregida |
| Silenciado | Al llegar al seguimiento, la hoja desaparece: la pantalla ya lista las ofertas |

Pendiente de comprobar en un dispositivo con token push registrado: la notificación y su toque.

## Lo que falta

- **El cliente de prueba no tiene token push registrado** (`push_tokens` no tiene fila para
  `cliente@mandaditos.pe`), así que la notificación no llega a ese emulador aunque el backend la
  mande. Hay que revisar por qué no se registró al iniciar sesión.
- Sigue pendiente la opción 3 de la lista original: reusar `ActiveOrderBanner` en la portada de
  Courier.
