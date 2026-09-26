# Ciclo 21 — Liquidación al repartidor y standby de tarjeta

> **ESTADO: TARJETA EN STANDBY (aplicado). Liquidación: 📋 planificada.**
>
> El cobro con tarjeta funciona desde el ciclo 09, pero ese dinero entra a la
> cuenta de la plataforma y **no hay forma de hacerlo llegar al repartidor**.
> Hasta que exista esa forma, un mandado no se cobra con tarjeta.
>
> **Cómo está aplicado hoy (ciclo 45):** ya no hay bandera ni pasarela que
> apagar. Un mandado **no se cobra dentro de la app en ningún método**: se
> registra el elegido en `orders.payment_method` y el repartidor cobra en la
> puerta. `PaymentContext.tsx` y `PaymentScreen.tsx` se borraron, y
> `POST /payments/checkout` rechaza cualquier orden que no sea de comercio con
> 409 `pago_externo`. El standby dejó de depender de una constante y pasó a ser
> estructura.
>
> Cuidado: el cobro de Courier **sí** incluye hoy la tarifa de reparto, lo que
> reabre este ciclo por la puerta de atrás. Ver `plan/45-cobros-en-app.md`,
> pendiente 1.

**Depende de:** Ciclo 09 (Stripe), Ciclo 19 (modelo de recojo: `delivery_fee` es
el precio total).

## El problema

Los cuatro métodos de pago no son equivalentes, y eso estaba escondido:

| Método | Quién cobra | Llega al repartidor |
|---|---|---|
| Efectivo | El repartidor, en mano | ✅ directo |
| Yape / Plin | El repartidor, en mano (TAYPI en standby, ver ciclo 17) | ✅ directo |
| **Tarjeta** | **La plataforma, vía Stripe Checkout** | ❌ **nunca** |

Con tarjeta, `payments.driver_earnings` se calcula y se guarda, y
`GET /orders/driver/earnings` se lo muestra al repartidor como "Mis Ganancias".
Pero es un número informativo: no hay payout, ni transferencia, ni registro de
deuda. El repartidor entregó el encargo y su dinero quedó en la cuenta de la
plataforma sin ningún mecanismo que lo libere.

Con `PLATFORM_COMMISSION_RATE = 0`, además, la plataforma se queda con el 100%
de una tarifa que es íntegramente del repartidor.

## Por qué no se arregla con código

Se evaluó emitir tarjetas virtuales por repartidor (Stripe Issuing) y acreditar
ahí las ganancias. **No es viable**, y el motivo es de disponibilidad, no
técnico. Verificado contra la documentación oficial de Stripe:

- **Issuing** está disponible en **US, UK y EEA** únicamente. Existe un programa
  de tarjetas respaldadas por stablecoin en ~30 países de LatAm, pero está en
  *private preview* y requiere acuerdo comercial con Stripe.
- **Cross-border payouts** solo para plataformas domiciliadas en **US, UK, EEA,
  CA y CH**.
- Stripe **no acepta negocios domiciliados en Perú**. Su propia documentación de
  Tax para Perú lo dice: *"Your business location: ❌ Not supported"*.

Es decir: la cuenta de Mandaditos no puede ser peruana, los repartidores
peruanos no pueden ser cuentas conectadas (Connect) y no se les pueden emitir
tarjetas (Issuing). **No hay payout posible hacia el repartidor.**

### Y la tarjeta virtual tampoco era lo que hacía falta

Aun estando en una región soportada: lo que se necesita es un **saldo**, no una
tarjeta. La tarjeta es una forma de *gastar* ese saldo y arrastra PCI-DSS —
Stripe advierte que emitir tarjetas para tus usuarios te convierte en *Service
Provider* bajo esas reglas—, un emisor y una red. Nada de eso resuelve el
problema central, que es llevar la cuenta de cuánto se le debe a cada
repartidor. Y un repartidor en Piura quiere sus soles en Yape, no una Visa en
dólares.

## Qué se hizo (aplicado en el ciclo 21, reemplazado en el 45)

> Lo de abajo describe la solución original —una bandera en `PaymentContext`—
> que el ciclo 45 volvió innecesaria al quitar la pasarela del módulo de
> mandados por completo. Se conserva por el razonamiento.

