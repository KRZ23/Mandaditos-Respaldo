# Ciclo 30 — El repartidor ve a qué distancia está el mandado

**Depende de:** Ciclo 27 (ofertas), Ciclo 20 (repartidores cerca, radio de 5 km)

> **ESTADO: la distancia está IMPLEMENTADA. El filtro por región queda PENDIENTE**, a propósito
> (§3): hoy la operación es esencialmente Paita, y filtrar por zona no cambia nada mientras todos los
> mandados salgan de la misma.

## 1. Qué estaba mal

Desde el ciclo 27 el repartidor pone precio a los mandados. Pero **no veía cuánto tenía que moverse
para hacerlos**, que es lo único que determina su costo real. Ofertaba a ciegas sobre el dato que más
pesa en su decisión.

La asimetría era llamativa: **el cliente sí ve la distancia y el ETA de cada repartidor que le
oferta**, calculados en el servidor desde `driver_gps_track`. El que arriesga el viaje no veía nada.

Y no faltaba código: `OrderCard` acepta una prop `distance` **desde antes del ciclo 27** y pinta un
chip con ella. Nadie se la pasaba nunca, así que ese chip no se mostró jamás.

## 2. Lo que se hizo

Todo en el dispositivo. El pedido ya trae `pickupLat/Lng` y `deliveryLat/Lng`, y la posición propia
ya la tenemos: **no hace falta pedirle nada al servidor**.

**De dónde sale la posición propia** — dos fuentes, en este orden:

1. La que ya reporta el GPS mientras está en línea (`useDriverGps`), sin pedirla por segunda vez.
   Se recalcula solo al moverse más de 100 m: el GPS reporta cada 7 s o cada 20 m, y volver a
   renderizar la lista por cada tic no cambia ninguna distancia de forma perceptible.
2. Una lectura al abrir la pantalla (`useDeviceLocation`), que sirve **aunque el interruptor esté
   apagado** — mirar la lista antes de activarse es lo normal.

**Si la posición no es fiable, no se muestra distancia.** `useDeviceLocation` cae al centro de Piura
cuando el permiso falla; calcular desde un punto inventado sería peor que no mostrar nada. Con
`isReal` en false las tarjetas salen como antes.

**Dos números, no uno**, porque responden preguntas distintas:

| Dato | Dónde | Qué responde |
|---|---|---|
| `a 1.2 km` | Chip arriba a la derecha | Cuánto tengo que moverme **antes** de empezar a cobrar |
| `3.4 km de recorrido` | Sobre la línea que une los dos puntos | Cuánto dura el mandado en sí |

El recorrido va **sobre la línea que ya unía recojo y entrega**: no añade una fila, pone el número
donde el ojo ya está mirando.

**La lista se ordena por tarifa, de mayor a menor**, y la distancia desempata: entre dos mandados que
pagan lo mismo, primero el que está más cerca. Los que no se pueden medir quedan al final de su
grupo de precio.

No es el orden con el que el repartidor más gana —S/20 a 40 km rinde peor que S/8 a la vuelta de la
esquina— y por eso las dos distancias se ven en cada tarjeta: **el orden propone, la decisión se toma
con los dos números delante**. Si algún día se quiere ordenar por lo que de verdad rinde, el cálculo
sería tarifa dividida entre distancia total, y conviene mirarlo con datos reales antes de imponerlo.

**También en la hoja de oferta.** `BidSheet` muestra las dos distancias encima del stepper: ese es el
momento exacto en que se decide el número, y tenerlas solo en la tarjeta de atrás obligaba a cerrar
la hoja para recordarlas.

**El subtítulo dejó de mentir.** Decía "Pedidos cerca de ti" sin que nada filtrara por cercanía.
Ahora dice "Mandados, mejor pagados primero", que es exactamente lo que la lista hace.

## 3. Pendiente: filtrar por región

**Hoy el repartidor ve todos los mandados pendientes del sistema**, esté donde esté. No hay filtro
geográfico en ninguno de los tres canales:

| Canal | Filtro actual |
|---|---|
| Socket `order:new` | Room `drivers`: **todo** repartidor conectado |
| Push al crear el pedido | `WHERE is_online = true` y GPS fresco. Sin geografía |
| `GET /orders/available` | `WHERE status = 'PENDING_ASSIGNMENT'`. Sin geografía |

**Se deja así a propósito.** La operación es esencialmente Paita: mientras todos los mandados salgan
de la misma zona, filtrar por región no cambiaría ni un resultado y solo añadiría una forma nueva de
que un mandado legítimo no le aparezca a nadie. Y la distancia visible en cada tarjeta ya evita lo
peor —aceptar sin saber que el recojo está a 40 km— sin ocultarle trabajo a nadie.

**Cuando haya operación en más de una zona**, esto es lo que hay que hacer:

- **Determinar la región por GPS**, tanto del cliente al crear el mandado como del repartidor al
  ponerse en línea. Con `orders.pickup_lat/lng` y `driver_gps_track.last_lat/lng` ya está todo el
  dato en la base; falta la función que convierte una coordenada en una región.
- **Guardarla**, no recalcularla en cada consulta: `orders.region` y `driver_gps_track.region`. Un
  mandado pertenece a la región donde se creó aunque después se muevan las fronteras.
- **Filtrar los tres canales a la vez.** Filtrar la lista pero no la push —o al revés— deja al
  repartidor recibiendo avisos de mandados que no puede ver, que es peor que el estado actual.
- **Rooms por región** en vez de un único `drivers`: `drivers:piura`, `drivers:paita`. El socket ya
  tiene el patrón de rooms; es cambiar a qué room se une en `connection` y a cuál se emite.
- **Decidir qué pasa en el borde.** Un repartidor en el límite entre dos zonas, o uno que cruza de
  una a otra a mitad de turno. Lo más probable es que la respuesta correcta no sea "una región" sino
  "las regiones dentro de X km", y entonces esto se parece más al radio del ciclo 20 que a una
  división administrativa.

**Antes de implementarlo hay que medir**: si el 100 % de los mandados sigue saliendo de Paita, esto
es complejidad sin beneficio. La señal para hacerlo es el primer mandado que aparezca en la lista de
alguien que está a 100 km.

## 4. Decisiones

- **D1 — La distancia se calcula en el dispositivo, no en el servidor.** El dato ya está en el pedido
  y la posición propia también. Pedírsela al servidor añadiría una consulta por refresco para
  calcular algo que se resuelve con una resta.
- **D2 — En línea recta, no por calle.** No hay servicio de rutas en este camino, y prometer un
  kilometraje calculado sobre calles que no consultamos sería inventarlo. Es una cota inferior: la
  distancia real siempre es mayor, nunca menor, así que nadie se lleva una sorpresa a la baja.
- **D3 — Sin posición fiable no se muestra distancia**, en vez de mostrar una calculada desde el
  centro de Piura. Mismo criterio que el interruptor de disponibilidad, que prefiere no activarse
  antes que registrar una posición inventada.
- **D4 — Ordenar sí, filtrar no.** Ordenar ayuda sin esconder nada; filtrar por radio ocultaría
  mandados que hoy alguien podría querer tomar. Se revisará junto con la región.
- **D5 — El orden lo manda la tarifa, no la cercanía.** Decisión del producto: lo primero que mira
  un repartidor es cuánto paga. La distancia desempata y, sobre todo, se muestra — que es lo que
  evita que el orden se convierta en una recomendación engañosa.
