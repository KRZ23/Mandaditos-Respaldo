# Mandaditos Courier — pedir a un comercio desde la app

> **Estado: en implementación.** El diseño está cerrado; se construye lo que ya está claro y se deja
> para el final lo que no. Lo marcado con **D#** son las decisiones tomadas, con su razón.

> **El nombre.** Nació como *Mandaditos Foods* pensando solo en restaurantes, y el alcance creció:
> también bodegas, licorerías y farmacias. **Courier** es el nombre, y no es cosmético — cambia el
> modelo (`merchants.kind`), las reglas por rubro y hasta el nombre del tipo de pedido, que es
> `MERCHANT` y no `FOOD`.

## El problema que abre el caso de uso

El modelo del ciclo 19 es limpio precisamente porque el repartidor **no compra nada**: el cliente ya
pagó, el repartidor recoge y traslada. Funciona para un paquete que espera quieto en un mostrador.

Con comida se rompe por dos sitios:

1. **El repartidor espera.** Si el pedido al restaurante lo hace él al llegar, el reloj de la cocina
   empieza cuando la moto ya está parada. Veinte minutos de pollo a la brasa son veinte minutos que
   no factura, y ese coste hoy no lo paga nadie: se lo come él. A la segunda vez deja de aceptar
   pedidos de comida.
2. **El repartidor negocia por fuera.** Pregunta qué quiere el cliente, canta el precio real,
   adelanta plata o cobra de más. Todo en el chat o por teléfono, fuera de cualquier registro — que
   es justo lo que el ciclo 19 sacó del producto a propósito.

La solución es una frase: **el pedido llega al restaurante mucho antes que el repartidor, y el
repartidor solo aparece cuando la comida ya está lista.** Todo lo demás se deriva de eso.

---

# Parte 1 — Lo legal: ¿entra la SBS o no?

## Respuesta corta

**El contacto de banca acierta en la conclusión y falla en el argumento.**

"No somos una entidad bancaria" no es el criterio. En Perú lo reservado por ley es la **actividad**,
no el tipo de empresa: una SAC de software que capta depósitos comete intermediación financiera no
autorizada aunque su ficha RUC diga "desarrollo de software". Nadie que haga esto se llama banco.

Pero la actividad que Courier necesita —cobrarle al cliente y hacerle llegar su plata al restaurante—
es **cobranza por cuenta de terceros** (un mandato de cobro), y esa **no** está reservada. Es lo que
hacen Rappi, PedidosYa y Mercado Libre en Perú, ninguno supervisado por la SBS. Los agregadores de
pago —Culqi, Izipay, Niubiz, Mercado Pago— tampoco lo son. Que existan y sean legales es la prueba.

## Qué está reservado de verdad

| Actividad | Norma | ¿Courier la hace? |
|---|---|---|
| Captar dinero del público (depósitos) e intermediar | Ley 26702 | **No.** Nadie deposita en Mandaditos |
| **Emitir dinero electrónico**: saldo almacenado, recargable, canjeable por efectivo y aceptado como medio de pago | Ley 29985 + Reglamento | **No — mientras no exista "saldo Mandaditos"** |
| Ser sujeto obligado ante la **UIF** (que es SBS) | Ley 27693 | Hoy no aplica a delivery. **Aplicaría con billetera** |
| Adquirencia / procesamiento de tarjetas | Contratos de marca + adquirente | Lo hace la pasarela, no tú |

## La raya exacta: tres cosas que la cruzan

1. **Saldo del usuario.** Que alguien pueda *recargar* plata en la app, dejarla ahí y gastarla o
   retirarla después es dinero electrónico (Ley 29985): hace falta ser EEDE, banco o caja — o
   apoyarse en uno vía **BaaS**, habilitado en Perú en junio de 2026 y ya anotado en
   [`33-legal-peru.md`](33-legal-peru.md). Un "monedero de cashback" inocente te mete ahí sin que
   nadie lo note.
2. **Transferencias entre usuarios.** Si A puede mandarle plata a B por la app, eso es un servicio
   de pago, no un marketplace.
3. **Retención de fondos ajenos.** Un *float* de plata de terceros parado en tu cuenta.

Regla mnemotécnica: **el sol entra atado a un pedido concreto y sale atado a ese mismo pedido.**

