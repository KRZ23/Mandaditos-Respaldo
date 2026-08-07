# Ciclo 37 — Qué se sabe de dónde está el repartidor

**Depende de:** Ciclo 07 (seguimiento en vivo), Ciclo 20 (repartidores cerca), Ciclo 28 (PII)

> **ESTADO: análisis, sin cambios de código.** Deja escrito qué protege el sistema hoy, qué no, y
> tres opciones para endurecerlo. Ninguna es urgente para el piloto; la purga del historial (§4) sí
> conviene antes de declarar el banco de datos en el RNPD.

## 1. Por qué importa

La preocupación que lo motiva, planteada por el dueño del proyecto: **si la app reporta la ubicación
exacta en tiempo real, alguien podría crear un pedido señuelo, ver por dónde va el repartidor y
coordinarse para interceptarlo y robarle la moto.**

No es paranoia: es el riesgo real de una app de reparto en moto, y el motivo por el que el ciclo 20
ya difumina posiciones. Lo que sigue es qué cubre ese difuminado y qué no.

## 2. Dónde SÍ hay aproximación

Mientras el cliente **espera repartidor** (`GET /orders/:id/nearby-drivers`), lo que ve son puntos
difuminados por `blurCoordinate` en `config/nearby.ts`:

- Desplazamiento de hasta **~275 m**, derivado de `sha256(driver_id + order_id)`.
- Redondeo final a **3 decimales** (~110 m).
- El desplazamiento es **constante dentro del mismo pedido** —el punto no tiembla entre consultas—
  y **distinto en otro pedido**, así que no se puede triangular a un repartidor concreto cruzando
  dos mandados. Redondear sin desplazar no bastaría: un punto redondeado sigue siendo estable.
- Nunca viajan `driver_id` ni nombre. Máximo 12 puntos.
- El conteo (`count`) sí es real: es lo único verificable que ve el cliente, y no se infla.

Esta parte está bien resuelta.

## 3. Dónde NO hay aproximación

**Durante la entrega, el cliente asignado ve la posición exacta.** El evento `driver:location` de
`ws/tracking.ts` emite las coordenadas sin difuminar a la room `order:{id}`.

Es lo que hacen Uber, inDrive y Rappi, y es lo que el cliente espera de un seguimiento. Pero es
exactamente el escenario del §1: crear un pedido, esperar a que alguien lo tome, y mirar en vivo.

Lo que hoy lo acota:

| Control | Dónde |
|---|---|
| Solo el cliente **con pedido activo** ve la posición | `authorizeOrder` en el socket; `GET /gps/track/:driverId` comprueba que exista una entrega no terminal entre ambos |
| Al confirmar o cancelar, el acceso se corta | El mismo `WHERE o.status NOT IN ('COMPLETED_CONFIRMED','CANCELLED')` |
| El repartidor **elige** qué mandados toma | Ciclo 27: nadie le impone un pedido señuelo, y rechazar no tiene consecuencia |
| El historial **no se expone** | `driver_gps_history` solo se escribe. Ningún endpoint lo lee — comprobado con grep sobre todo el backend |
| GPS de un repartidor **sin pedido** no se difunde | `driver:gps` con `orderId: null` no toca ninguna room |

## 4. Lo que sí conviene arreglar: el historial no se purga

`driver_gps_history` acumula cada posición reportada y **nada la borra**. Medido el 6 de agosto de
2026: 46 puntos desde el 22 de julio, 1 repartidor, 24 kB. Todavía nada — pero es un rastro
permanente de por dónde anduvo una persona, y crece con cada entrega.

Aunque hoy no se pueda consultar por API, **existe en la base**, y eso choca con la Ley 29733, que
exige conservar los datos solo el tiempo necesario para la finalidad declarada. La finalidad acá es
acreditar la ejecución del servicio; para eso no hacen falta los recorridos de hace seis meses.

**Lo razonable: purgar a los 30–60 días**, con el mismo patrón de los barridos que ya existen
(`presence.ts`, `bidSweep.ts`). Es barato y alinea el sistema con lo que se va a declarar en el
RNPD (ver `plan/33-legal-peru.md`).

## 5. Opciones para endurecer el seguimiento

De menos a más restrictiva. Ninguna implementada.

**A — No emitir posición en el trayecto de ida al recojo.** Solo desde `PICKED_UP`, cuando ya lleva
el encargo. El cliente no necesita ver al repartidor antes de que tenga su paquete, y así el
señuelo pierde casi toda su utilidad: el atacante no vería nada hasta que el repartidor ya esté en
movimiento con la carga.

**B — Difuminar también durante la entrega**, con precisión real solo en los últimos metros: hasta
cierta distancia del destino se muestra aproximación y ETA; al acercarse, el punto exacto. Conserva
lo útil del seguimiento y quita el rastreo fino de larga distancia.

**C — Purgar el historial** a los N días (§4).

**Criterio:** C es barata y tiene motivo legal, así que va primero. A es un cambio pequeño con
beneficio real de seguridad, pero cambia lo que el cliente espera ver — conviene decidirlo con el
piloto en marcha. B es la más cara y la que más degrada la experiencia; solo si aparece un incidente
real.

## 6. Lo que este análisis deja claro

El difuminado del ciclo 20 protege la **fase de espera**, que es cuando cualquiera puede mirar. La
fase de entrega está protegida por **autorización**, no por imprecisión: solo una persona ve la
posición exacta, y solo mientras dura el mandado.

Son dos defensas distintas para dos amenazas distintas, y conviene no confundirlas: creer que "todo
va difuminado" llevaría a bajar la guardia sobre quién puede abrir la room de un pedido.
