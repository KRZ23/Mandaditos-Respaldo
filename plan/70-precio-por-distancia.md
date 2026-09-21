# Ciclo 70 — Precio sugerido por distancia, y el badge de S/ por km

> **Implementado** en el ciclo 70. Los números de las tablas son los que devuelve el código, ya
> redondeados a S/ 0.50 por `roundFee`.

## Contexto

Hoy el precio que ve el cliente no mira la distancia:

| Flujo | Qué se sugiere hoy |
|---|---|
| Mandado | `DEFAULT_FEE = 5`, un número fijo en `config/pricing.ts` |
| Courier | Promedio de lo aceptado cerca del comercio, con piso `MIN_FEE` y respaldo `DEFAULT_FEE` |

Un mandado de 600 metros y uno de 6 kilómetros arrancan los dos en S/ 5. Eso es injusto **en las
dos direcciones**: el corto le sale caro al cliente y el largo no le alcanza al repartidor, que
además recorre el tramo de ida al recojo y no lo cobra.

Existe `GET /orders/:id/fee-suggestion`, pero es **reactiva**: entra después de publicar, cuando
nadie toma el mandado, y solo compara contra el promedio de la zona. No ayuda a poner bien el
primer número, que es el que decide si el pedido arranca o se queda parado.

## Qué hace inDrive

inDrive no publica su fórmula. Lo que sí dice y lo que se puede observar:

- El precio recomendado **aparece solo al poner origen y destino**, y su propia ayuda lo llama
  lo que es: algo que *"te ayuda a ofrecer un precio justo"*, no un precio impuesto.
- Depende de **distancia, ruta, demanda, hora y disponibilidad de conductores**; las rutas largas
  o poco frecuentes cuestan más.
- Hay una **tarifa mínima recomendada** que cambia según zona y ruta.
- El pasajero puede ofrecer eso o más; el conductor acepta, rechaza o contraoferta.

La pieza que importa copiar no es la fórmula: es **la postura**. El algoritmo propone, la gente
decide. Eso ya es nuestro modelo de ofertas, así que encaja sin pelear con nada.

## El principio: tres números, no uno

Una sola cifra no puede proteger a los dos lados. La propuesta es calcular **una banda**:

| Número | Qué significa | Para quién |
|---|---|---|
| **Piso** | Por debajo de esto el repartidor pone plata de su bolsillo | Protege al repartidor |
| **Sugerido** | Lo que se muestra por defecto | Arranca la negociación |
| **Umbral alto** | Por encima, la app avisa "estás ofreciendo bastante más de lo normal" | Protege al cliente |

El tercero es el que casi nadie implementa y es el que evita que esto se vuelva abusivo: hoy un
cliente apurado sube el precio a ciegas porque nadie le dice cuándo ya es suficiente.

**Nada de esto bloquea.** Se puede ofrecer por debajo del piso —con un aviso de que va a ser
difícil que alguien lo tome— y por encima del umbral. El mínimo duro sigue siendo `MIN_FEE`.

## La fórmula

```
factor   = factorHorario(hora)                         // 1.00 · 1.15 · 1.30
sugerido = max(MIN_FEE, redondear((FEE_BASE + km × FEE_PER_KM) × factor))
piso     = max(MIN_FEE, redondear((FLOOR_BASE + km × FLOOR_PER_KM) × factor))
alto     = sugerido × HIGH_FACTOR
```

Redondeo a S/ 0.50, que es el paso del stepper que ya usa el cliente (`roundFee`).

**El factor multiplica también al piso, no solo al sugerido.** Si subiera solo la sugerencia, el
badge marcaría como "más de lo normal" un precio nocturno que es simplemente el correcto, y el
aviso perdería sentido justo en las horas en que más se negocia.

### Lo que sí lleva y lo que no

| | |
|---|---|
| **Sí: factor horario** | Tres bandas fijas, publicadas, iguales para todos y sabidas de antemano |
| **No: multiplicador por demanda** | Un *surge* es opaco y cambia solo. En un mercado del tamaño de Paita se dispararía por ruido —tres repartidores que se desconectan a cenar— y no por demanda real |