Y en este diseño ni siquiera hay float: **el dinero se libera al local en el mismo momento del
cobro** y nunca pasa por la cuenta de Mandaditos. Ver la [Parte 3](#parte-3--el-dinero).

## Una distinción que hay que tener clara

Deberle plata a un proveedor por una venta concreta es una **cuenta por pagar comercial**; que él te
deba a ti un reembolso que adelantaste es una **cuenta por cobrar**. Las dos las tiene cualquier
distribuidora del país. Si eso fuera dinero electrónico, medio Perú necesitaría licencia.

| | Cuenta comercial | Dinero electrónico |
|---|---|---|
| Nace de | Una venta concreta | Una recarga |
| El titular puede | Esperar a que le paguen | Retirar, transferir, gastar cuando quiera |
| Si no hay operación | No existe | Sigue existiendo |

## La cláusula de no cancelación: cómo se redacta para que aguante

El pedido de comida **no admite cancelación por arrepentimiento** una vez pagado. Es correcto y
defendible: es un producto hecho a pedido y la cocina ya empezó.

Lo que **no** aguanta es una cláusula de *"no hay reembolsos"* a secas. El Código de Protección y
Defensa del Consumidor (Ley 29571) trata como **cláusula abusiva de ineficacia absoluta** la que
exonera al proveedor de responder por su propio incumplimiento: se tiene por no puesta, y además es
sancionable. Con el libro de reclamaciones ya obligándote a estar en el radar de INDECOPI, no es el
sitio donde ahorrar.

La redacción correcta es **por causa, no absoluta**:

> *"El pedido no admite cancelación una vez confirmado el pago, por tratarse de alimentos preparados
> a pedido. Si el restaurante no puede cumplir, o el pedido no se entrega conforme, se devuelve el
> importe íntegro."*

Dice exactamente lo que se quiere —el arrepentimiento no se devuelve— sin regalar una cláusula nula.

**Y tiene que estar informado ANTES de pagar**, no en un PDF que nadie abre. Eso es lo que la hace
exigible: ver la pantalla de confirmación en la [Parte 9](#parte-9--lo-que-cambia-en-la-app-móvil).

| Quién falla | ¿Reembolso? |
|---|---|
| **El cliente se arrepiente** | **No** |
| **El local no cumple** (`SIN_STOCK`, `CIERRE_IMPREVISTO`) | **Sí, obligatorio** |
| **La comida no llega, llega incompleta o en mal estado** | **Sí, obligatorio** |

## Lo que sí llega cuando tocas el dinero (y no es la SBS)

| Frente | Qué cambia |
|---|---|
| **SUNAT** | El total cobrado **no es tu ingreso**: tu ingreso es la comisión, y hay que poder demostrarlo. El T&C debe decir que cobras **en nombre y por cuenta** del restaurante afiliado. El restaurante emite su boleta al cliente; tú emites **factura de comisión al restaurante**. Sin esa cláusula, SUNAT puede leer el total como venta tuya, con IGV sobre todo |
| **INDECOPI** | Al cobrar dejas de ser "el que consigue una moto" y pasas a ser **proveedor del servicio**. Sube la responsabilidad por producto no entregado, frío o incompleto. El **libro de reclamaciones** deja de ser deuda técnica y pasa a ser urgente |
| **Sanidad** | Transportar alimentos preparados tiene reglas municipales: **carné de sanidad** del repartidor y **caja térmica**. En Paita lo fija la municipalidad provincial. Al restaurante hay que exigirle licencia y carné sanitario para darlo de alta |
| **Riesgo laboral** | Ver el punto 6 de la tabla de choques en la [Parte 10](#parte-10--dónde-duele-lo-que-foods-tensiona) |

**Lo que NO llega**, gracias a partir el pago en dos (Parte 3): el problema de los comprobantes del
repartidor. La tarifa de reparto se sigue cobrando en la puerta, así que la plataforma nunca le debe
nada y no hay recibo por honorarios que perseguir.

## Recomendación legal

1. **SAC + RUC 20** — ya era el paso 2 de [`33-legal-peru.md`](33-legal-peru.md). Sin él no hay
   pasarela (fue lo que tumbó a TAYPI en el ciclo 17), ni contrato, ni factura de comisión.
2. **Contrato de afiliación** con mandato de cobro, **compromiso de aceptación** (Parte 4) y
   **cláusula de recobro** de los reembolsos que la plataforma adelante.
3. **Libro de reclamaciones** funcionando antes de la primera venta.
4. La frase para el abogado: *"Mandaditos cobra al consumidor, en nombre y por cuenta del
   restaurante afiliado, únicamente el importe de los alimentos, que la pasarela deposita
   directamente en la cuenta del restaurante. No cobra el servicio de reparto, que el consumidor
   paga directamente al repartidor. No mantiene saldos a favor de los usuarios ni permite
   transferencias entre ellos."*

> **Esto no es asesoría legal**, igual que el ciclo 33. Es el mapa para llegar al abogado sabiendo
> qué preguntar.

---

# Parte 2 — El flujo

## Principio de diseño: una sola tubería de entrega

La tentación es construir Courier como un producto aparte. Sería un error caro: hoy funcionan el
tracking por Socket.IO, el chat E2EE, los push, las calificaciones, las sanciones con plazo, el
relevo, el panel admin y el DW. Todo cuelga de `orders.id`.

**Courier no es otra tubería: es otra forma de originar un pedido.** Un pedido de comida es un `orders`
normal con un tramo previo —el restaurante— colgado a un lado. **Desde que el repartidor entra en
escena, un pedido de comida y un mandado son exactamente lo mismo y corren por el mismo código.**

## El flujo

```mermaid
sequenceDiagram
    participant C as Cliente (app)
    participant API as Backend
    participant P as Pasarela
    participant R as Restaurante (web)
    participant D as Flota (app)

    C->>API: confirma el pedido y paga la COMIDA
    API->>P: cobro con split
    P-->>API: confirmado
    Note over P,R: el importe entra DIRECTO a la cuenta del local.<br/>Float cero.
    API->>API: orders(kind=MERCHANT, status=PREPARING)
    API-->>R: merchant:order:new — ticket "Pagado ✓", suena en cocina
    Note over R: NO hay botón Aceptar.<br/>El pedido ya está aceptado y pagado.
    R->>API: (opcional) ajusta el tiempo de preparación
    API-->>C: "En preparación · listo ~19:29"
    R->>API: LISTO
    API->>API: status=PENDING_ASSIGNMENT, published_at=now()
    API-->>C: push "Tu pedido está listo — elige repartidor"
    API-->>D: order:new (ciclo 27, sin cambios)
    D->>API: ofertas
    API-->>C: bid:new
    C->>API: acepta una oferta
    API-->>R: merchant:order:driver — "Carlos L., placa X, ~5 min"
    D->>API: ARRIVED_TO_PICKUP
    D->>API: código de recojo → PICKED_UP
    Note over D,C: De acá en adelante, idéntico a un mandado
    D->>API: IN_TRANSIT → DELIVERED
    C->>API: paga la tarifa en la puerta + confirma + califica
```

## Las tres decisiones que definen este flujo

### 1. Publicar a la flota al marcar LISTO, no antes

- **Mata el problema 1 del enunciado, entero.** El repartidor no espera **nunca**: llega a un
  mostrador con la bolsa puesta, igual que en un mandado. No hay compensación por espera que
  diseñar, ni sanciones del ciclo 43 que exceptuar, ni un repartidor quemado.
- **Conserva el ciclo 27, y con él el argumento laboral.** El repartidor **sigue poniendo su propio
  precio**, que en [`33-legal-peru.md`](33-legal-peru.md) está identificado como argumento fuerte de
  que no hay subordinación frente al riesgo de reclasificación (PL 7567/2020-CR). Una tarifa fijada
  por la plataforma sería exactamente la señal que un juez laboral busca.
- **El cliente está presente cuando hay que elegir oferta.** Es la objeción obvia al flujo de
  ofertas para comida —"el cliente ya cerró la app"— y desaparece: el push de *"tu pedido está
  listo"* es lo que lo trae de vuelta a la pantalla en el momento exacto.

Cero código nuevo de despacho.

**El coste, dicho claro:** ofertas (~1 min) más viaje al local (~6 min) son **5 a 10 minutos de
comida hecha sobre el mostrador**. Para Paita, con distancias cortas, es asumible.

> **v2 — publicación anticipada.** Si con datos reales no lo fuera: `orders.published_at` ya existe
> (ciclo 38) y `orderSweep` publica cada 15 s los pedidos cuya ventana venció. Adelantar el despacho
> es escribir `published_at = ready_eta − viaje − colchón` en vez de `now()`. **Cero maquinaria
> nueva.**
>
> Y v1 **genera el dato que v2 necesita**: `ready_eta_at` (la promesa) y `ready_at` (lo real). Con
> doscientos pedidos sabes cuánto tarda de verdad cada local, por plato y por hora. **No construir
> v2 antes de tener esa medición.**

### 2. Aceptar no es una decisión, así que no hay botón de aceptar

Si el restaurante se afilia, es para atender pedidos. **Un pedido pagado no se rechaza.** El pedido
**nace en `PREPARING`** y no existe estado de espera a que la cocina diga que sí.

Lo único que la cocina toca al entrar el pedido es **el tiempo de preparación** — y hasta eso tiene
default (`default_prep_minutes` del local, afinado por `prep_minutes_override` del plato).

- Se va la columna "Nuevos" del tablero con su cuenta atrás.
- **El silencio ya no cancela nada.** No hay temporizador que mate pedidos.
- Un solo estado nuevo en `orders`.

### 3. El dinero se libera en el segundo cero

Ninguna retención. El local cobra **antes de encender la plancha**, no al marcar LISTO ni al entregar.

Esto cierra un problema que las versiones anteriores de este documento tenían abierto: **atar la
liberación a LISTO le ponía premio a mentir sobre cuándo está lista la comida**, y por esa puerta
volvía el problema del repartidor esperando. Sin premio, no hay incentivo.

---

# Parte 3 — El dinero

## Partir el pago en dos

| Concepto | Quién cobra | Cómo |
|---|---|---|
| **La comida** | Restaurante | **Prepago en la app**, con split directo a su cuenta |
| **La tarifa de reparto** | Repartidor | **En la puerta, efectivo o Yape directo — igual que hoy** |

Con la tarifa fuera de la app:

- La plataforma **nunca le debe nada al repartidor**. Sin `driver_ledger`, sin saldos, sin retiros.
  El ciclo 21 se queda en standby, y este documento **no lo desbloquea: lo evita**.
- Desaparece el problema de comprobantes del repartidor (recibo por honorarios / NRUS).
- El repartidor sigue sin adelantar plata: la comida ya está pagada. **Ciclo 19 intacto.**
- Un solo tercero en el flujo de dinero: el **restaurante**, una empresa con RUC y contrato.

El checkout muestra dos líneas: *"Pagas ahora S/32.00 (comida) · Pagas al recibir la tarifa del
repartidor"*, con la tarifa **estimada** ya visible (ver Parte 12).

> ⚠️ **Lo implementado no respeta esto todavía (ciclo 45).** `checkoutMerchant` escribe
> `payments.total_amount = comida + envío` y el checkout cobra ese total, así que la app está
> cobrando también la tarifa de reparto. Eso reabre justo lo que esta sección evita: la plataforma
> pasa a deberle dinero al repartidor y el ciclo 21 vuelve a hacer falta. Además
> `merchant_charges` —la tabla que la migración 51 creó para el split— sigue sin escribirse.
> Hay que decidir si se cobra solo la comida o si se asume la liquidación. Ver
> `plan/45-cobros-en-app.md`, pendientes.

## Float cero

```
Cliente paga
  → la pasarela hace el split: importe al local, comisión a Mandaditos
  → ticket en cocina: "Pagado ✓"
```

El dinero **nunca pasa por la cuenta de Mandaditos**. No hay retención, no hay liquidación semanal,
no hay cuentas por pagar. La tercera raya de la Parte 1 desaparece por construcción.

Y comercialmente es la mejor frase que puedes llevar a una reunión: **"cobras al instante, antes de
cocinar"**. Ningún competidor que liquide semanal compite con eso.

## Las tres rayas, cerradas por estructura

| Raya | Cómo la cierra el diseño |
|---|---|
| **1. Sin saldo** | `merchant_charges.order_id` es PK. **No hay camino para meter plata sin un pedido detrás.** Una recarga es literalmente inexpresable |
| **2. Sin transferencias entre usuarios** | Ninguna tabla tiene `from_user_id` + `to_user_id`. Tampoco hay endpoint que pueda tenerlo |
| **3. Sin float** | El split ocurre en el cobro. Métrica de control: cargos `PAID` sin `split_ref`, que solo deberían existir por fallo de la pasarela |

**Regla de UI:** el panel del restaurante muestra **ventas y depósitos ya hechos**. Nunca "saldo",
nunca botón "retirar". Misma disciplina que mantener `EarningsScreen` en "Mis Ganancias".

## Los reembolsos: quién los adelanta y cómo se recobran

Como el dinero se libera en el segundo cero, **todo reembolso lo adelanta la plataforma** y se
recobra del local cuando la culpa es suya.

| Caso | ¿Reembolso? | Quién lo asume |
|---|---|---|
| Cliente se arrepiente | **No** | — |
| `SIN_STOCK`, `CIERRE_IMPREVISTO` | Sí, íntegro o de la línea afectada | **El local** — se descuenta de sus ventas siguientes |
| No entregado, incompleto, en mal estado | Sí | Lo decide el admin: local o plataforma |

El recobro es una **cuenta por cobrar atada a un pedido concreto**, derivada de la tabla `refunds`
—`borne_by = 'MERCHANT' AND recovered_at IS NULL`— sin columna de balance en ninguna parte. Misma
disciplina de siempre.

**Tope de exposición.** Un local que incumple tres veces y no vuelve a vender deja el hueco.
Cláusula de recobro en el contrato, y para el piloto —dos locales— absorbible.

## Qué preguntarle a la pasarela, en este orden

1. ¿Tienen modo **marketplace / split** en Perú?
2. ¿El alta de cada restaurante (KYC) la hacen ustedes o yo?
3. ¿**Reembolso total y parcial por API**?
4. ¿Se puede **descontar de un split futuro** lo reembolsado en uno pasado?

Si la 1 es no, el fallback es cobro a cuenta segregada con liquidación corta — legal, pero
reintroduce float, tesorería y riesgo concursal. Documentarlo como fallback, no como plan.

---

# Parte 4 — Que el restaurante no tenga nada que rechazar

Un local al que le prohíbes rechazar y no le das herramientas **va a rechazar por la puerta de
atrás**: falso "sin stock", o no mirar la pantalla. El compromiso solo es exigible si es cumplible.

## Tres herramientas preventivas, que controla el local

| Fallo | Lo tapa |
|---|---|
| Pedido fuera de hora, o tan tarde que no da tiempo de cocinarlo | **Horario + corte calculado** |
| Se acabó el pollo a las 20:00 | **`is_available`** — el botón "se acabó", un toque sin abrir el editor |
| Se malogró la cocina, se fue la luz | **`paused_until`** — "vuelvo en 30 min" |
| Nadie mira el tablero | **Escalado** — push al dueño a los 60 s |

## Rubros regulados: lo que no puede vender cualquiera

`merchants.kind` no es una etiqueta para pintar un ícono: **decide qué reglas corren**. Un pedido de
pollo a la brasa y una botella de ron no pueden pasar por el mismo camino sin comprobar nada.

| Rubro | Qué añade |
|---|---|
| `RESTAURANTE` | Nada especial. Es el caso base del que salió todo este diseño |
| `BODEGA` | Nada especial, pero es el que más usa el `stock` opcional de D13 |
| `LICORERIA` | **Horario municipal de venta de alcohol** —que no es el horario del local— y **mayoría de edad del receptor** |
| `FARMACIA` | Distinción entre **venta libre y bajo receta**. Lo segundo queda **fuera de v1** |

Dos banderas en `menu_items`, no en el comercio, porque una bodega vende cerveza y gaseosa desde la
misma carta:

- **`requires_age_check`** — el plato o producto exige verificar mayoría de edad en la entrega. El
  repartidor tiene que **ver el documento** antes de entregar, y confirmarlo en la app junto con el
  código. Si no hay mayor de edad, **no se entrega**: se aplica la regla del cliente ausente (D12) y
  el repartidor dispone del producto. Eso hay que decirlo en el checkout, antes de pagar, como todo
  lo que no tiene vuelta atrás.
- **`sale_window`** — franja horaria propia del producto, **independiente del horario del local**,
  para el toque de queda municipal del alcohol. Se cruza con el corte igual que el tiempo de
  preparación: un producto fuera de su franja no se vende aunque el local esté abierto.

> **Esto es responsabilidad compartida, y conviene que el contrato lo diga.** El comercio responde
> por tener la licencia que le permite vender lo que vende; la plataforma responde por no ofrecerlo
> fuera de horario y por exigir la verificación de edad. Ninguno de los dos cubre al otro.

## El corte no es la hora de cierre

Si cierran a las 22:00 y entra un pedido a las 21:58 con 25 minutos de cocina, la cocina sigue
prendida a las 22:23. El local va a incumplir, y con razón.

```
corte = hora_de_cierre − tiempo_de_preparación − margen
```

Con `default_prep_minutes = 25` y margen de 10, el catálogo deja de aceptar ese local a las **21:25**.
El `prep_minutes_override` por plato lo afina. Aplica **por franja**: si cierran de 3 a 6, hay dos
cortes al día.

En el panel, explícito: **"Cierras 22:00 · Aceptas pedidos hasta 21:25"**. En la app: "Cierra
pronto", y el corte **revalidado en el checkout**, no solo al listar.

## La válvula: incidente, no decisión

Si quitas el rechazo y no dejas salida, el peor caso deja de ser "te rechazaron el pedido" y pasa a
ser **"pagaste, nadie cocinó y nadie te avisó"** — mucho peor. La válvula existe, degradada de
decisión a incidente:

| Antes | Ahora |
|---|---|
| Botón "Rechazar", simétrico a "Aceptar", gratis | **"No puedo cumplir"**, con motivo obligatorio: `SIN_STOCK` / `CIERRE_IMPREVISTO` / `OTRO` con texto |
| Sin consecuencia | Fila en `merchant_incidents`, **reembolso automático al cliente a su costa**, y cuenta contra su fiabilidad |
| Camino normal | Camino excepcional, visible y medible |

Mismo criterio que el ciclo 39: *sin motivo no hay acción*.

**Regla que se cae de ahí:** usar la válvula con `CIERRE_IMPREVISTO` **apaga el local
automáticamente** (`is_open = false`). Si se fue la luz, el segundo cliente no debe caer en el mismo
hoyo diez segundos después.

## El silencio escala, no cancela

| Cuándo | Qué |
|---|---|
| **60 s** sin que nadie toque el tablero | Push al celular del responsable de guardia (ciclo 36, verificado con la app cerrada) |
| **3 min** | Aviso al admin. Alguien **llama** al local. Un teléfono, no un algoritmo |
| **`ready_eta` + 10 min** sin LISTO ni incidente | Incidente operativo abierto; decide el admin |

**Ningún reloj cancela un pedido solo.**

## Lo que se firma

1. **Mantener la carta y el horario al día.** Evita el grueso de los incumplimientos.
2. **Designar un responsable del tablero** —normalmente quien atiende— con nombre y celular en el
   contrato, para que el escalado de los 60 s llegue a una persona concreta.

Con esas dos, "no se rechazan pedidos pagados" pasa de regla que se incumple a regla que se cumple.

---

# Parte 5 — Estados

**Un solo estado nuevo en `orders`.**

```
PREPARING → PENDING_ASSIGNMENT → ASSIGNED → PICKED_UP → IN_TRANSIT → DELIVERED → COMPLETED_CONFIRMED
    ↓
CANCELLED  (solo por incidente del local o decisión del admin)
```

```ts
// config/orderStatus.ts — la fuente única sigue siéndolo
PREPARING: ['PENDING_ASSIGNMENT', 'CANCELLED'],
// el resto de la tabla, intacto
```

`merchant_orders.status` lleva aparte el detalle del lado cocina (`PREPARING`, `READY`, `PICKED_UP`,
`FAILED`), que le importa al panel pero no al grafo del pedido.

| Desde | Cliente | Restaurante | Repartidor |
|---|---|---|---|
| `PREPARING` | **no puede cancelar** — está pagado y se está cocinando | marcar LISTO · "no puedo cumplir" | — |
| `PENDING_ASSIGNMENT` | — | — | ofertar |
| `ASSIGNED` en adelante | igual que hoy | ve el estado | igual que hoy |

## Comida lista y nadie oferta: se espera, no se cancela

Un mandado sin ofertas expira y se cancela (`SIN_OFERTAS`, ciclo 38). **Un pedido de comida no.** El
cliente espera hasta que alguien acepte, sin plazo. El local ya cocinó y ya cobró; cancelar sería
tirar comida pagada y devolverle al cliente un problema que no es suyo.

**`orderSweep` no debe expirar los pedidos `MERCHANT`.** Su rama de expiración lleva `order_kind = 'ERRAND'`.

Lo que sí corre es acompañamiento, no relojes de muerte:

| Cuándo | Qué |
|---|---|
| **5 min** sin ofertas | Avisar al cliente y sugerirle subir la tarifa. `PUT /orders/:id/fee` y `fee-suggestion` ya existen |
| **12 min** | Alerta operativa al admin (ciclo 43 ya manda push al admin). No es una oferta de cancelar: es que alguien mire |
| Siempre | Se sigue buscando |

**Y lo importante: esto no es un caso de error, es una medición.** Un pedido que espera mucho por
falta de flota es exactamente lo que la vista **`v_demanda_perdida`** del ciclo 38 fue creada para
contar — está descrita como *"cuándo ampliar la flota"*. Los `MERCHANT` en espera larga alimentan esa
vista. Si el número sube, la respuesta no es tocar el flujo: es contratar repartidores.

**Prevención parcial:** si no hay ningún repartidor en línea dentro del radio del local, ese local
**no debería aparecer abierto** en el catálogo. Mismo criterio que el corte de horario.

> **Y esa prevención es incompleta a propósito, porque no puede ser otra cosa.** La flota se
> comprueba al mirar el catálogo, pero el pedido sale a la calle **veinticinco minutos después**:
> tres repartidores a las 19:00 pueden ser cero a las 19:25. No hay forma de saber hoy quién va a
> estar en línea dentro de media hora.
>
> **Esto no se arregla con código: se arregla con flota.** Por eso la métrica separa los dos casos
> —*no había nadie al pedir* y *no había nadie al estar listo*—, y es el segundo el que importa:
> significa que la cobertura se cae justo en la franja de mayor demanda. Va a `v_demanda_perdida`, y
> la respuesta es contratar.

Y si pasa seguido en horas concretas, es el disparador natural de v2: anticipar el despacho.

---

# Parte 6 — Dos frontends, un backend

```mermaid
flowchart TB
    subgraph CLIENTES["Tres audiencias, dos ritmos de release"]
      M["App móvil (Expo)<br/>cliente · repartidor<br/>release: semanas, en tiendas"]
      W["Web (Next.js, export estático)<br/>restaurante · back-office<br/>release: diario"]
    end
    subgraph NUCLEO["Un solo backend"]
      API["Express 5 + Socket.IO<br/>estados · precios · despacho · dinero"]
      DB[("Postgres<br/>orders · merchants · carta")]
      API --- DB
    end
    SH["shared/ — tipos, enums de estado,<br/>contrato de sockets, dinero"]
    M -->|"REST + WS /tracking"| API
    W -->|"REST + WS /tracking"| API
    SH -.-> M
    SH -.-> W
    SH -.-> API
```

Microservicios aquí serían un error: los dos frontends escriben sobre **la misma fila de `orders`**.
Partir el backend obliga a inventar transacciones distribuidas para lo que hoy resuelve un `UPDATE`.

## La web es también el back-office

El panel admin hoy vive **dentro de la app móvil** (`src/screens/admin/`, ciclo 39). Los reembolsos
arbitrados, el alta de restaurantes y la bandeja de incidentes son trabajo de escritorio: van a la
web, misma app, distinto rol.

**Regla para no abrir un frente inútil: lo nuevo nace en web; lo que ya funciona en móvil se queda
ahí** hasta que haya un motivo real para moverlo. Migrar por prolijidad cuesta un ciclo y no arregla
nada.

## Quién manda sobre qué

| Dominio | Dueño | El otro lado |
|---|---|---|
| Carta, precios, disponibilidad, promociones, horario | **Web** (escribe) | Móvil solo lee |
| Tiempo de preparación, LISTO, incidentes, reembolsos | **Web** (escribe) | Móvil lee el estado |
| Carrito, checkout, dirección, elección de oferta | **Móvil** (escribe) | Web ve ítems, **no** dirección |
| Estados, tarifas, promociones aplicadas, dinero | **Backend** — ninguno de los dos | Ambos leen |

**Regla dura: el móvil nunca manda precios.** Manda `{itemId, cantidad, opciones[]}` y el backend
recalcula contra `menu_items` y las promociones vigentes. Un carrito que manda importes es un
carrito que un cliente modificado cobra a S/0.10.

## El contrato compartido

Con un tercer cliente, la duplicación de tipos deja de ser tolerable — un estado nuevo que el panel
no conoce es un pedido que la cocina no ve.

```
Mandaditos-SAC/
├── backend/
├── mobile/
├── web/            ← nuevo: restaurante + back-office
└── shared/         ← nuevo
    ├── orderStatus.ts     # `config/orderStatus.ts` se muda aquí
    ├── merchantOrder.ts   # estados del tramo restaurante
    ├── socketEvents.ts    # nombres y payloads de TODOS los eventos
    └── money.ts           # MIN_FEE, comisión, redondeo
```

`backend/src/config/orderStatus.ts` ya se declara *"fuente única de qué puede seguir a qué"*: solo
cambia de casa. Adopción gradual — `web/` y `backend/` desde el día 1, `mobile/` a medida que se
toque cada archivo. **npm workspaces basta.**

## Autenticación

Misma tabla `users`, rol `MERCHANT`, membresía en `merchant_users`.

- **El JWT no lleva `merchantId`.** Una persona puede llevar dos locales y un claim fijo obligaría a
  re-loguear. Las rutas van `/merchant/:merchantId/...` con middleware `requireMerchantMember` que
  consulta `merchant_users`. Mismo patrón que el `router.use(requireRole('PLATFORM_ADMIN'))` del
  ciclo 39: la ruta nueva **nace protegida**.
- **Refresh token en cookie `httpOnly` + `Secure` + `SameSite`, y access token en memoria** (**D3**).
  En un navegador, `localStorage` es legible por cualquier XSS. Requiere modo cookie en
  `/auth/refresh` y `credentials: true` en CORS. **Poner API y web bajo el mismo dominio desde el
  principio** (`api.mandaditos.pe` / `panel.mandaditos.pe`) evita tener que usar `SameSite=None`.

`CORS_ORIGINS` ya está preparado en `index.ts`, y su comentario dice que restringirlo *"es lo
correcto en cuanto haya un frontend web"*. Ese día llegó.

## Realtime: mismo servidor, room nueva

`/tracking` con room `merchant:{merchantId}`, autorizada por una `authorizeMerchant` gemela de la
`authorizeOrder` que ya existe.

| Evento | Dirección | Para qué |
|---|---|---|
| `merchant:order:new` | → web | Pedido entrante, ya pagado y en preparación |
| `merchant:order:driver` | → web | **La interconexión clave:** oferta aceptada → nombre, placa y ETA |
| `order:status` | → web | "Llegó al local", "recogido" |
| `merchant:menu:updated` | → web | Otra pestaña del mismo local tocó la carta |
| `refund:updated` | → web + `user:{clientId}` | Cambió el estado de un reembolso |

El de la carta no es un lujo: en un local hay una tablet en cocina y una laptop en caja. Si una marca
"se acabó" y la otra no se entera, se sigue vendiendo lo que no hay.

## Los tres puntos donde los dos sistemas se pelean

**1. La carta cambia con el carrito abierto.**
→ `merchants.menu_version` (entero, sube con cada escritura). El carrito guarda la versión que vio;
en el checkout el backend compara y, si el cambio afecta a algo del carrito, responde **409 con el
diff**: *"El pollo pasó a S/28. ¿Continúas?"*. Cobrar y avisar después, no.

**2. El local cierra —o pasa su corte— mientras el cliente paga.**
→ Revalidar `is_open`, `paused_until` y el corte **en el checkout**. Misma clase que `bid_gone` /
`order_taken` del ciclo 27: 409 con `code`, que la app pinta en ámbar y no en rojo (ciclo 29).

**3. Fotos de platos ≠ fotos de documentos.** El ciclo 28 sacó `/uploads` público porque servía DNI y
recibos. Una foto de un lomo saltado es lo contrario: la ve todo el mundo antes de pedir.
→ **Bucket público (Supabase Storage / CDN) para fotos de carta y promociones. Documentos, y los
comprobantes de reembolso, siguen por ruta autenticada.** Tres caminos, tres sensibilidades.

## Dos ritmos de release

La app móvil vive en tiendas: hay usuarios con la versión de hace tres meses. El panel web es siempre
la última.

**Regla: la API no puede romper al móvil viejo.** Cambios aditivos. `order_kind` con
`DEFAULT 'ERRAND'` es exactamente eso.

---

# Parte 7 — Modelo de datos

Nada se toca de `deliveries`, `driver_gps_track`, `order_messages` ni `driver_reviews`.

```sql
-- El negocio afiliado.
CREATE TABLE merchants (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(120) NOT NULL,
    ruc VARCHAR(11),
    phone VARCHAR(20),
    address TEXT NOT NULL,
    lat DECIMAL(10,7) NOT NULL,
    lng DECIMAL(10,7) NOT NULL,
    logo_file_name VARCHAR(255),
    -- Igual que las cuentas de repartidor (ciclo 39): nace en revisión.
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING_REVIEW'
        CHECK (status IN ('PENDING_REVIEW','ACTIVE','SUSPENDED')),
    -- Distinto de `status`: el admin suspende, el local cierra porque se le
    -- acabó el pollo. Dos interruptores, dos dueños.
    is_open BOOLEAN NOT NULL DEFAULT false,
    paused_until TIMESTAMPTZ,                          -- "vuelvo en 30 min"
    default_prep_minutes SMALLINT NOT NULL DEFAULT 20,
    close_margin_minutes SMALLINT NOT NULL DEFAULT 10, -- para calcular el corte
    -- Hasta dónde reparte. Distinto del geofence de `services/geofence.ts`,
    -- que es la zona de operación de la plataforma, no la de un local.
    delivery_radius_km NUMERIC(4,1) NOT NULL DEFAULT 5,
    commission_rate NUMERIC(5,4) NOT NULL DEFAULT 0,   -- misma disciplina que PLATFORM_COMMISSION_RATE
    menu_version INTEGER NOT NULL DEFAULT 1,           -- sube con cada escritura de carta
    payout_ref VARCHAR(120),                           -- su cuenta en la pasarela (split)
    yape_phone VARCHAR(20),                            -- para reembolsos manuales por Yape
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Quién entra al panel. Un local tiene varias personas y una persona podría
-- llevar dos locales: por eso tabla puente y no columna.
CREATE TABLE merchant_users (
    merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    merchant_role VARCHAR(10) NOT NULL CHECK (merchant_role IN ('OWNER','STAFF')),
    -- El responsable designado del contrato: a quién llega el escalado de 60 s.
    is_on_call BOOLEAN NOT NULL DEFAULT false,
    PRIMARY KEY (merchant_id, user_id)
);

-- Horario. Varias franjas por día: muchos locales cierran de 3 a 6.
-- El CORTE no se guarda: se calcula (cierre − preparación − margen).
CREATE TABLE merchant_hours (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    weekday SMALLINT NOT NULL CHECK (weekday BETWEEN 0 AND 6),
    opens_at  TIME NOT NULL,
    closes_at TIME NOT NULL
);

CREATE TABLE menu_categories (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    name VARCHAR(80) NOT NULL,
    sort_order SMALLINT NOT NULL DEFAULT 0,
    is_visible BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE menu_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    category_id UUID REFERENCES menu_categories(id) ON DELETE SET NULL,
    name VARCHAR(120) NOT NULL,
    description TEXT,
    price NUMERIC(10,2) NOT NULL CHECK (price > 0),
    photo_url TEXT,                              -- bucket PÚBLICO
    is_available BOOLEAN NOT NULL DEFAULT true,  -- el "se acabó" de un toque
    -- Inventario OPCIONAL (D13). Una cocina no sabe cuántos pollos le quedan,
    -- pero una bodega sí sabe cuántas Pilsen tiene. Cuando no es NULL y llega a
    -- cero, apaga `is_available` sola. La verdad operativa sigue siendo el
    -- booleano: un stock desactualizado vende lo que no hay.
    stock SMALLINT,
    prep_minutes_override SMALLINT,              -- el pollo no tarda lo que un jugo
    sort_order SMALLINT NOT NULL DEFAULT 0
);

CREATE TABLE menu_option_groups (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    item_id UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    name VARCHAR(80) NOT NULL,                   -- "Elige tu bebida"
    min_select SMALLINT NOT NULL DEFAULT 0,
    max_select SMALLINT NOT NULL DEFAULT 1
);

CREATE TABLE menu_options (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    group_id UUID NOT NULL REFERENCES menu_option_groups(id) ON DELETE CASCADE,
    name VARCHAR(80) NOT NULL,
    price_delta NUMERIC(10,2) NOT NULL DEFAULT 0,
    is_available BOOLEAN NOT NULL DEFAULT true
);

-- Promociones. Las calcula SIEMPRE el backend; el móvil solo las muestra.
CREATE TABLE menu_promotions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    name VARCHAR(80) NOT NULL,                   -- "Martes de 2x1"
    kind  VARCHAR(15) NOT NULL
        CHECK (kind IN ('PORCENTAJE','MONTO','PRECIO_FIJO','CANTIDAD')),
    -- Importe o porcentaje. NULL en CANTIDAD, que se expresa con el par de abajo.
    value NUMERIC(10,2),
    -- CANTIDAD: "lleva 2, paga 1". Cubre el 2x1, el 3x2 y sus parientes, que no
    -- se pueden expresar como un porcentaje sin mentir en el ticket.
    buy_qty SMALLINT,
    pay_qty SMALLINT,
    scope VARCHAR(10) NOT NULL CHECK (scope IN ('ITEM','CATEGORIA','PEDIDO')),
    target_id UUID,                              -- item o categoría; NULL si scope = PEDIDO
    min_order NUMERIC(10,2),
    weekdays SMALLINT[],                         -- NULL = todos los días
    starts_at TIMESTAMPTZ,
    ends_at   TIMESTAMPTZ,                       -- la app muestra cuenta atrás
    -- Cupo de canjes: "solo para las primeras 10 personas". NULL = sin cupo.
    -- Lo consumido NO se guarda acá: se cuenta desde `promo_redemptions`.
    max_redemptions SMALLINT,
    -- Lo que se muestra al cliente junto al precio. Obligatorio: una promoción
    -- anunciada sin sus condiciones es publicidad engañosa, y quien la publica
    -- es la app.
    conditions_text VARCHAR(200) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    banner_url TEXT,
    CONSTRAINT promo_cantidad_bien_formada CHECK (
        (kind <> 'CANTIDAD' AND value IS NOT NULL) OR
        (kind =  'CANTIDAD' AND buy_qty > pay_qty AND pay_qty > 0)
    )
);

-- Canjes de promoción. Una fila por pedido que usó la promo.
--
-- El cupo disponible se DERIVA contando filas vivas, no se guarda en un
-- contador. Misma disciplina que el ledger del ciclo 21 —"el saldo es
-- SUM(monto)", nunca un UPDATE— y que `deliveries` en el ciclo 38: la fila no
-- se borra ni se decrementa, deja de contar sola cuando el pedido muere.
-- Decrementar un contador sería una escritura destructiva y una carrera.
CREATE TABLE promo_redemptions (
    promotion_id UUID NOT NULL REFERENCES menu_promotions(id) ON DELETE CASCADE,
    order_id     UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (promotion_id, order_id)       -- un pedido no canjea dos veces
);

-- El tramo restaurante de un pedido. 1:1 con `orders`.
-- Nace en PREPARING: no hay estado de espera a que la cocina acepte.
CREATE TABLE merchant_orders (
    order_id UUID PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
    merchant_id UUID NOT NULL REFERENCES merchants(id),
    status VARCHAR(20) NOT NULL DEFAULT 'PREPARING'
        CHECK (status IN ('PREPARING','READY','PICKED_UP','FAILED','CANCELLED')),
    prep_minutes SMALLINT NOT NULL,      -- default del local, ajustable por la cocina
    ready_eta_at TIMESTAMPTZ NOT NULL,   -- la promesa
    ready_at     TIMESTAMPTZ,            -- lo real. `ready_at − created_at` alimenta v2
    picked_up_at TIMESTAMPTZ,
    merchant_note TEXT,
    pickup_code_hash VARCHAR(64),        -- mismo patrón que el código de entrega (ciclo 28)
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- La válvula, auditada. Es lo que hace medible el compromiso de aceptación.
CREATE TABLE merchant_incidents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id    UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    merchant_id UUID NOT NULL REFERENCES merchants(id),
    kind VARCHAR(20) NOT NULL CHECK (kind IN ('SIN_STOCK','CIERRE_IMPREVISTO','OTRO')),
    notes TEXT,                          -- obligatorio con OTRO
    reported_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Calificación de la COMIDA. Tabla aparte porque `driver_reviews` tiene
-- `UNIQUE (order_id)`: en un pedido de comida hay dos cosas que calificar.
CREATE TABLE merchant_reviews (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id    UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
    merchant_id UUID NOT NULL REFERENCES merchants(id),
    client_id   UUID NOT NULL REFERENCES users(id),
    rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- FOTOGRAFÍA del pedido, no referencia. El precio de un plato cambia; lo que se
-- cobró aquel día no puede cambiar con él. Sostiene la boleta y cualquier reclamo
-- —incluido un contracargo, donde es la prueba.
CREATE TABLE merchant_order_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    menu_item_id UUID REFERENCES menu_items(id) ON DELETE SET NULL,
    name_snapshot       VARCHAR(120) NOT NULL,
    unit_price_snapshot NUMERIC(10,2) NOT NULL,
    quantity SMALLINT NOT NULL CHECK (quantity > 0),
    options_snapshot JSONB,              -- [{grupo, opción, delta}]
    promo_snapshot   JSONB,              -- qué promoción se aplicó y cuánto descontó
    line_total NUMERIC(10,2) NOT NULL,
    note TEXT
);

-- Lo cobrado en UN pedido. Inmutable. Una fila, un pedido.
CREATE TABLE merchant_charges (
    order_id UUID PRIMARY KEY REFERENCES orders(id),   -- ← no hay plata sin pedido
    items_subtotal      NUMERIC(10,2) NOT NULL,
    discount_amount     NUMERIC(10,2) NOT NULL DEFAULT 0,
    charged_amount      NUMERIC(10,2) NOT NULL,        -- lo que pagó el cliente
    commission          NUMERIC(10,2) NOT NULL,
    paid_to_merchant    NUMERIC(10,2) NOT NULL,        -- charged − commission
    method   VARCHAR(20) NOT NULL,                     -- YAPE | PLIN | TARJETA
    provider VARCHAR(20) NOT NULL,
    provider_ref VARCHAR(120) NOT NULL UNIQUE,         -- webhook reintentado no cobra dos veces
    split_ref    VARCHAR(120),                         -- id del split. NULL = revisar
    status VARCHAR(12) NOT NULL CHECK (status IN ('PENDING','PAID','FAILED','REFUNDED')),
    paid_at TIMESTAMPTZ
);

-- Reembolsos. Instruidos desde la web, ejecutados por el backend.
CREATE TABLE refunds (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES orders(id),
    amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
    kind   VARCHAR(10) NOT NULL CHECK (kind IN ('TOTAL','PARCIAL')),
    reason VARCHAR(40) NOT NULL,
    notes  TEXT NOT NULL,                      -- 10–500, como todo lo que escribe el admin
    -- DOS columnas, no una: quién la embarró y quién paga no son lo mismo.
    -- Si la culpa es del repartidor, la plataforma paga (él no tiene dinero
    -- dentro del sistema) y la consecuencia para él es una SANCIÓN. Ver Parte 14.
    fault    VARCHAR(10) NOT NULL CHECK (fault    IN ('MERCHANT','DRIVER','PLATFORM')),
    borne_by VARCHAR(10) NOT NULL CHECK (borne_by IN ('MERCHANT','PLATFORM')),
    -- Cómo se devuelve. TARJETA es reverso por API; YAPE y PLIN son
    -- transferencia MANUAL y exigen comprobante.
    method VARCHAR(10) NOT NULL CHECK (method IN ('TARJETA','YAPE','PLIN')),
    proof_file_name VARCHAR(255),              -- captura del Yape/Plin. Ruta AUTENTICADA
    requested_by UUID NOT NULL REFERENCES users(id),
    executed_by  UUID REFERENCES users(id),    -- quién hizo la transferencia manual
    provider_ref VARCHAR(120) UNIQUE,          -- id del reembolso en la pasarela
    status VARCHAR(12) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING','SENT','DONE','FAILED')),
    recovered_at TIMESTAMPTZ,                  -- cuándo se descontó de un split posterior
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Un reembolso manual sin comprobante no está hecho, está prometido.
    CONSTRAINT refunds_manual_con_comprobante
        CHECK (status <> 'DONE' OR method = 'TARJETA' OR proof_file_name IS NOT NULL)
);
-- Un pedido, un reembolso total. El doble clic es EL bug clásico de reembolsos.
CREATE UNIQUE INDEX refunds_uno_total ON refunds (order_id) WHERE kind = 'TOTAL';
-- Una línea del pedido no se reembolsa dos veces.
CREATE UNIQUE INDEX refunds_una_por_linea
    ON refunds (order_id, reason) WHERE kind = 'PARCIAL';
```

Y en `orders`, dos columnas:

```sql
ALTER TABLE orders
  ADD COLUMN order_kind VARCHAR(10) NOT NULL DEFAULT 'ERRAND'
      CHECK (order_kind IN ('ERRAND','MERCHANT')),
  ADD COLUMN merchant_id UUID REFERENCES merchants(id);
```

**Por qué `merchant_orders` aparte y no columnas en `orders`:** `orders` ya carga treinta columnas y
la mayoría de los mandados nunca tendrán restaurante. Una tabla 1:1 mantiene los `NULL` fuera de la
tabla caliente. El `order_kind` en `orders` sí es necesario: es lo que filtra las consultas
existentes.

---

# Parte 8 — La web: panel del restaurante y back-office

**Web, no móvil.** Un cocinero no mira un celular; mira una tablet o una laptop apoyada en la barra.
Y editar una carta con fotos y promociones pide teclado. El back-office, igual: es trabajo de
escritorio.

## Stack

**Next.js con `output: 'export'`, React + TypeScript, Tailwind y shadcn.** Se despliega como
estático en Vercel / Netlify / Cloudflare Pages, así que no añade infraestructura, y el backend no
cambia de forma.

> **Este documento recomendaba Vite hasta que existió el prototipo.** El razonamiento de entonces
> —"no hay SEO ni SSR que justifiquen Next, todo está detrás de login"— sigue siendo cierto, pero ya
> no decide: hay un prototipo en Next 16 con las pantallas dibujadas, y exportado como estático es
> exactamente el mismo artefacto que habría dado Vite. Rehacerlo costaría un ciclo para llegar al
> mismo sitio. **Se queda Next**, con una condición: `output: 'export'`, sin Server Actions ni rutas
> de API en el front. El backend es Express y no se parte.

## El prototipo existente

Hay un prototipo funcional (`mandaditos-merchant-dashboard`) con Inicio, Carta, Promociones,
Reportes y Ajustes, con datos en memoria. **Es base aprovechable, no punto de partida limpio.**

**Lo que ya está bien y se conserva:** el pipeline de estados, la tarjeta del repartidor que aparece
solo cuando lo asignan —que es la interconexión de este documento ya dibujada—, el toggle de
disponibilidad por producto, la cola ordenada por el que más espera, y la separación entre la nota
del producto y la logística de entrega.

**Lo que hay que corregir antes de conectarlo, en orden:**

| # | Qué | Por qué |
|---|---|---|
| 1 | **Quitar el estado `nuevo`** y su botón "Marcar en preparación" | Es el botón de aceptar con otro nombre. Si nadie lo aprieta, el cliente no ve progreso y vuelve el problema que la Parte 2 eliminó. El pedido entra **ya en preparación**, con su reloj corriendo. Puede quedar el resaltado visual, no el bloqueo de estado |
| 2 | **Mostrar "Pagado ✓ · S/32.00"** en el ticket | Es la señal de confianza que sostiene el modelo entero: el cocinero prende la plancha porque el ticket lo dice. Hoy solo muestra el total |
| 3 | **Tiempo de preparación**: default, ajustable, y `ready_eta` visible | Es el único input real de la cocina, el cliente necesita el "listo ~19:29", y `ready_at` alimenta v2. No existe |
| 4 | **Botón "No puedo cumplir"** | La válvula de la Parte 4 no está en la UI. Sin ella, un local sin stock solo puede no tocar nada |
| 5 | **Quitar la dirección del cliente** de la tarjeta | El local no entrega. Regla de PII de la Parte 8 |
| 6 | Sonido en bucle, polling de respaldo y escalado | El entrante depende de que alguien mire la pantalla |
| 7 | Corte de pedidos en Ajustes, franjas múltiples y pausa temporal | Hoy hay una sola franja y se rompe con horarios que cruzan medianoche |
| 8 | Comisión y depósitos en Reportes; pantalla de Reembolsos | Falta todo el lado del dinero |

Y un bug a la vista: el contador de pendientes filtra por un estado que no existe en el tipo, así que
cuenta todos los pedidos siempre.

**Lo que el prototipo aporta y este documento no tenía:** el **cupo de canjes** de una promoción
("solo para las primeras 10 personas") y la **vigencia con cuenta atrás** visible. Los dos son
buenos y quedan incorporados al modelo.

## Área del restaurante

| Pantalla | Contenido |
|---|---|
| **Tablero** (la principal) | Tres columnas: **En preparación** (reloj, tiempo ajustable, botón **LISTO** y el discreto **"no puedo cumplir"**), **Buscando repartidor** (aparece al marcar LISTO y **se actualiza sola** con nombre, placa y ETA), **Recogidos**. Sonido en bucle en cada entrante, y el ticket con **"Pagado ✓ · S/32.00"** arriba y grande |
| **Carta** | Categorías, platos, fotos, grupos de opciones. Y el botón que más se va a usar: **"se acabó"**, de un toque sin abrir el editor |
| **Promociones** | Porcentaje, monto o precio fijo; por plato, categoría o pedido; días y vigencia. Banner opcional |
| **Horario** | Franjas por día, interruptor **Abierto/Cerrado**, **pausa de 30 min**, y bien visible: **"Cierras 22:00 · Aceptas pedidos hasta 21:25"** |
| **Ventas** | Pedidos del periodo, comisión retenida y **depósitos ya realizados**, pedido a pedido. Nunca "saldo", nunca "retirar" |
| **Reembolsos** | Los suyos: qué se devolvió, por qué, cuánto se le descontará y cuándo. Solo lectura — se originan en el incidente |
| **Configuración** | Datos del local, tiempo de preparación por defecto, cuenta de cobro, número de Yape, personas con acceso y **quién está de guardia** |

## Área de back-office (admin)

| Pantalla | Contenido |
|---|---|
| **Reembolsos** | Bandeja: pendientes de ejecutar, enviados sin comprobante, fallidos. Es la pantalla operativa del día |
| **Incidentes** | Los `merchant_incidents` de toda la red, con su tasa por local |
| **Restaurantes** | Alta, documentos (RUC, licencia, carné sanitario), aprobación, suspensión |

**Lo nuevo nace aquí; las pantallas admin que ya funcionan en móvil se quedan donde están.**

## El reembolso, paso a paso

El local **no ve un botón "Reembolsar"**. Ve **"No puedo cumplir"** con su motivo, y el reembolso es
la consecuencia. Un botón menos, un motivo siempre, y la auditoría sale sola.

```mermaid
flowchart LR
    I["Incidente del local<br/>o decisión del admin"] --> R["refunds: PENDING"]
    R -->|"método = TARJETA"| A["API de la pasarela"]
    R -->|"método = YAPE / PLIN"| M["Transferencia manual<br/>desde el back-office"]
    A --> D["DONE"]
    M --> S["SENT — esperando comprobante"]
    S -->|"se adjunta la captura"| D
    A -->|"error"| F["FAILED — reintento"]
```

**El método espeja al del pago.** Se cobró con tarjeta, se devuelve a la tarjeta, por API. Se cobró
con Yape o Plin, se devuelve por Yape o Plin — y eso **no tiene API**: es una transferencia que hace
una persona, y **por eso exige comprobante**. El `CHECK` de la tabla lo impone: un reembolso manual
sin captura no puede quedar en `DONE`. Sin esa restricción, "ya te lo devolví" es una afirmación sin
respaldo, y la primera disputa la pierdes.

El comprobante se sirve por **ruta autenticada** (`GET /refunds/:id/proof`, dueño o admin), nunca por
el bucket público: lleva monto, número y a veces nombre. Mismo criterio que los recibos del ciclo 28.

## Los plazos, dichos en las dos pantallas

| Método | Plazo real |
|---|---|
| Yape / Plin | Minutos, en cuanto alguien la hace |
| Tarjeta | **5 a 15 días**, según el emisor. No lo controlas |

Hay que mostrarlo **en el panel y en la app del cliente**, o te llenas de *"ya me reembolsaron y no
me llegó"* — que además es la clase de reclamo que termina en el libro de reclamaciones por un
problema que no era tuyo.

## PII: qué ve el restaurante y qué no

Nombre de pila del cliente, ítems y nota. **Ni dirección ni teléfono del cliente:** el que entrega es
el repartidor. Del repartidor asignado sí ve nombre, placa y ETA — es quien va a entrar por su
puerta.

Sigue la disciplina de `mapOrder(row, viewer?)` del ciclo 23: lo que no hace falta, no sale.

---

# Parte 9 — Lo que cambia en la app móvil

## Cliente

Sección nueva, no reemplazo: `HomeScreen` mantiene "Pedir un mandado" y suma **"Comida"**.

- **Catálogo:** locales abiertos ordenados por distancia, promociones en carrusel, aviso de "cierra
  pronto" al acercarse el corte.
- **Carta y plato:** foto, descripción, grupos de opciones con mínimos y máximos, precio con promo.
- **Carrito:** **uno solo, de un solo local.** Multi-restaurante es otro producto; no en v1.
- **Confirmación previa al pago** — la pantalla que sustituye a cualquier ventana de arrepentimiento:

  > **Pollos El Rey** · Av. Grau 210
  > 1 pollo entero + gaseosa — **S/32.00**
  > Entregar en: Calle Los Olivos 456
  > Reparto estimado: **S/5–7**, que pagas al repartidor
  > ⚠️ **Este pedido no se puede cancelar una vez pagado.**
  > `[ Confirmar y pagar ]`

  Prevención en lugar de reembolso. Evita el grueso de los arrepentimientos, que casi siempre son un
  dedo mal puesto: restaurante equivocado, dirección vieja, plato que no era. Y el aviso **antes** de
  pagar es lo que hace exigible la regla.
- **Espera:** *En preparación → **Listo, elige repartidor** → En camino → Entregado*. El paso en
  negrita es la pantalla de ofertas que ya existe (ciclos 20 y 27), sin cambios.
- **Seguimiento:** `TrackingScreen` tal cual.

### Las vistas de reembolso

El cliente **sí gana pantallas**, pero de solo lectura: nada que iniciar, nada que decidir.

| Vista | Contenido |
|---|---|
| **Tarjeta en el detalle del pedido** | Monto devuelto, motivo en lenguaje llano, método, estado (*Solicitado · Enviado · Completado*) y **el plazo esperado según el método** |
| **Comprobante** | Si fue Yape o Plin, la captura, servida por ruta autenticada. Es lo que corta la discusión |
| **Push** | Al crearse y al completarse. Reutiliza `type: 'status_change'` con `orderId` — ver Parte 12 |

**Y un cambio en `MyErrandsScreen`:** hoy el historial muestra **solo `COMPLETED_CONFIRMED`** (ciclo
18). Un pedido de comida reembolsado no está completado y desaparecería de la vista justo cuando el
cliente más quiere mirarlo. Los `MERCHANT` con reembolso **tienen que seguir visibles**.

## Repartidor

**Casi nada, y esa es la victoria del flujo elegido.** Estados, GPS, chat, códigos y sanciones son
los mismos. La comida ya está lista cuando él se entera de que el pedido existe, así que **no hay
espera que compensar ni sanciones que exceptuar**.

| Qué | Detalle |
|---|---|
| Tarjeta del pedido | Nombre del local, etiqueta **🍔 Comida**, y **"La comida ya está pagada — cobra solo tu tarifa"** en grande |
| Recojo | Código de 6 dígitos que el local ve en su panel. Mismo mecanismo que la entrega (ciclo 28) |
| Cobro | Igual que hoy: su tarifa, en la puerta |
| Cliente ausente | **Se queda con la comida** (regla D12 del ciclo 38). Declararlo exige espera, foto y GPS — ver Parte 12.9 |

---

# Parte 10 — Dónde duele: lo que Courier tensiona

| # | Choque | Por qué | Salida |
|---|---|---|---|
| 1 | **Cancelar borra la orden (ciclo 18)** | Con dinero cobrado, borrar el pedido es borrar la evidencia de una transacción: reembolsos, contabilidad, SUNAT, contracargos y reclamos la necesitan | Los pedidos de comercio **no se borran nunca**. Cancelación blanda, la fila se queda |
| 2 | **Historial solo `COMPLETED_CONFIRMED` (ciclo 18)** | Un pedido reembolsado desaparecería de la vista del cliente | Los `MERCHANT` con reembolso siguen visibles |
| 3 | **Un mandado activo por cliente** (`clientLimits.ts`) | Tener un mandado en curso impediría pedir comida y al revés | El tope se cuenta **por `order_kind`** |
| 4 | **`GET /orders/available` y las ofertas** | Sin filtro, los `PREPARING` aparecerían en la bolsa antes de que la comida exista | Filtro por estado. Revisar **todas** las consultas de pedidos, igual que el ciclo 38 revisó las 24 de `deliveries` |
| 5 | **`orderSweep` expira pendientes** | Un `PENDING_ASSIGNMENT` con comida cocinada **no se puede cancelar en silencio** | Rama propia en el barrido, con el escalado de la Parte 5 |
| 6 | **Cola offline** | Un checkout pagado **no se puede encolar**: reenviarlo tarde cobra dos veces o cobra comida de un local cerrado | `POST /merchant-orders` va a la lista de **no encolables**, junto a las ofertas y los pagos |
| 7 | **Argumento laboral (ciclo 33)** | Se debilitaría si la plataforma fijara la tarifa de comida | **No se toca:** el flujo conserva las ofertas del ciclo 27 |
| 8 | **DW / modelo estrella** | Las vistas no saben de restaurantes ni de platos | `dim_merchant`, `dim_menu_item` y columnas de importe en la tabla de hechos |
| 9 | **Fotos y `/uploads`** | El ciclo 28 cerró lo público por buenas razones | Tres caminos: carta pública, documentos y comprobantes autenticados |
| 10 | **Ciclo 21 (liquidación)** | Podría parecer que Courier lo desbloquea | **No lo desbloquea: lo evita.** La plataforma nunca le debe nada al repartidor |

---

# Parte 11 — Por dónde se construye

| Fase | Qué | Peso |
|---|---|---|
| **0** | **Un restaurante piloto de verdad**, con carta cerrada y un responsable designado | Comercial |
| **1** | SAC + RUC 20, contrato con compromiso de aceptación y cláusula de recobro, pasarela con split | Externo |
| **2** | Esquema: `merchants`, horario, carta, promociones, `merchant_orders`, `merchant_incidents`, `order_kind`, rol `MERCHANT`, paquete `shared/` | M |
| **3** | Web mínima **partiendo del prototipo**: aplicar las ocho correcciones de la Parte 8 y conectar login, tablero, tiempo de preparación, LISTO, "se acabó" y "no puedo cumplir" | M |
| **4** | Cliente móvil: catálogo, carta, carrito, confirmación previa, checkout **con cobro pactado por fuera** (QR del local) | L |
| **5** | Interconexión fina: `merchant:order:driver`, `menu_version` y el 409, corte calculado, radio de cobertura, tarifa estimada en el checkout, fotos en bucket público, escalado de avisos | M |
| **6** | Promociones y horario completos + carrusel en la app | M |
| **7** | Cobro real con split, `merchant_charges`, **idempotencia y barridos de conciliación** (Parte 13) | L |
| **8** | Reembolsos y sanciones: `refunds` con `fault`, back-office, comprobante Yape, catálogo de faltas contra el contador del ciclo 43, vistas de solo lectura en la app, recobro contra ventas | L |
| **9** | Endurecimiento: producto agotado, auto-aceptación consentida, escalado del pedido sin ofertas, auto-confirmación a las 2 h, `merchant_reviews`, métricas de fiabilidad | M |
| **10** | DW de Courier + alta y moderación de comercios en el back-office | M |
| **11** | **Reclamos y libro de reclamaciones** (Parte 14): `claims`, ruta pública con captcha y rate limit, código de constancia, `due_at` y avisos de vencimiento, exclusión de las purgas | L |
| **v2** | Publicación anticipada (`published_at` calculado) — **solo con `ready_at` medido de verdad** | S |

> **El libro de reclamaciones va al final, y hay que saber qué significa eso.** Es desarrollo, no
> trámite, y **bloquea el lanzamiento, no el desarrollo**: se puede escribir todo el producto —
> incluido el cobro— antes de construirlo, pero **no se puede abrir al público sin él**. La multa es
> de 1 a 10 UIT (S/ 5,500 a S/ 55,000 con la UIT 2026) y se verifica desde afuera, sin que nadie
> tenga que reclamar. Fase 11 significa "lo último que se construye", no "lo que se puede dejar
> pendiente".

**El orden importa.** Las fases 3, 4 y 5 se prueban con **un solo local y cobro pactado por fuera**.
Eso valida lo difícil —que el pedido llegue a la cocina, que el estado viaje entre los dos sistemas y
que la moto aparezca— **sin haber cruzado todavía la línea del dinero**. Si el modelo operativo no
funciona con un local, no funciona con veinte.

---

# Parte 12 — Huecos encontrados al repasar el flujo

## 1. El cliente no responde al push de "listo"

Se durmió, se quedó sin batería, está manejando. Comida hecha, nadie elige oferta.

**Salida:** casilla en el checkout, **activada por defecto** — *"Si no respondo en 3 minutos, elige la
mejor oferta por mí"*. Es **auto-aceptación consentida de antemano**, distinta de auto-asignación: el
precio lo sigue poniendo el repartidor (ciclo 27 intacto, argumento laboral intacto), y lo único que
cambia es quién aprieta el botón.

## 2. El cliente no sabe cuánto costará el reparto cuando paga la comida

Paga S/32 y veinte minutos después descubre que la mejor oferta es S/12. Hueco de producto **y de
INDECOPI**: el precio total tiene que estar informado antes de pagar.

**Salida:** tarifa estimada por distancia **en la pantalla de confirmación** —
`GET /orders/:id/fee-suggestion` ya hace ese cálculo— y usarla como tarifa publicada al marcar LISTO.

## 3. Relevo (ciclo 38) con comida dentro

El relevo asume un paquete que sobrevive esperando en una moto. Un menú en una caja durante cuarenta
minutos es basura.

**Salida:** **un pedido de comercio no admite relevo.** Excluir `order_kind = 'MERCHANT'` en `releaseDelivery`. Soltar con
la comida encima es incidente: reembolso al cliente asumido por la plataforma y sanción al repartidor
(ciclo 43). La comida se pierde, y eso es lo correcto.

## 4. No hay radio de cobertura por local

Nada impedía que apareciera un restaurante a 14 km. `services/geofence.ts` define la zona de
operación de la plataforma, no la de un local.

**Salida:** `merchants.delivery_radius_km`, filtro en el catálogo y **revalidación en el checkout**.

## 5. `driver_reviews` tiene `UNIQUE (order_id)`

En comida hay **dos cosas que calificar**. La tabla admite una fila por pedido.

**Salida:** `merchant_reviews` aparte. `driver_reviews` no se toca.

## 6. Cobro confirmado vs. pedido en cocina

Si el pedido entra a la cocina antes de que el webhook confirme, un pago que falla deja comida
cocinada que nadie pagó.

**Salida:** el pedido **solo nace con el cobro confirmado**; mientras tanto, pantalla "confirmando
pago". Más el barrido de conciliación de la Parte 13.

## 7. Los push, revisados contra el código

`notifyUser(userId, title, body, data)` (`services/notifications.ts:105`) es **texto libre por
call-site**: no hay tabla estado→copy, así que un estado nuevo no rompe nada. El push al repartidor
sale de `orderSweep.ts:73` en la publicación, y como el pedido de comercio se publica al marcar LISTO, **ese camino no
se toca**. Dos detalles que sí hay que hacer:

- El body de ese push usa `orden.item_description`, vacío en un pedido de comercio. Rellenarlo al crear el pedido —
  `"Pollos El Rey · 3 productos"`— o al repartidor le llega un push sin texto.
- El `switch (data.type)` de `useNotifications.ts:66` **no tiene `default`**: un tipo desconocido no
  crashea, pero el tap no navega. Una app vieja que reciba `type: 'food_ready'` mostraría el push y
  al tocarlo no pasaría nada. **Reutilizar `status_change` con `orderId`**, que ya navega a
  `Tracking` en todas las versiones publicadas.

## 8. Los contracargos no se pueden contratar fuera

Aunque la política diga que no hay cancelación, el cliente puede disputar el cobro con su banco o su
emisora. Eso no se elimina por contrato: lo gana la **evidencia** — el snapshot de
`merchant_order_items`, los timestamps y la aceptación registrada de la pantalla de confirmación.
Las tres cosas ya están en el diseño; hay que saber que sirven para esto.

## 9. El cliente no está en la puerta

La comida está pagada, pero **la tarifa se cobra en mano**: si no hay nadie, el repartidor se queda
sin cobrar. Con un mandado ya pasaba; con comida el encargo además se echa a perder.

**Salida:** la regla **D12 del ciclo 38** aplicada tal cual — el repartidor **dispone del encargo**.
La comida es la compensación, y en la práctica es generosa: un pedido de S/32 vale bastante más que
una tarifa de S/6. Sin tarifa cobrada, sin deuda de la plataforma, sin cuenta por cobrar contra el
cliente y sin reembolso.

**Pero "no estaba" no puede ser un botón rentable** — es el espejo exacto del problema de D11: si
declararlo paga mejor que entregar, alguien lo va a declarar. El freno es el mismo criterio de la
válvula del restaurante, *sin motivo no hay acción*:

| Requisito para declarar `CLIENTE_AUSENTE` | Por qué |
|---|---|
| **Espera mínima** de 8 minutos desde `ARRIVED_TO_DELIVERY` | Que no se declare desde la esquina |
| **Foto** en el punto de entrega | Prueba de que llegó |
| **GPS dentro del radio** de la dirección | La foto sola se puede tomar en cualquier lado |
| **Intento de llamada registrado** | El teléfono del cliente ya está disponible en estados activos (`GET /orders/:id/contact`) |
| **Tasa por repartidor**, visible en el back-office | Uno que declara ausencias al triple del promedio no tiene mala suerte |

Y del lado del cliente, la ausencia **cuenta contra él**: mismo cooldown escalonado del ciclo 38 que
ya castiga las cancelaciones caras, leído de `order_audit`. No hace falta tabla nueva.

> **Ojo con el papel.** [`33-legal-peru.md`](33-legal-peru.md) ya marca como **pendiente** la addenda
> de T&C que cubre custodia, traspaso y disposición del encargo tras una cancelación tardía: existe
> en el código y **no en un documento firmado**. Con Courier esa addenda gana una cláusula más —el
> cliente ausente— y sube de prioridad, porque aquí hay dinero prepagado de por medio.

## 10. Menores, con salida de una línea

| Hueco | Salida |
|---|---|
| Dos personas del local marcan LISTO a la vez | Transacción con guard `ready_at IS NULL` |
| `FAILED` después de `READY` | Prohibirlo en la máquina de estados de `merchant_orders` |
| El admin suspende un local con pedidos en cocina | La suspensión **no** toca pedidos vivos, solo impide nuevos. Explicitarlo: el ciclo 39 sí suelta el mandado al suspender a un repartidor |
| `item_category` en un pedido de comercio | Se deriva del rubro del comercio (`merchants.kind`), no se deja en NULL, o el DW miente |
| Ventana de gracia de 30 s al publicar (ciclo 38) | El pedido de comercio se publica **inmediato** al marcar LISTO |
| La boleta del restaurante nunca llega al cliente | Responsabilidad del local por contrato, pero necesita superficie: adjuntarla al pedido o entregarla con la comida |
| **Pedido programado** ("quiero comer a las 8") | **Fuera de alcance v1.** Escrito para que no se asuma |
| **Batching** (dos pedidos del mismo local, un repartidor) | **Fuera de alcance v1.** Cada pedido, una moto |

---

# Parte 13 — Idempotencia y resiliencia

Todo lo que toca dinero se ejecuta **al menos una vez** y debe **surtir efecto exactamente una vez**.
Redes que se caen a medio camino, tablets de cocina con WiFi malo, webhooks que la pasarela reintenta
tres veces: eso es lo normal, no lo excepcional.

## La regla

> **Ninguna operación de dinero se identifica por "cuándo ocurrió". Todas se identifican por una
> clave que el emisor repite si reintenta.**

## Dónde va cada clave

| Operación | Clave | Qué la protege |
|---|---|---|
| Checkout | `Idempotency-Key` que **genera el móvil** por intento de compra | Doble toque en "Confirmar y pagar" → un solo pedido, un solo cobro |
| Cobro | `merchant_charges.provider_ref UNIQUE` | Webhook reintentado no cobra dos veces |
| Split | `merchant_charges.split_ref`, escrito una vez | No se paga dos veces al local |
| LISTO | Transacción con `WHERE ready_at IS NULL` | Dos personas, dos pestañas, un solo LISTO |
| Reembolso total | `refunds_uno_total` (índice parcial único) | **El bug clásico de reembolsos**: el doble clic |
| Reembolso parcial | `refunds_una_por_linea` | La misma línea no se devuelve dos veces |
| Ejecución del reembolso | `refunds.provider_ref UNIQUE` | Reintento no devuelve dos veces |

## Webhooks

- **Firmados**, siempre. Verificar antes de mirar el contenido.
- **Guardar el evento crudo** en una tabla `payment_events` antes de procesarlo, con
  `UNIQUE (provider, event_id)`. Si el procesamiento falla, se puede **reproducir** sin pedirle nada
  a la pasarela. Sin esto, un bug en el handler pierde dinero de forma invisible.
- **Idempotentes por diseño:** procesar dos veces el mismo evento debe dar el mismo resultado.
- **Fuera de orden:** puede llegar el `paid` después del `refunded`. Decidir por el estado en la base,
  nunca por el orden de llegada.

## Los barridos de conciliación

El patrón de barrido ya existe en el proyecto —`orderSweep`, `presence`, `bidSweep`,
`documentSweep`, `sanctionSweep`— y esto son cuatro más, en el mismo molde. **Cada uno alerta al
admin; ninguno arregla nada solo**, porque una corrección automática sobre dinero mal diagnosticado
es peor que el problema:

| Barrido | Qué busca | Por qué importa |
|---|---|---|
| Cargos huérfanos | `merchant_charges` en `PAID` sin pedido asociado | **Aquí es donde se esconde el dinero perdido** en cualquier integración de pagos |
| Splits sin confirmar | `PAID` con `split_ref IS NULL` pasados unos minutos | El local cobró de menos y no lo sabe nadie |
| Reembolsos varados | `PENDING` o `SENT` con más de 24 h | Un Yape que alguien prometió y no hizo |
| Pedidos sin cargo | `MERCHANT` en `PREPARING` sin `merchant_charges` | Comida cocinándose que nadie pagó |

## Resiliencia del canal

- **Nada crítico viaja por socket.** El socket **notifica**; toda acción que cambia estado va por
  REST, con su respuesta. Un socket caído no puede impedir que se marque LISTO.
- **Polling de respaldo cada 15 s** en el tablero, además del socket.
- **La cola offline NO aplica a Courier.** Reenviar un checkout viejo cobra comida de un local ya
  cerrado. Va a la lista de no encolables, junto a las ofertas y los pagos.
- **Reintentos con backoff** en las llamadas a la pasarela, y estado `FAILED` explícito cuando se
  agotan — nunca un fallo silencioso.
- **Nada de `UPDATE` destructivo sobre dinero.** El estado avanza; las filas no se pisan. Es la misma
  disciplina del ciclo 38 con `deliveries`: el histórico de lo que pasó es justo lo que hay que
  auditar.

---

# Parte 14 — Culpa, sanciones y reclamos

## Culpa y pago son dos cosas distintas

Partir el pago en dos tiene una sombra: **la plataforma nunca toca la plata del repartidor**, así que
si él arruina el pedido no hay nada que descontarle. Y en comida es, de los tres, el que más fácil lo
arruina: la vuelca, la enfría parando por el camino, o se la come.

La respuesta **no es meterle dinero al sistema** —eso reabriría el ledger, los saldos y la raya de la
Parte 1— sino separar dos columnas que se confundían en una:

| Columna | Qué contesta |
|---|---|
| `refunds.fault` | **Quién la embarró.** `MERCHANT`, `DRIVER` o `PLATFORM` |
| `refunds.borne_by` | **Quién paga.** Solo `MERCHANT` o `PLATFORM` |

Cuando `fault = 'DRIVER'`, paga la plataforma —él no tiene dinero dentro del sistema— y **su
consecuencia es una sanción, no un descuento**. Lo que hace que eso funcione es que la sanción quede
registrada contra él y escale con la reincidencia, no que sea una multa.

## El catálogo de faltas: nada nuevo que construir

El **ciclo 43 ya tiene la maquinaria entera**: cooldown escalonado `[0, 15, 60, 240]` minutos con
ventana de 24 h, pesos por tipo de falta, tres tramos de suspensión con `suspended_until` —24 h, 7
días e indefinida— y `sanction_log` para dejar rastro de cada freno que rebota. Lo que falta no es
código: es **decir qué falta de Courier cae en qué tramo**.

| Falta | Peso / tramo | Por qué |
|---|---|---|
| Entrega tarde sin causa (`DELIVERED` muy por encima del ETA) | Peso 1, cooldown | Pasa, y castigar la primera trata igual al que tuvo mala suerte que al que abusa |
| Comida derramada o maltratada | Peso 2, cooldown | Es evitable con caja térmica y manejo. Pesa como el `DRIVER_INACTIVO` del ciclo 43 |
| Reincidencia dentro de la ventana | **Suspensión 24 h** (falta leve) | El tramo ya existe |
| Consumir o no entregar el pedido | **Suspensión indefinida** | Es el mismo tramo que el ciclo 43 reserva para robo. Aquí lo es |
| Declarar `CLIENTE_AUSENTE` sin cumplir los requisitos de la Parte 12.9 | Peso 2, cooldown | Quedarse con la comida sin haber esperado, sin foto o fuera del radio |
| Cobrar de más por la tarifa acordada | **Suspensión 7 días** | Rompe el precio que él mismo ofertó. Es el equivalente a lo que el ciclo 19 sacó del producto |

Dos principios heredados que no hay que romper:

- **La primera es gratis.** Un percance al día es la vida real.
- **Desaparecer pesa el doble que avisar.** Si pesaran igual, avisar sería la opción tonta. Aplica
  igual aquí: el repartidor que reporta *"se me volteó"* tiene que salir mejor parado que el que
  entrega el desastre sin decir nada.

Y el corolario que cierra el hueco original: **`fault = 'DRIVER'` en un reembolso alimenta el mismo
contador** que los abandonos del ciclo 43. Es la vía por la que la responsabilidad económica que no
existe se convierte en responsabilidad operativa que sí.

## Cómo responde cada parte

El sistema tiene tres actores que pueden arruinar un pedido, y **cada uno responde con el
instrumento que tiene**. Que sean distintos no es incoherencia: es que la plataforma solo toca el
dinero de uno de los tres.

| Actor | Instrumento | Dónde vive |
|---|---|---|
| **Restaurante** | Dinero — el reembolso se recobra de sus ventas. Más fiabilidad y suspensión | `refunds.borne_by`, `merchant_incidents`, `merchants.status` |
| **Repartidor** | **Solo sanciones.** La plataforma nunca toca su plata | Cooldown y suspensión del ciclo 43, `sanction_log` |
| **Cliente** | Cooldown por cancelaciones caras; bloqueo del prepago al reincidente en contracargos | `order_audit` + ciclo 38, D22 |

## De dónde sale la prueba: la dependencia que hay que ver

Una falta del restaurante **se autodeclara** —él aprieta "no puedo cumplir"— o se deduce de sus
tiempos. Una falta del repartidor no: nadie sabe que la comida llegó volteada salvo que **el cliente
lo diga**.

> **Toda la responsabilidad del repartidor en Courier cuelga del flujo de reclamos.** Sin reclamo no
> hay prueba, sin prueba no hay `fault = 'DRIVER'`, y sin eso el contador del ciclo 43 nunca se
> mueve. El reclamo no es una pantalla de servicio al cliente: **es el sensor** del único mecanismo
> de responsabilidad que le queda al repartidor.

Por eso abrir un reclamo tiene que costar poco —dos toques desde el pedido— y por eso la **foto es
obligatoria** cuando el motivo es el estado de la comida.

## Los reclamos: un solo desarrollo, dos obligaciones

El cliente ve la comida **antes** de pagar la tarifa, porque la tarifa se paga en mano. Si viene mal,
eso deja a dos personas discutiendo en una vereda sin nadie que decida — y con los poderes mal
repartidos: el repartidor puede irse con la comida, el cliente puede no pagar.

**La regla tiene que ser explícita y estar en el T&C: se paga la tarifa y se reclama después.** No
porque el cliente siempre deba pagar, sino porque la alternativa es que el repartidor sea juez y
parte de su propio cobro, en la puerta y sin testigos. El reclamo lo resuelve alguien que no está
ahí.

**Y aquí hay un dos por uno que conviene aprovechar:** el **libro de reclamaciones virtual** es
obligatorio, tiene multa de 1 a 10 UIT y **no existe en la app** — está en
[`33-legal-peru.md`](33-legal-peru.md) como pendiente desde antes de Courier. Un flujo de reclamos bien
hecho satisface las dos cosas de una sola vez.

Requisitos que impone la norma (D.S. 011-2011-PCM y Ley 32495) y que hay que respetar desde el
diseño, no parchear después:

- Accesible a **menos de 2 clics** desde el inicio, y **24/7**.
- **Constancia con código único** al reclamante, en el acto.
- Conservación **2 años**.
- Aviso del Anexo III visible.

Flujo propuesto:

```mermaid
flowchart LR
    C["Cliente abre reclamo<br/>desde el pedido"] --> F["Motivo + FOTO<br/>+ código único"]
    F --> B["Bandeja del back-office"]
    B --> R{"Resolución"}
    R -->|"culpa del local"| M["Reembolso · fault=MERCHANT<br/>recobro contra sus ventas"]
    R -->|"culpa del repartidor"| D["Reembolso · fault=DRIVER<br/>lo paga la plataforma + SANCIÓN"]
    R -->|"sin fundamento"| N["Se responde y se cierra.<br/>Queda registrado igual"]
```

La **foto es obligatoria** en un reclamo por estado de la comida: es lo que separa el reclamo del
recuerdo, y es la misma prueba que sostiene la sanción al repartidor. El adjunto va por **ruta
autenticada**, como los comprobantes de reembolso.

> **Ojo con el alcance.** El libro de reclamaciones cubre **toda la plataforma**, no solo Courier: los
> mandados también. Construirlo dentro de Courier y dejarlo ahí encerrado sería hacer el trabajo y
> seguir incumpliendo. Nace en el back-office, para todos los pedidos.

### Reclamo y queja no son lo mismo, y la norma los separa

| Tipo | Qué es | Ejemplo en Courier |
|---|---|---|
| **RECLAMO** | Disconformidad con el **producto o servicio** | Llegó frío, faltaba un plato, nunca llegó |
| **QUEJA** | Malestar con la **atención**, sin relación con el producto | El repartidor fue grosero; nadie contestó el chat |

El libro tiene que admitir los dos y distinguirlos. Meterlo todo en un saco es un incumplimiento
formal, y es de los que se ven desde afuera.

### El modelo de datos

Los campos no son de diseño libre: el D.S. 011-2011-PCM fija qué debe contener cada asiento.

```sql
CREATE TABLE claims (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    -- Correlativo visible y ÚNICO: es la "constancia con código único" que la
    -- norma obliga a entregar en el acto. Nunca el UUID, que no se dicta por
    -- teléfono.
    code VARCHAR(20) NOT NULL UNIQUE,          -- p.ej. LR-2026-000184
    kind VARCHAR(10) NOT NULL CHECK (kind IN ('RECLAMO','QUEJA')),

    -- Puede venir SIN sesión (ver más abajo): por eso todo esto es texto y
    -- `user_id` es opcional.
    user_id  UUID REFERENCES users(id),
    order_id UUID REFERENCES orders(id),       -- NULL si el reclamo no es de un pedido
    claimant_name  VARCHAR(120) NOT NULL,
    claimant_doc   VARCHAR(20)  NOT NULL,      -- DNI o CE
    claimant_email VARCHAR(255) NOT NULL,
    claimant_phone VARCHAR(20),
    claimant_address TEXT,

    -- Qué se contrató y por cuánto.
    service_detail TEXT NOT NULL,
    amount NUMERIC(10,2),

    detail  TEXT NOT NULL,                     -- el reclamo en sus palabras
    request TEXT NOT NULL,                     -- qué pide el consumidor

    -- Culpa determinada al resolver. Es lo que alimenta al ciclo 43 y a la
    -- fiabilidad del local.
    fault VARCHAR(10) CHECK (fault IN ('MERCHANT','DRIVER','PLATFORM','NINGUNO')),
    resolution TEXT,                           -- "acciones adoptadas por el proveedor"
    resolved_by UUID REFERENCES users(id),
    resolved_at TIMESTAMPTZ,
    due_at TIMESTAMPTZ NOT NULL,               -- vencimiento legal de la respuesta
    status VARCHAR(12) NOT NULL DEFAULT 'ABIERTO'
        CHECK (status IN ('ABIERTO','RESPONDIDO','CERRADO')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Las fotos del reclamo. NO son adjuntos de chat: no van cifradas y no se purgan.
CREATE TABLE claim_attachments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    claim_id UUID NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
    file_name VARCHAR(255) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### Tres choques con la arquitectura actual, y son reales

**1. Es la primera escritura pública del sistema.** La norma exige el libro accesible **a menos de 2
clics desde el inicio y 24/7**, y eso significa **sin sesión**: alguien que nunca se registró, o que
no puede entrar, tiene derecho a reclamar. Hoy **todo** lo que escribe en este backend pasa por
`requireAuth`.

Lo que hace falta, y no se puede improvisar:

- Ruta pública `POST /claims`, la única de su clase, con **rate limit por IP agresivo** y captcha.
  Es un formulario abierto a internet que escribe en la base: el patrón de `forgot-password` —que ya
  es público y limitado a 5/15 min— es el más cercano que existe en el proyecto.
- **Sin enumeración:** la respuesta no debe revelar si el correo o el pedido existen. Misma
  disciplina del ciclo 28.
- El código de constancia se entrega **en la respuesta y por correo** (Resend ya está integrado desde
  el ciclo 31).

**2. La retención de 2 años choca de frente con las purgas.** El proyecto borra por diseño:
`fn_purgar_chat` a los 7 días del cierre del mandado (ciclo 41), `fn_purgar_gps_history` a los 30
días (ciclo 37), y los pedidos de comercio cancelados se conservan pero el resto no.

Un reclamo tiene que sobrevivir **dos años**, y su prueba también:

- `claims` y `claim_attachments` **quedan fuera de todo barrido de purga**. Explícito, porque el
  patrón por defecto de esta casa es purgar.
- Peor: la foto que el cliente mandó **por el chat** no sirve como prueba — el chat es E2EE y el
  servidor no puede leerla (ciclo 41), además de que se borra a los 7 días. **La foto del reclamo se
  sube al reclamo**, no al chat. Son dos caminos y no se pueden confundir.
- Y hay que cerrar la contradicción con la política de datos personales: un reclamo guarda DNI,
  domicilio y teléfono durante dos años. Eso va declarado en el **RNPD** junto con el resto
  ([`33-legal-peru.md`](33-legal-peru.md)), no aparte.

**3. Vive en la web pública, no detrás del login.** El resto de `web/` está tras autenticación; el
libro es la excepción y necesita su propia ruta pública, más el **aviso del Anexo III** visible. En
la app móvil, entrada desde el pedido **y** desde el perfil, para cumplir lo de los dos clics.

### Plazos y avisos

| Qué | Cuándo |
|---|---|
| Constancia con código al reclamante | **En el acto**, en pantalla y por correo |
| Respuesta al consumidor | Plazo legal en días hábiles desde el reclamo — **confirmar el número vigente con el abogado**, que la Ley 32495 movió cosas en 2025. `due_at` se calcula al crear, no se estima después |
| Aviso al equipo | Push al admin al abrirse, y otro cuando a un `ABIERTO` le queden 48 h de plazo. `notifyAdmins()` ya hace exactamente esta clase de aviso en el ciclo 43 |
| Conservación | **2 años**, sin excepción y sin purga |

Ese segundo aviso importa más de lo que parece: el incumplimiento que sanciona INDECOPI no suele ser
"no tenían libro", sino **"no respondieron a tiempo"**.

---

# Parte 15 — Los últimos seis huecos

## 1. La dirección deja de estar congelada

El cliente la fija en el checkout, no puede cancelar, y el pedido no sale a la flota hasta veinticinco
minutos después. Si se equivocó, hoy quedaría atrapado con comida pagada rumbo al lugar incorrecto.

**Editable durante `PREPARING`, y solo ahí.** Después de LISTO no: los repartidores ofertan sobre una
distancia concreta, y cambiar el destino después cambia el trabajo por el que pujaron.

Al editar: revalidar `delivery_radius_km` —si cae fuera, se rechaza el cambio y queda la anterior—,
**recalcular la tarifa estimada** (que todavía no está fijada) y dejar el cambio auditado. Al
restaurante no le afecta en absoluto.

## 2. La comisión en un reembolso parcial

Se devuelve **proporcionalmente**, y solo cuando el reembolso se recobra del local.

Pedido de S/32 con comisión del 12% (S/3.84), se reembolsan S/10:

| Quién | Devuelve |
|---|---|
| Local | S/8.80 |
| Plataforma (su comisión) | S/1.20 |
| **Cliente recibe** | **S/10.00** |

Con `fault = 'DRIVER'` la plataforma paga los S/10 completos y **el local no se toca**: hizo su
trabajo y cobró lo suyo. La pregunta de la comisión ni siquiera aparece.

> **Provisional y revisable.** Es una regla razonable, no una conclusión trabajada. Si al operar
> resulta incómoda, se cambia sin que nada más se mueva: no hay ninguna otra decisión colgando de
> ella.

## 3. Auto-confirmación — y lo que NO se automatiza

`COMPLETED_CONFIRMED` lo aprieta el cliente, y el que ya comió no vuelve a la app. El pedido quedaría
en `DELIVERED` para siempre: sin calificaciones y, ahora, **sin borrarse nunca**.

**En Courier, `DELIVERED → COMPLETED_CONFIRMED` es automático a las 2 horas.**

Y aquí hay que ser preciso, porque "auto-confirmación" se puede leer mal:

| Paso | Qué pasa en Courier |
|---|---|
| `IN_TRANSIT → DELIVERED` | **Igual que en un mandado.** El **código de entrega de 6 dígitos** (ciclo 28) se sigue pidiendo en la puerta, sin excepción. Misma lógica, mismo código, mismo endpoint |
| `DELIVERED → COMPLETED_CONFIRMED` | **Automático.** Es lo único que cambia |

**El código no se salta nunca.** Es la prueba de que la comida cambió de manos, y es además la
evidencia que gana un contracargo (hueco 5). Lo que se automatiza es el último toque, el *"confirmo
que todo bien"*.

**Y se puede automatizar precisamente porque el pago se partió en dos.** En un mandado,
`COMPLETED_CONFIRMED` dispara la captura del pago: darlo por bueno solo tiene que hacerlo una persona.
En Courier no dispara nada — la plata se movió en el segundo cero. Es limpieza de estado, sin
consecuencia financiera. Por eso **el comportamiento de los mandados no se toca**.

La auto-confirmación **no cierra el reclamo ni la calificación**: los dos siguen abiertos su plazo
completo.

## 4. "Recoger él mismo con descuento", redactado bien

La palabra estaba mal; la idea no. El cliente que va a recogerlo **no paga reparto** — una tarifa que
nunca se le cobró, porque el repartidor nunca salió. Ese es todo el "descuento", y así se le dice.

> ### La regla que salió de aquí, y es la más importante de esta parte
>
> **Nunca compensar con saldo, crédito ni cupón de la plataforma.** Eso es exactamente la raya 1 de
> la Parte 1: valor almacenado a favor de un usuario. Si hay que compensar, se **devuelve dinero**.
>
> Es el camino por el que una app de delivery se vuelve emisora de dinero electrónico sin que nadie
> tome la decisión: alguien pone un *"te damos S/5 para tu próximo pedido"* con la mejor intención, y
> ya hay saldo.
>
> **Los descuentos son del restaurante, siempre** (D7). Él los pone, él los cubre, él responde por
> ellos. La plataforma no tiene instrumento de descuento propio, y no debe tenerlo.

## 5. El contracargo fraudulento

El cliente disputa el cobro con su banco y gana. La plata ya está en el local, que no tuvo culpa
ninguna.

**Lo absorbe la plataforma.** Cargárselo al local por contrato sería injusto, y es la pérdida normal
de cualquier marketplace. Lo que se hace es reducirla, no eliminarla:

- **Paquete de evidencia** para disputar: el snapshot de `merchant_order_items`, los timestamps, la
  aceptación registrada de la pantalla de confirmación y, sobre todo, **el código de entrega**. Que
  alguien escribiera seis dígitos en la puerta es prueba fuerte de que la comida se entregó.
- **Bloquear el prepago** al cliente reincidente. Ese es el control de verdad; lo demás es papeleo.

## 6. El tope de un pedido activo

Ese límite existe porque crear y cancelar mandados era gratis y hacía sonar el teléfono de toda la
flota. **Un pedido prepagado no puede ser spam: cuesta S/32 mandarlo.**

**Se quita para `MERCHANT`. El dinero es el límite.** Aplicarlo aquí solo impide que una familia pida de
dos sitios, o que alguien pida el almuerzo y la cena.

Se queda `orderCreateLimiter` a 5/hora, que no está para frenar a una persona sino para que un bucle
en la app no dispare cien pedidos.

## Los tres menores, resueltos con los patrones que ya existen

**`is_on_call` vacío.** El escalado de los 60 s no puede depender de una casilla que alguien olvidó
marcar. La solución ya está escrita en el proyecto: `notifyAdmins()` **resuelve su audiencia por
consulta en el momento de enviar** —*"quién es admin cambia sin que el código se entere"*— y excluye a
los suspendidos. Se copia esa forma:

```
notifyMerchantOnCall(merchantId):
  1. merchant_users WHERE is_on_call         → si hay, a ellos
  2. si no hay: merchant_users WHERE OWNER   → a todos los dueños
  3. si tampoco hay: al admin                → ese local no tiene a nadie, y eso
                                                es un problema operativo, no un aviso perdido
```

Excluyendo siempre a los `account_status` no activos, igual que `notifyAdmins()`. **Nunca una lista
de destinatarios guardada**: se resuelve al enviar.

**El cupo de la promoción con un reembolso.** No se decrementa un contador — eso es escritura
destructiva y carrera. Se **deriva**, como el saldo del ciclo 21 es `SUM(monto)` y como `deliveries`
guarda su histórico en vez de borrarlo:

```sql
-- Cupo disponible
SELECT p.max_redemptions - count(r.*)
  FROM menu_promotions p
  LEFT JOIN promo_redemptions r ON r.promotion_id = p.id
  LEFT JOIN orders o ON o.id = r.order_id
 WHERE p.id = $1 AND (o.status IS NULL OR o.status <> 'CANCELLED')
 GROUP BY p.max_redemptions;
```

La fila de canje **no se borra**: deja de contar sola cuando el pedido muere. Un reembolso **parcial**
no la toca —la promoción sí se usó—; una cancelación entera libera el cupo sin que nadie escriba
nada. Y la comprobación corre dentro de la transacción del cobro con `pg_advisory_xact_lock` sobre la
promoción, igual que el ciclo 27 lo hace por repartidor al aceptar una oferta: si no, dos checkouts
simultáneos consumen el mismo último cupo.

**La pausa con pedidos en cocina.** Los pedidos siguen; la pausa solo impide nuevos. Y la mejor forma
de garantizarlo no es implementar un comportamiento, sino respetar una **invariante**:

> `paused_until` se lee **únicamente** en la consulta del catálogo y en la revalidación del checkout.
> Ninguna ruta que toque el estado de un pedido lo mira jamás.

Con eso el caso "me pausé con tres pedidos en cocina" no puede romperse, porque no existe el código
que lo rompería. Además **no necesita barrido**: al evaluarse en la lectura, la pausa vence sola. Es
la diferencia con `suspended_until` del ciclo 43, que sí necesita barrido porque bloquea el login y
tiene que soltarse aunque nadie entre.

---

# Decisiones

| # | Decisión | Estado |
|---|---|---|
| **D1** | ¿Cómo se modela el dinero? | **Cerrada:** split en el cobro, float cero. `merchant_charges` + `refunds`. Sin tocar `payments` ni el DW de mandados |
| **D2** | ¿Cómo se asigna el repartidor? | **Cerrada:** ofertas del ciclo 27, sin cambios, disparadas al marcar LISTO |
| **D3** | ¿Dónde vive el token en el navegador? | **Cerrada:** access en memoria, refresh en cookie `httpOnly`, ambos bajo el mismo dominio |
| **D4** | ¿Comisión al cliente además de al restaurante? | **Cerrada:** no. Una sola comisión, al restaurante |
| **D5** | ¿Chat con el restaurante? | **Cerrada:** no. Acciones estructuradas |
| **D6** | ¿Se cobra la tarifa de reparto en la app? | **Cerrada:** no. Solo la comida |
| **D7** | ¿Quién asume el descuento de una promoción? | **Cerrada:** el restaurante, íntegramente. Descuento, 2x1 o lo que invente: lo pone él y lo cubre él. La plataforma solo lo **informa** —y por eso `conditions_text` es obligatorio—. La comisión se calcula sobre lo **efectivamente cobrado**: cobrar sobre el precio de lista sería comisionar plata que nadie recibió |
| **D8** | ¿Puede el cliente cancelar? | **Cerrada:** no, por arrepentimiento. Cláusula por causa (Parte 1) + pantalla de confirmación previa (Parte 9) |
| **D9** | ¿Cuánto espera un pedido cocinado sin ofertas? | **Cerrada:** hasta que alguien acepte, sin plazo. `orderSweep` no expira los pedidos `MERCHANT`. A los 5 min se sugiere subir la tarifa, a los 12 se alerta al admin, y la espera alimenta `v_demanda_perdida`: **si esto pasa seguido, el problema es de flota, no de flujo** |
| **D10** | ¿Quién asume el reembolso? | **Cerrada:** el local cuando la culpa es suya, recobrado contra sus ventas siguientes; la plataforma en los casos que decida el admin |
| **D11** | El incentivo a marcar LISTO antes de tiempo | **Cerrada:** desaparece. La liberación ocurre en el cobro, así que LISTO no tiene premio |
| **D12** | El cliente no está en la puerta cuando llega la comida | **Cerrada:** el repartidor **se queda con la comida**, que es la regla D12 del ciclo 38 aplicada tal cual. La comida es la compensación —un pedido de S/32 vale más que una tarifa de S/6—, así que no se cobra tarifa, no hay deuda de la plataforma y no hay reembolso al cliente. Ver la Parte 12.9 para el freno de abuso |
| **D13** | ¿Disponibilidad booleana o stock numérico? | **Cerrada:** el booleano manda. `stock` existe como columna **opcional** —útil en una bodega, irreal en una cocina— y cuando llega a cero apaga `is_available` sola. Nunca al revés: un número desactualizado vende lo que no hay |
| **D14** | ¿Solo restaurantes, o comercios en general? | **Cerrada: comercios.** De ahí el nombre **Courier**. Restaurantes, bodegas, licorerías y farmacias comparten el mismo flujo —catálogo, pedido pagado, preparación, recojo— y solo se diferencian en el rubro y sus reglas. `merchants.kind` lo modela y la Parte 4 recoge las reglas de los rubros regulados. El tipo de pedido se llama `MERCHANT`, no `FOOD`: el nombre técnico no puede quedarse en el rubro con el que se empezó |
| **D15** | ¿Cómo responde el repartidor por un pedido arruinado, si la plataforma no toca su dinero? | **Cerrada:** con **sanciones**, no con descuentos. `refunds.fault` separa quién la embarró de quién paga, y `fault = 'DRIVER'` alimenta el mismo contador del ciclo 43 — cooldown escalonado y los tres tramos de suspensión, que ya existen. Catálogo de faltas en la Parte 14 |
| **D16** | ¿Quién arbitra la disputa en la puerta? | **Cerrada:** nadie, ahí. **Se paga la tarifa y se reclama después** —cláusula en el T&C—, porque la alternativa es que el repartidor sea juez de su propio cobro sin testigos. El reclamo lo resuelve el back-office, y **el mismo desarrollo satisface el libro de reclamaciones virtual**, obligatorio y pendiente desde el ciclo 33. Nace para toda la plataforma, no solo para Courier |
| **D17** | ¿Y si al marcar LISTO ya no queda flota? | **Cerrada:** no tiene arreglo por código —la flota se comprueba 25 min antes de necesitarla—. **Es un problema de capacidad:** la métrica distingue "no había nadie al pedir" de "no había nadie al estar listo", el segundo va a `v_demanda_perdida`, y la respuesta es contratar |
| **D18** | ¿Se puede corregir la dirección después de pagar? | **Cerrada:** sí, durante `PREPARING` y solo ahí, revalidando el radio y recalculando la tarifa estimada. Después de LISTO no: los repartidores ya ofertaron sobre esa distancia |
| **D19** | ¿La plataforma devuelve su comisión en un reembolso parcial? | **Cerrada, provisional:** sí, proporcionalmente, y solo cuando el reembolso se recobra del local. Marcada como revisable — no hay ninguna otra decisión colgando de ella |
| **D20** | ¿Quién confirma la entrega? | **Cerrada:** el **código de entrega de 6 dígitos no se toca** —misma lógica que un mandado—. Lo único automático es `DELIVERED → COMPLETED_CONFIRMED` a las 2 h, y se puede automatizar **porque el pago se partió en dos**: en Courier ese paso no dispara ninguna captura. El comportamiento de los mandados no cambia |
| **D21** | ¿Puede la plataforma compensar con crédito o cupón? | **Cerrada: nunca.** Es la raya 1 de la Parte 1. Si hay que compensar, se devuelve dinero. **Los descuentos son del restaurante, siempre** — él los pone, los cubre y responde por ellos (D7). La plataforma no tiene instrumento de descuento propio ni debe tenerlo |
| **D22** | ¿Quién come un contracargo fraudulento? | **Cerrada:** la plataforma. Se reduce con el paquete de evidencia —snapshot, timestamps, aceptación registrada y el código de entrega— y bloqueando el prepago al reincidente |
| **D23** | ¿Sigue el tope de un pedido activo en Courier? | **Cerrada:** no. El dinero es el límite; un pedido prepagado no puede ser spam. Se queda `orderCreateLimiter` a 5/hora contra bucles |

---

# Veredicto

El caso de uso es viable y la arquitectura actual lo aguanta mejor de lo que parecía.

**Cobrar la comida, cocinar, y recién entonces sacar el pedido a la flota** resuelve los dos problemas
del enunciado sin inventar nada: el repartidor no espera porque llega a comida hecha, y no negocia
por fuera porque el pedido ya está puesto y pagado. Del recojo en adelante no hay una sola línea
nueva, y en `orders` hay **un solo estado nuevo**.

**Quitar el botón de aceptar** convierte el compromiso del restaurante en la regla por defecto en vez
de en una promesa. Y **liberar el dinero en el cobro** cierra el último riesgo de diseño que quedaba
abierto: sin premio atado a LISTO, nadie tiene motivo para mentir sobre cuándo está lista la comida.

Lo que queda de trabajo grande está donde uno no mira al principio: **la web**, la **interconexión de
estados entre los dos sistemas**, la **idempotencia de todo lo que toca dinero**, y la disciplina de
**no borrar pedidos con dinero encima**.

Y sobre la SBS: se puede, porque en este diseño el dinero **ni siquiera pasa por la plataforma**.
Entra atado a un pedido y sale, en el mismo movimiento, a la cuenta del restaurante.
