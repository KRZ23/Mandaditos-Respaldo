# Ciclo 86 — Finanzas en el panel: cuánto ganó cada quien

> **Estado: implementado en la rama `claude/finanzas-admin`, sin desplegar.** Toca
> backend y app; la app necesita build (EAS). Una migración: el arreglo de
> `v_rendimiento_conductores`. Las preguntas P1-P4 no tenían respuesta al
> implementar y se tomó lo que el plan asumía (ver "Lo que se decidió al
> implementar", al final).

## Por qué

El panel responde "qué pasó hoy" y "dónde se pierde demanda" (ciclo 39), pero no
responde nada de dinero:

- **Cuánto ganó cada repartidor**, y si el turno que pagó le salió a cuenta.
- **Cuánto vendió cada comercio**, cuánto recibió de verdad y cuánto se le fue en
  reembolsos.
- **Cuánto entra a Mandaditos** y cuánto le cuesta lo que absorbe.
- **Qué está trabado ahora**: reembolsos fallidos, pagos QR sin confirmar,
  pedidos sin pagar, comercios que no aparecen porque no tienen cobro.

Y la única vista de repartidores que existe está rota: `v_rendimiento_conductores`
une `fact_pedidos.usuario_key` —que es el **cliente**— con `dim_usuarios` y luego
filtra `rol = 'DRIVER'`. Nunca devuelve una fila. Está expuesta en
`GET /admin/reports/conductores` y nadie la consume.

## Los tres bolsillos

El dinero de un pedido no es de una sola persona, y mezclarlo es el error que
este panel tiene que evitar:

| Bolsillo | De dónde sale | Dónde está | Pasa por la app |
|---|---|---|---|
| **Repartidor** | La tarifa de reparto (`orders.delivery_fee` / `payments.driver_earnings`) | Se cobra en la puerta | **No** — es lo declarado, no lo cobrado |
| **Comercio** | La comida (`merchant_charges.paid_to_merchant`) | Entra directo a su Mercado Pago o a su Yape (QR) | Sí, se cobra en la app |
| **Plataforma** | Turnos vendidos (`driver_shift_subscriptions.paid_amount`) + comisiones (`payments.platform_commission`, `merchant_charges.commission`; hoy 0) | Fuera de la app (turnos los asigna el admin) | Solo se registra |

El panel lo dice en pantalla: **"Ganancia del repartidor: lo que cobró en la
puerta según la tarifa aceptada"**. No hay cómo comprobar que el cliente pagó.

## Fuentes y reglas de cálculo

**OLTP, no el DW.** Los pedidos completados, los cobros y los reembolsos nunca se
borran (`borrarPedidoSiNoTieneDinero`), así que la base operativa tiene todo el
dinero. El DW se queda para las tendencias que ya resuelve.

Lo que sí se borra son los **mandados cancelados sin dinero** (ciclo 18). Para
contar cancelaciones se usa `order_audit` (`ORDER_CANCELLED`, con `reason_code`),
no `orders`.

| Métrica | Regla |
|---|---|
| Entrega que cuenta como ganada | `deliveries.released_at IS NULL` + `orders.status IN ('DELIVERED','COMPLETED_CONFIRMED')`. Fecha: `deliveries.delivered_at` |
| Ganancia del repartidor | `COALESCE(payments.driver_earnings, orders.delivery_fee)` |
| `DELIVERED` sin confirmar | Cuenta como ganado (ya cobró en la puerta) y se muestra aparte como "sin confirmar por el cliente" |
| Relevo | Gana **quien entrega** (la fila viva). Quien lo soltó no gana nada en el sistema. Ver pregunta P2 |
| Venta del comercio | `merchant_charges` con `status IN ('PAID','REFUNDED')`, fecha `paid_at` |
| Neto del comercio | `paid_to_merchant` − reembolsos `DONE` con `borne_by = 'MERCHANT'` |
| Costo de la plataforma | Reembolsos `DONE` con `borne_by = 'PLATFORM'` |
| Turnos | `paid_amount` por fecha de alta; los `CANCELLED` aparte (no sabemos si se devolvió el dinero) |
| Período | Días cortados en `America/Lima`. Las columnas `timestamp` sin zona (`orders.created_at`, `deliveries.*_at`, `order_audit.created_at`) se comparan con `AT TIME ZONE 'UTC'`, como en el ciclo 43 |
| Tipos | Todo agregado sale con `::int` / `::float8` desde el SQL (el `"000000000"` del ciclo 41) |

## Backend — `routes/adminFinance.ts`

Router propio con `router.use('/admin/finance', requireAuth, requireRole('PLATFORM_ADMIN'))`.
Se monta en `index.ts` junto a los otros routers de admin. Solo lectura: no
escribe ni audita.

Todas reciben `?from=YYYY-MM-DD&to=YYYY-MM-DD` (inclusive, hora de Lima). Sin
fechas: los últimos 30 días. Tope: 366 días.

### `GET /admin/finance/summary`

```ts
{
  periodo: { from, to },
  volumen: { total, comida, tarifas, mandados: { pedidos, tarifas }, courier: { pedidos, comida, tarifas } },
  repartidores: { ganado, entregas, sinConfirmar, activos },
  comercios: { vendido, descuentos, cobrado, netoComercios, reembolsosComercio },
  plataforma: { turnos, turnosCancelados, comisiones, reembolsosAbsorbidos, neto },
  porMetodo: [{ metodo, pedidos, monto }],      // YAPE, TARJETA, QR_MANUAL…
  porDia:    [{ fecha, mandados, courier, tarifas, comida }],
  cancelaciones: [{ motivo, total, esPerdida }], // desde order_audit
  alertas: {
    reembolsosFallidos, pagosQrSinConfirmar, pedidosSinPagar,
    comerciosSinCobro, custodiasAbiertas, documentosPorVencer
  }
}
```

### `GET /admin/finance/drivers`

Una fila por repartidor (incluye los que no hicieron nada en el período: un
repartidor con turno y sin entregas es justo el que hay que ver):

```ts
{
  driverId, nombre, placa, estadoCuenta,
  entregas, ganado, promedioPorEntrega, km,
  mandados: { entregas, ganado }, courier: { entregas, ganado },
  turnoPagado, neto,                 // ganado − turno del período
  diasActivos, sinConfirmar,
  abandonos, pesoAbandonos24h, relevosEntregados,
  calificacion, resenas,
  turnoVigente, ultimaPosicion,      // ¿está trabajando hoy?
  enCurso, custodiaAbierta,
  alertas: string[]                  // 'paga_y_no_gana', 'sin_turno', 'docs_por_vencer', 'custodia'…
}
```

Orden por `ganado` descendente. Filtro `?sort=` para ordenar por neto, entregas
o abandonos.

### `GET /admin/finance/drivers/:id`

Lo de la fila + entregas del período (fecha, tipo, comercio si aplica, km,
tarifa, publicada vs aceptada —¿contraoferta?—, estado), turnos del período,
y ganancia por día.

### `GET /admin/finance/merchants`

Una fila por comercio, con `?groupBy=group` para consolidar por grupo
(franquicias, ciclo 83):

```ts
{
  merchantId, nombre, grupo, rubro, estado, modoCobro,  // MERCADOPAGO | QR_MANUAL
  cobroConectado,                    // false = no aparece en Courier (`sin_cobro`)
  pedidos, pagados, vendido, descuentos, cobrado, comision, neto,
  ticketPromedio,
  reembolsos: { comercio, plataforma, fallidos },
  cancelados: [{ motivo, total }],   // SIN_PAGO, PAGO_SIN_CONFIRMAR, PAGO_NO_RECIBIDO, INCIDENTE_LOCAL…
  prepPrometida, prepReal,           // minutos: prep_minutes vs ready_at − created_at
  pctTarde,                          // listos después de ready_eta_at
  tarifasGeneradas,                  // lo que ganaron los repartidores con sus pedidos
  calificacion,
  alertas: string[]                  // 'sin_cobro', 'qr_sin_confirmar', 'reembolso_fallido', 'tarde'…
}
```

### `GET /admin/finance/merchants/:id`

Lo de la fila + productos más vendidos (`merchant_order_items`: cantidad e
importe, por `name_snapshot` porque el producto puede haberse borrado), por
día, por método de pago, por local si es un grupo, y la lista de reembolsos.

## Arreglo de la vista — `83_vista_rendimiento_conductores.sql`

`DROP VIEW` + `CREATE VIEW` (no `CREATE OR REPLACE`: cambian columnas). Une por
`fact_pedidos.conductor_id_original` contra `users` / `dim_usuarios`, mismas
columnas de salida que hoy y casteadas. Se valida con `replay_schema.sh`.

## App — pestaña Finanzas

Entrada nueva en el drawer del admin, después de Resumen. Pantalla con:

- **Período**: chips Hoy · 7 días · 30 días · Este mes, y un rango a mano.
- **Segmento**: General · Repartidores · Comercios (`FilterChips`, como Personas).
- **General**: tarjetas por bolsillo (repartidores, comercios, plataforma) con
  el volumen total arriba; barra por día; métodos de pago; cancelaciones por
  motivo; y una franja de **alertas** que lleva a la pantalla que las resuelve
  (Reembolsos, Comercios, Documentos).
- **Repartidores**: ranking con ganado, neto y entregas, y chips de alerta.
  Tocar → detalle con sus entregas y su ganancia por día.
- **Comercios**: ranking con vendido, neto y reembolsos; interruptor "por grupo".
  Tocar → detalle con productos, métodos y locales.
- **Exportar**: `Share` con un CSV del segmento visible, para cuadrar fuera.

Los gráficos van con `View` y anchos proporcionales, como el resto del panel: no
hace falta una librería de gráficos para barras.

Código nuevo en archivos nuevos (`screens/admin/FinanzasScreen.tsx`,
`types/adminFinance.ts`). Lo compartido —`adminService.ts`, `AdminTabs.tsx`,
`AdminMainTabs.tsx`, `types/navigation.ts`— se toca en lugares que la rama de
alta no toca, y antes de subir se comprueba con un merge de prueba contra las
otras ramas.

## Casos que hay que cubrir

| Caso | Qué hace el panel |
|---|---|
| Repartidor con turno pagado y cero entregas | Alerta `paga_y_no_gana`: es el que se va |
| Repartidor con entregas y sin turno vigente | Alerta `sin_turno` (hoy no puede ponerse en línea) |
| Entrega `DELIVERED` que el cliente nunca confirmó | Cuenta como ganado, marcada aparte |
| Mandado con relevo | La tarifa va a quien entregó; el detalle muestra que hubo traspaso |
| Cliente cancela tarde (`PICKED_UP`/`IN_TRANSIT`) | No hay ganancia registrada; se lista en cancelaciones con su motivo. Ver P3 |
| Pedido de comida reembolsado parcial | Neto del comercio baja solo lo que absorbe él (`borne_by`) |
| Reembolso `FAILED` | Alerta en General y en el comercio, con acceso a Reembolsos |
| Pago QR sin confirmar | Alerta con el tiempo que lleva (vence a los 20 min) |
| Pedido de comida sin pagar | Alerta; el barrido lo cancela a los 35 min (`SIN_PAGO`) |
| Pago que llegó tarde y se devolvió (`PAGO_TARDIO`) | Aparece en reembolsos, no en ventas |
| Comercio sin cuenta de cobro | Alerta `sin_cobro`: no aparece en Courier y no vende |
| Comercio que promete 25 min y tarda 40 | `prepReal` y `pctTarde` |
| Franquicia con varios locales | Fila por local o consolidado por grupo |
| Producto borrado de la carta | Se agrupa por `name_snapshot`, no por id |
| Cuenta borrada (lápida) | Sale como "Cuenta eliminada"; sus números se conservan |
| Período sin datos | Ceros, no errores; la lista de repartidores igual sale |
| Comisión de plataforma en 0 | Se muestra 0, no se esconde: el día que se cobre, la columna ya existe |

## Preguntas para el dueño

- **P1. ¿Los turnos son ingreso de Mandaditos?** El plan asume que sí (el
  repartidor paga por acceder). Si se cobran por otro lado y no deben sumarse,
  se quita del neto.
- **P2. En un relevo, ¿cómo se reparte la tarifa?** Hoy el sistema no lo dice:
  queda entera para quien entrega. Si el primero tiene que cobrar algo, hace
  falta una regla (y probablemente una columna).
- **P3. Cancelación tardía del cliente: ¿el repartidor cobra algo?** Hoy no queda
  registrado. Si cobra la tarifa igual, habría que guardarlo al cancelar.
- **P4. ¿Exportar a CSV basta, o se quiere un panel web?** Con muchos
  repartidores y comercios, un teléfono se queda chico (ya está en pendientes:
  "Panel admin web").

## Pruebas

`test/finanzas.test.ts` con datos sembrados: un mandado completado, uno
`DELIVERED` sin confirmar, uno con relevo, uno de comida pagado con reembolso
parcial absorbido por el comercio, un turno pagado sin entregas, un reembolso
fallido. Se comprueban los totales de cada endpoint contra la suma a mano, los
cortes de día en hora de Lima (un pedido a las 23:30 de Lima cae en su día, no en
el siguiente) y que todo número llegue como número.

## Despliegue

1. Aplicar `83_vista_rendimiento_conductores.sql` (solo cambia una vista; se
   puede aplicar en cualquier momento).
2. Desplegar el backend.
3. Build de la app.

## Lo que se decidió al implementar (2026-10-29)

- **P1:** los turnos cuentan como ingreso de la plataforma. Los cancelados se
  muestran aparte y no suman.
- **P2:** en un relevo la tarifa es entera de quien entrega.
- **P3:** la cancelación tardía no le suma nada al repartidor (no hay de dónde
  sacarlo).
- **P4:** exportar es un CSV por `Share` del segmento visible. El panel web
  sigue en pendientes.
- **Cancelaciones desde el DW, no desde `order_audit`.** Al revisar el código no
  todas las vías escriben ahí: la cancelación del admin deja fila solo en
  `admin_audit`, la del incidente del local no deja ninguna, y las expiraciones
  del barrido quedan como `ORDER_EXPIRED`, no `ORDER_CANCELLED`. El trigger del
  hecho las ve todas. Se usa
  `fact_pedidos.fue_cancelado` con su motivo, fechado por `fecha_actualizacion`
  (para un cancelado, la cancelación).
- **El rango a mano son dos campos AAAA-MM-DD**, no un selector de fechas: la app
  no tiene librería de calendario y no vale la pena una dependencia nativa (y una
  build) para esto.
- **Hallazgo:** `fn_sincronizar_pedido` toma la primera entrega del pedido sin
  filtrar `released_at IS NULL`, así que en un relevo el DW puede atribuirle el
  pedido a quien lo soltó. No afecta a Finanzas (base operativa). Queda anotado en
  `AGENTS.md`; arreglarlo es reescribir esa función, con el cuidado que pide.