No son lo mismo aunque los dos suban el precio. Lo que la gente percibe como abuso no es pagar
más de noche —eso lo cobran los taxis de toda la vida y nadie se sorprende—, es **no poder
saber por qué hoy cuesta el doble que ayer**. Un factor fijo y visible se puede anticipar; un
multiplicador dinámico, no.

Si de día hace falta subir igual, ya existe el camino honesto: la sugerencia reactiva de
`fee-suggestion` ("nadie lo toma, probá con S/ X").

### De dónde salen los números

**Costo real de un kilómetro en moto, en Piura:**

| Concepto | Cálculo | S/ por km |
|---|---|---|
| Combustible | Gasohol 90 a ~S/ 20.30/galón, ~110 km por galón en ciudad y con carga | 0.185 |
| Mantenimiento, aceite, llantas, cadena | Estimación de taller | ~0.15 |
| **Subtotal variable** | | **~0.34** |
| Tramo muerto | El repartidor va primero al recojo: recorre ~1.5 km por cada km facturado | **~0.51** |

**Su tiempo:** a `AVERAGE_SPEED_KMH = 18` —la constante que ya usa el cálculo de ETA— un
kilómetro son 3.3 minutos. Con un objetivo de ~S/ 9 por hora **libres de costos de vehículo**
—por encima de los S/ 5.9/hora que da la RMV de S/ 1,130, porque acá el repartidor pone la moto,
el SOAT y el riesgo— sale ~S/ 0.50 por km.

Y hay un costo fijo por servicio que no depende de la distancia: llegar, esperar, entregar,
confirmar. Unos 6 minutos ≈ S/ 0.90.

**Piso:** `FLOOR_BASE = 0.90`, `FLOOR_PER_KM = 1.00`
**Sugerido:** un 25 % encima del piso, para que al repartidor le convenga tomarlo y no solo le
alcance → `FEE_BASE = 1.00`, `FEE_PER_KM = 1.25`
**Umbral alto:** `HIGH_FACTOR = 1.6`

### El factor horario

Las bandas son las **mismas que ya usan los turnos** (`config/shifts.ts`: diurno 06:00–18:00,
nocturno 18:00–06:00), más un escalón extra de madrugada. Reusar el corte que el repartidor ya
conoce evita tener dos ideas distintas de "noche" en el mismo producto.

| Banda | Horario | Factor | Por qué |
|---|---|---|---|
| Diurno | 06:00 – 18:00 | **1.00** | La referencia |
| Nocturno | 18:00 – 23:00 | **1.15** | Menos luz, menos repartidores conectados, más riesgo de asalto |
| Madrugada | 23:00 – 06:00 | **1.30** | Casi nadie en línea; el que sale a esa hora lo hace porque le compensa |

No es un invento de la app: los taxis cobran tarifa nocturna desde siempre y nadie lo discute.
Lo que cambia acá es que está escrito y se ve antes de pedir.

**La hora la decide el servidor.** El reloj del teléfono se cambia en dos toques, y con él el
precio. Se evalúa en `America/Lima` con la hora de creación del pedido — y explícitamente con
una fecha con zona, que es la trampa que ya nos costó una cuenta atrás de cinco horas en el
ciclo 69.

**El límite es duro a propósito.** Un pedido creado a las 17:59 paga tarifa diurna y uno de las
18:01 paga nocturna. Suavizarlo con una rampa haría el precio imposible de explicar por ganar
muy poco.

### Cómo queda, y contra qué se compara

| Distancia | Piso (día) | **Sugerido día** | **18:00–23:00** | **23:00–06:00** | Antes | Yango moto Lima |
|---|---|---|---|---|---|---|
| 1 km | 3.00 | **3.00** | **3.00** | **3.00** | 5.00 | ~3.10 |
| 3 km | 4.00 | **5.00** | **5.50** | **6.00** | 5.00 | ~4.30 |
| 5 km | 6.00 | **7.50** | **8.50** | **9.50** | 5.00 | ~5.50 |
| 8 km | 9.00 | **11.00** | **12.50** | **14.50** | 5.00 | ~7.30 |

En los tramos cortos el factor no se nota: `MIN_FEE` ya los tenía en el piso, y multiplicar S/ 3
por 1.15 sigue redondeando a S/ 3. El recargo pesa donde el viaje de verdad cuesta.

