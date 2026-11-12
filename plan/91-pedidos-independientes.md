# Plan 91 — Mandados y Courier independientes

2026-11-04. **Estado: plan, sin implementar.**

## Objetivo

Que tener un mandado en curso **no estorbe** pedir en Courier (y al revés), y que cada módulo muestre
y gestione **solo lo suyo**: el mapa, el Seguimiento y los avisos de Mandados no tocan la comida, y los
de Courier no tocan los mandados.

## Decisión del dueño (2026-11-04)

| | Vivos a la vez | Por qué |
|---|---|---|
| **Mandados** | ~~1~~ → **5** (2026-11-12) | Antes era 1: crear no compromete nada y cada mandado hace sonar a toda la flota. Desde el 2026-11-12 un cliente puede tener hasta 5 (`MAX_ACTIVE_ORDERS_PER_CLIENT`): el abuso lo frenan el tope por hora y el de cancelaciones. En la app, "Pedir otro mandado" en la espera deja ese buscando por detrás, y el aviso "N mandados en curso" abre la hoja para volver a cada uno (`MandadosEnCurso.tsx`, `retomarEspera`) |
| **Courier** | **Sin tope** | Lo sin pagar no llega al local ni a la flota (`sqlVisibleParaFlota`, tablero filtrado por pagado) y vence solo a los 35 min (`barrerComerciosSinPagar`). Pedir a dos comercios a la vez es uso normal |

Se descartó por ahora "un solo pedido sin pagar a la vez": su única razón era que un pedido sin pagar
ya quema un cupo de promoción (`bloquearYCanjearPromo` cuenta todo lo que no está `CANCELLED`). Si
aparece acaparamiento de cupos, ese es el freno a agregar.

## Estado actual (verificado en el código)

**Backend: ya separado.**

- `puedeCrearMandado` (`services/clientLimits.ts`) solo cuenta `order_kind = 'ERRAND'`: con comida en
  camino se crea un mandado. Lo cubre `test/deliveryCode.test.ts`.
- `POST /merchants/:id/checkout` no mira los mandados: con un mandado en curso se paga una comida.
- El freno de cancelaciones (2026-11-04) ignora la comida (`snapshot->>'order_kind'`).
- **Falta:** las pushes `status_change` no dicen de qué tipo es el pedido (`routes/orders.ts` y
  `services/merchantOrders.ts` mandan solo `{ type, orderId }`).

**App: mezcla los dos tipos en cuatro lugares.** Es el error real.

1. `selectTrackableOrder` (`store/orderStore.ts`) elige el pedido seguible **de cualquier tipo**. Lo usa
   el aviso "pedido en curso" del mapa de Mandados (`HomeScreen`): con una comida asignada, el mapa de
   Mandados lleva al seguimiento de la comida.
2. `TrackingScreen` (Seguimiento de Mandados), sin `orderId`, cae a
   `[...orders].reverse().find(isTrackable)`, también de cualquier tipo.
3. `useNotificationNavigator` (`hooks/useNotifications.ts`): `status_change` siempre abre
   `ClientTabs → Tracking`, aunque sea comida. Courier tiene su propio `CourierTracking` por `orderId`.
4. `ClientDrawer`: la entrada "Seguimiento" aparece si hay algo seguible, sea del tipo que sea.

Ya separados: `selectErrandOrders` (Mis mandados), la lista de `CourierOrdersScreen` (filtra
`orderKind === 'MERCHANT'` y admite varios), `ofertasStore.rubroPorPedido` y `useSeguirMisPedidos`.

## Cambios

### Backend (va solo, no rompe la app publicada)

1. Agregar `orderKind` a las pushes `status_change` y `order_cancelled`
   (`routes/orders.ts`, `services/merchantOrders.ts` y donde más se emitan). Campo nuevo: la app vieja lo
   ignora.
2. `POST /orders` con `too_many_active`: agregar el `orderId` del mandado que ocupa el hueco, para que la
   app ofrezca "Ver tu mandado".

### App

1. `store/orderStore.ts`: `selectTrackableOrder` → solo mandados (`orderKind !== 'MERCHANT'`). Renombrar a
   `selectTrackableErrand` para que el nombre lo diga.
2. `screens/client/TrackingScreen.tsx`: el fallback sin `orderId` filtra mandados. Si llega un `orderId` de
   comida (un aviso viejo), redirige a `CourierModule → CourierTracking`.
3. `hooks/useNotifications.ts`: `status_change` y `order_cancelled` con `orderKind === 'MERCHANT'` →
   Courier (`CourierTracking` o la lista de pedidos de Courier). Sin `orderKind` (backend viejo): buscar
   el pedido en `orderStore` y decidir por su tipo; si no está, ir al de Mandados como hoy.
4. `HomeScreen.handleCreateAndSearch`: con el 429 `too_many_active`, "Ver tu mandado" → `Tracking`.
5. `ClientDrawer`: "Seguimiento" solo con un **mandado** seguible.
6. Revisar que los badges de chat no lleven: `unreadByOrder` del pedido de comida no debe sumar en el
   drawer de Mandados.

### Pruebas

- Backend: con un mandado vivo, el checkout de Courier pasa; con comida viva, `POST /orders` pasa; un
  segundo mandado → 429 `too_many_active` con `orderId`; la push lleva `orderKind`.
- App, en el simulador (se puede preparar por la API como en las pruebas del 2026-11-04): un mandado
  buscando repartidor y dos comidas pagadas a la vez. El mapa de Mandados solo ve el mandado; tocar el
  aviso de una comida abre Courier; cancelar uno no toca a los otros.

## Riesgos

- **Un repartidor no lleva dos a la vez:** `driver_busy` ya lo impide. Cada pedido puede tener su propio
  repartidor.
- **Varios chats y códigos de entrega a la vez:** ya son por `orderId`; es justo lo que revisa el punto 6.
- **Producción:** nada que migrar. Los clientes que hoy tengan varias comidas vivas siguen igual.

## Orden

Backend 1-2 → app 1-3 (el error de mezcla) → app 4-6 → prueba en el simulador. **Necesita build de la
app** para la parte de la app; el backend se despliega antes sin romper nada.
