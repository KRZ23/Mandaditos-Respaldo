# Ciclo 68 — Las ofertas llegan aunque no estés mirando

## Contexto

Un repartidor ofertó sobre un pedido de Courier y el cliente no vio nada. La oferta existió —en la
base quedó registrada y expiró sola sin que nadie la eligiera—, el backend hizo lo suyo: emitió
`bid:new` y disparó la push.

El problema estaba en quién escuchaba.

`bid:new` se emite **solo a la room `order:<id>`**, y a esa room se unía una única pantalla:
`CourierTrackingScreen`, al montarse, con `client:subscribe`. El aviso global de "Nueva oferta"
—`useAppNotifications`, montado en el `RootNavigator`— escucha ese mismo evento por ese mismo
socket, así que tampoco saltaba.

Resultado: el cliente pagaba, volvía a la portada, y para enterarse de una oferta tenía que
adivinar que debía entrar al seguimiento y quedarse ahí mirando. La push era el único respaldo, y
en emulador no llega.

En Mandados no se notaba porque el cliente se queda en el Home mientras busca, y ese Home sí se
suscribe con `useTrackingSocket`.

## Alcance

| Componente | Qué se hace |
|---|---|
| `ws/trackingSocket` | Recuerda a qué pedidos sigue y los reengancha al reconectar |
| `hooks/useSeguirMisPedidos` | Al arrancar la app, entra a las rooms de los pedidos abiertos |
| `RootNavigator` | Monta el hook junto a los avisos globales |
| Creación de pedidos | Mandados y Courier entran a la room apenas nace el pedido |

## 1. El socket recuerda

```ts
const pedidosSeguidos = new Set<string>()
```

Vive en el módulo y no en un componente a propósito: al reconectar, el servidor **no** recuerda en
qué rooms estaba este socket —es otro socket—, y quien tiene que volver a pedirlas es el cliente.
Por eso el `connect` reemite `client:subscribe` por cada uno.

`seguirPedido` es idempotente, igual que el `socket.join` del servidor, así que se puede llamar
sin comprobar nada. `disconnectTrackingSocket` vacía el conjunto: lo llama el cierre de sesión, y
las rooms del que se fue no son del que entra —el servidor las rechazaría igual, pero pedirlas
dejaría en su log un intento de entrar a un pedido ajeno por cada una—.

## 2. Al arrancar, y al volver del segundo plano

`useSeguirMisPedidos` pide `GET /orders`, filtra lo que no esté cerrado o cancelado y sigue cada
uno. Solo para el rol `CLIENT`: el repartidor entra a la room del pedido que acepta y el comercio
tiene la suya (`merchant:join`).

Se vuelve a hacer al pasar a `active`, porque mientras la app dormía pudo crearse o cerrarse un
pedido. Y cuando llega un `order:status` terminal se sale de la room: quedarse haría que el socket
pidiera unirse a ella en cada reconexión para siempre.

Si el `GET` falla, silencio. Sin esto la app funciona igual, solo que las ofertas vuelven a verse
únicamente desde el seguimiento; no es motivo para molestar a nadie con un error.

## 3. El pedido recién nacido

Los dos caminos de creación entran a la room en el acto: `orderStore.createOrder` para Mandados y
el checkout para Courier. Con despacho inmediato la primera oferta puede llegar antes de que la
pantalla de pago termine de cerrarse.

## Verificación

Con los dos emuladores en sesión —cliente y repartidor— y el cliente **fuera** de la pantalla de
seguimiento, en *Mis Pedidos*: se ofertó S/ 6.00 por API y el aviso
**"Nueva oferta — Un repartidor propuso S/ 6.00 por tu mandado"** apareció en pantalla.

Antes de este cambio, ese mismo caso no mostraba nada.

## Lo que queda de la lista original

Esto era la opción 1 de tres. Las otras dos siguen pendientes y son independientes:

2. Badge de "N ofertas" en la tarjeta de *Mis Pedidos*, para que el aviso sobreviva al toast.
3. Reusar `ActiveOrderBanner` en la portada de Courier, como en la de Mandados.