Queda por encima de la tarifa de Yango en Lima, y tiene que ser así: allá la plataforma subsidia
y cobra comisión, acá el repartidor se queda con el 100 % (`PLATFORM_COMMISSION_RATE = 0`) y
negocia su precio.

> Los tres parámetros de consumo, mantenimiento y objetivo por hora son **estimaciones**. La
> parte del plan que los vuelve honestos es guardar la distancia (abajo): en unas semanas de
> operación real se recalibra con lo que de verdad se aceptó, en vez de con lo que yo supuse.

## El badge de S/ por km

Debajo del precio, como en inDrive:

```
  S/ 4.75          ← el precio que se está ofreciendo
  S/ 1.58 por km   ← el badge
```

Con tres estados, por color y por palabra —nunca solo por color, que hay gente que no lo
distingue—:

| Estado | Cuándo | Texto |
|---|---|---|
| Bajo | por debajo del piso | "Difícil que alguien lo tome" |
| Justo | entre piso y umbral alto | "Precio normal para esta distancia" |
| Alto | por encima del umbral | "Más de lo normal para esta distancia" |

El badge se recalcula mientras el cliente mueve el stepper, así que el número que ve es siempre
el de su oferta actual, no el de la sugerencia.

Cuando el factor horario está activo, el badge lo dice — no se esconde dentro del número:

```
  S/ 5.50
  S/ 1.83 por km · tarifa nocturna
```

Un recargo que no se nombra se siente como un precio inflado; nombrado, es una regla.

## Alcance

| Componente | Qué se hace |
|---|---|
| Esquema | `orders.route_km` y `orders.route_min` |
| Backend — `config/pricing.ts` | Los parámetros, `factorHorario(fecha)` y `sugerirTarifa(km, fecha)` |
| Backend — nuevo endpoint | `POST /pricing/quote` → banda para un par de coordenadas, **antes** de que el pedido exista |
| Backend — mandados | El checkout guarda `route_km`; `sugerirTarifa` respalda a `DEFAULT_FEE` |
| Backend — courier | Misma banda, distancia comercio → entrega |
| Mobile — `PriceOfferSheet` | El sugerido de arranque, el badge y el aviso de los tres estados |
| Mobile — checkout de Courier | Mismo badge en el resumen |
| ~~DW~~ | **Pendiente.** `fact_pedidos` tiene 43 columnas y su trigger se redefine en cuatro archivos de esquema (03, 05, 13, 53); agregarle una columna a ciegas rompería la sincronización en cada pedido. La recalibración no lo necesita: `orders.route_km` se consulta directo |

### La distancia la calcula el servidor

El piso depende de la distancia, así que **si el cliente la manda, el cliente puede bajar el
piso**. El servidor calcula con `haversineM` —ya existe en `services/geofence`— por un factor de
calle de 1.3, y **devuelve el km que usó**, que es el que la app pinta en el badge. Una sola
fuente de verdad, aunque la línea del mapa mida un poco distinto.

No se llama a OSRM desde el backend en esta versión: agrega una dependencia de red en el camino
de crear un pedido, para una precisión que una sugerencia no necesita. Si más adelante se quiere,
el cambio queda detrás de la misma función.

### Guardar la distancia no es opcional

`orders` no guarda hoy ninguna distancia, y por eso este plan se apoya en estimaciones: no hay
con qué medir. Con `route_km` en la tabla, en unas semanas se puede responder con datos:

- ¿Qué S/ por km se está aceptando de verdad, por zona y por hora?
- ¿A qué distancia empiezan a quedarse los pedidos sin tomar?
- ¿El piso quedó corto o largo?

Y ahí los cinco parámetros dejan de ser una estimación mía.

## Cómo se despliega sin romper nada

1. **Sombra.** El backend calcula la banda y la guarda junto al pedido, pero la app sigue
   mostrando lo de hoy. Una semana. Se compara la sugerencia contra lo que realmente se aceptó.
2. **Visible.** Si la sombra cuadra, la app pasa a arrancar con el sugerido y muestra el badge.
3. **Recalibración.** Con `route_km` acumulado, se ajustan los parámetros — que son variables de
   entorno, así que no hace falta publicar una versión nueva de la app.