`CARD_PAYMENTS_ENABLED = false` en `PaymentContext.tsx`, una sola bandera:

- `PAYMENT_METHODS` filtra Tarjeta de las opciones al crear el mandado.
- `gatewayForMethod('TARJETA')` devuelve `null` mientras la bandera esté en
  `false`. Eso corta el flujo en `if (!gateway) return` de `ErrandDetailsSheet`:
  no llama a `onConfirm`, no abre Stripe y no navega a `Payment`. Cubre también
  un pedido viejo que traiga ese método.

Mismo patrón que el standby de TAYPI en el ciclo 17: documentado en el punto
donde se decide, y reversible con un booleano.

Aparte, en el ciclo se corrigió que el repartidor pedía el dinero de un mandado
ya pagado con tarjeta (`ActiveDeliveryScreen` decía siempre "A cobrar al
entregar", sin mirar `paymentStatus`). Ese arreglo sigue siendo necesario: hay
pedidos históricos prepagados.

## Arquitectura propuesta (planificada)

Tres capas, deliberadamente separadas para que cambiar de proveedor no toque el
núcleo.

### Capa 0 — lo que ya funciona

Efectivo, Yape y Plin cobrados en mano por el repartidor. Cero custodia de
fondos, cero riesgo regulatorio. Es el grueso de los pedidos y ya está.

### Capa 1 — libro mayor de saldos

Lo que falta de verdad, e **independiente de cualquier pasarela**. Hoy
`payments.driver_earnings` es un número suelto que nadie concilia.

```sql
CREATE TABLE driver_ledger (
    id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    driver_id   UUID NOT NULL REFERENCES users(id),
    order_id    UUID REFERENCES orders(id),
    -- CREDITO_ENTREGA | DEBITO_RETIRO | AJUSTE
    tipo        VARCHAR(20) NOT NULL,
    monto       DECIMAL(10,2) NOT NULL,   -- + acredita, − descuenta
    created_at  TIMESTAMP NOT NULL DEFAULT now()
);
```

Reglas:

- **Append-only.** Nunca `UPDATE`; el saldo es `SUM(monto)`. Un asiento
  equivocado se corrige con otro asiento (`AJUSTE`), no editando el anterior.
- Un mandado **prepagado** acredita al confirmar la entrega — donde hoy ya se
  escribe `payments.status = 'CAPTURED'`.
- Un mandado **en efectivo/Yape/Plin no acredita nada**: el repartidor ya cobró
  en la puerta.
- `UNIQUE (order_id, tipo)` para que un webhook reintentado no acredite dos
  veces.

Con esto, "Mis Ganancias" pasa de número decorativo a saldo real.

### Capa 2 — retiros

El repartidor registra su CCI o su número de Yape una vez y pide retiro. Se crea
una solicitud `PENDIENTE`; al principio se procesa a mano desde el panel de
admin (`backend/src/routes/admin.ts` ya existe) y al marcarla `PAGADO` se
inserta el asiento `DEBITO_RETIRO`.

Con volumen, esa ejecución manual se reemplaza por un proveedor local de payouts
—dLocal, Kushki o el banco por API— **sin tocar el ledger**. Esa es la razón de
separar las capas.

## Antes de construir la capa 2 — y no es código

Retener dinero de terceros y liberarlo bajo demanda es, funcionalmente, dinero
electrónico. En Perú lo regula la SBS y existe la figura de Empresa Emisora de
Dinero Electrónico. Dónde cae exactamente este caso depende del volumen, de los
plazos de retención y de cómo esté redactado el contrato con el repartidor: **es
una consulta legal a hacer antes de construir, no después**.

La capa 0 no tiene ese problema justamente porque la plataforma nunca toca el
dinero. Es un argumento fuerte para no apurar la capa 2.

## Para reactivar tarjeta

No alcanza con la bandera. Hace falta, en este orden:

1. Capa 1 en producción (saldos reales por repartidor).
2. Decisión sobre la capa 2: proveedor de payouts y su viabilidad legal.
3. Una entidad que Stripe acepte, o cambiar de pasarela por una peruana (Culqi,
   Niubiz, Izipay) — ver la tabla de alternativas del ciclo 17.
4. Recién ahí, `CARD_PAYMENTS_ENABLED = true`.