## Verificación

| Caso | Qué se espera |
|---|---|
| 0.3 km | Sugerido = `MIN_FEE`, nunca menos |
| Coordenadas iguales | No revienta: distancia 0, sugerido `MIN_FEE` |
| Cliente manda un km falso | El servidor lo ignora y usa el suyo |
| Stepper por debajo del piso | Badge en "difícil que alguien lo tome", pero **deja publicar** |
| Sin coordenadas de destino | Se cae a `DEFAULT_FEE`, como hoy |
| Courier | La banda sale de la distancia comercio → entrega, no del origen del cliente |
| 17:59 y 18:01 en Lima | Diurno y nocturno respectivamente: el corte cae donde dice |
| Teléfono con la hora adelantada | No cambia nada: la hora la pone el servidor |
| Servidor en UTC | El factor sigue calculándose en `America/Lima`, no en la del proceso |
| Factor nocturno | Sube el piso **y** el sugerido: un precio de noche correcto no se marca como "alto" |

## Lo que se verificó

Contra el backend real y en el emulador:

| Caso | Resultado |
|---|---|
| Cortes horarios 05/06/17/18/22/23 h en Lima, y 17:59 vs 18:01 | Cada uno en su banda |
| `bandaDeTarifa` con NaN, negativo y 0 | Cae a `MIN_FEE`, no revienta |
| Piso ≤ sugerido en todas las distancias probadas | Siempre |
| `POST /pricing/quote` a 3.01 km, 20:00 | `sugerido 5.50`, `piso 4.50`, `banda NOCTURNO`, `factor 1.15` |
| Mismo punto de origen y destino | `km 0`, sugerido `MIN_FEE` |
| Coordenadas fuera de rango / sin sesión | 400 / 401 |
| Crear un mandado con coordenadas | Guarda `route_km 3.01` y `route_min 10` |
| Badge en la app | "S/ 3.45 por km · tarifa nocturna" y "Precio normal para esta distancia" |

## Decisiones que siguen abiertas

1. **¿Los parámetros que propongo?** Sobre todo el objetivo de S/ 9 por hora: es el número que
   define si esto es justo para el repartidor, y es una decisión de negocio, no técnica.
2. **¿El aviso de "estás pagando de más" se queda?** Frena ingresos de la plataforma el día que
   haya comisión. Yo lo dejaría: es lo que hace que el algoritmo no sea abusivo, y es barato
   ganarse esa confianza ahora.
3. **¿1.15 y 1.30 son los factores?** Un 15 % de noche y un 30 % de madrugada son mi punto de
   partida, no un dato. Es la otra decisión de negocio: de más, el cliente deja de pedir de
   noche; de menos, nadie sale a repartir.
4. **¿Minutos de ruta en la fórmula?** Distinto del factor horario: sería cobrar por el tiempo
   que dura *ese* viaje, no por la hora en que ocurre. Más justo en hora punta y más difícil de
   explicar. Se puede agregar después sin romper nada.
5. **¿Distancia mostrada al repartidor?** Hoy ve "a X km" del recojo. Con `route_km` podría ver
   también cuánto va a recorrer con el encargo, que es lo que le permite juzgar la oferta.

## Fuentes

- [Cómo se calculan las tarifas en inDrive](https://indrive.com/help/passengers/how-fares-are-calculated)
- [inDrive — negociación de tarifas en la app](https://blog.indrive.com/article/in-app-fare-negotiation-can-expand-mobility-access-reduce-inefficiencies-new-research-shows)
- [Yango — tarifa de envíos en moto, Lima](https://yango.com/es_int/lima/tariff/courier/)
- [Precio de combustibles en Piura, 2026 (Infobae/Osinergmin)](https://www.infobae.com/peru/2026/04/08/precio-del-gnv-glp-diesel-y-gasolina-en-peru-para-hoy-miercoles-8-de-abril-de-2026/)
- [Remuneración Mínima Vital vigente, S/ 1,130](https://www.infobae.com/peru/2026/05/13/cuanto-es-el-sueldo-minimo-en-peru-2026-conoce-el-monto-en-soles-dolares-y-euros/)
