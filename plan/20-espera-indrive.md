# Ciclo 20 — La espera, completa: repartidores cerca y precio sugerido

**Depende de:** Ciclo 16 (alta sobre el mapa), Ciclo 19 (modelo de recojo, paso `searching`)

> **ESTADO: IMPLEMENTADO** (fases 1–5). D1–D4 resueltas con las propuestas de §5.
>
> Cambio sobre el plan original: en vez de reposicionar las ondas cuando el mapa se mueve, **el mapa
> se bloquea durante la espera** (`dragPan`, `touchZoom`, `touchRotate`, `touchPitch` y los dos de
> doble toque en `false`). Idea del usuario, y es mejor: si nada se mueve, el overlay centrado
> coincide siempre con el punto de recojo, sin proyección de coordenadas ni sincronización.
>
> **Corrección posterior (ciclo 24):** eso último no se cumplía. Nadie devolvía la cámara al punto de
> recojo al entrar en la espera: `fitPoints` queda vacío ahí y `CenterPinMap` sale sin tocarla, así
> que se quedaba con el encuadre del recorrido entero del paso `details` — y como el mapa se bloquea,
> no había forma de corregirlo a mano. Las ondas terminaban señalando el centro del recorrido en vez
> del punto de recojo. Ahora se recentra al entrar, con un retardo corto para que el `contentInset`
> de la hoja ya esté aplicado.
>
> También del ciclo 24: los 404 de `nearby-drivers` y `fee-suggestion` sobre un mandado recién
> cancelado son un desenlace normal —el sondeo sale un instante antes de que el servidor lo borre— y
> se registran con `silentStatuses` en vez de como error. El hook además corta el intervalo.

## Motivo

El paso `searching` del ciclo 19 muestra ondas, un cronómetro y un botón para subir la tarifa. Le
falta lo que hace que la espera de inDrive no se sienta un limbo: **evidencia de que hay alguien del
otro lado**. Hoy el cliente ve una animación que se vería exactamente igual con cero repartidores
conectados en toda la ciudad.

Dos piezas:

1. **Puntos de repartidores cerca**, moviéndose en el mapa alrededor del punto de recojo.
2. **Recomendación de precio con fundamento** cuando nadie acepta, en vez del texto por tiempo que
   hay ahora (`< 45 s`, `< 120 s`, resto), que no mira nada real.

---

## Bugs ya corregidos que dieron origen al ciclo

**1. Las ondas dejaban de dibujarse.** Estaban dentro de un `Marker` de MapLibre. Cualquier
reconstrucción de los hijos del mapa re-adjunta la vista nativa, y la animación —que corre en el
driver nativo— queda enganchada a una vista fuera de pantalla: sigue corriendo sin error, pero no se
ve. Se disparaba al subir la tarifa, que re-renderiza la pantalla entera. Memoizar el subárbol
(`c964d1e`) lo mitigó y volvió a fallar; la corrección real fue sacarlas del árbol del mapa y
dibujarlas como overlay de pantalla, en la misma capa que el pin.

Consecuencia de diseño que hereda este ciclo: **las ondas están fijas en el centro del área visible**,
no pegadas a la coordenada. Por eso la cámara se mantiene centrada en el punto de recojo durante la
espera. Los puntos de repartidores, en cambio, **sí** van anclados a coordenadas —son marcadores
reales— y por eso no pueden animarse con el driver nativo dentro del mapa (ver §3).

**2. El tab de Seguimiento quedaba vacío al abrir la app.** `fetchOrders()` solo se llamaba desde
"Mis Mandados": el store arrancaba vacío, `selectHasTrackableOrder` daba falso y la pestaña no tenía
nada que mostrar hasta pasar por la otra. Se carga al montar `ClientTabs`.

---

## 1. Repartidores cerca — backend

Ya existe `GET /gps/drivers` (`gps.ts:36`), pero **no sirve para esto**: devuelve todos los
repartidores online del país con `driverId`, `firstName`, `lastName` y coordenadas exactas, a
cualquier usuario autenticado. Para pintar puntos en el mapa del cliente eso es, de más a menos
grave:

- **Un rastreador de personas.** Con nombre y coordenada exacta, cualquier cliente puede seguir a un
  repartidor concreto por la ciudad. No hace falta ni ser cliente de ese pedido.
- Datos que la pantalla no usa: los puntos son anónimos por definición.
- Sin filtro por radio, en producción son todos los repartidores del sistema en cada poll.

### `GET /orders/:id/nearby-drivers` *(nuevo)*

```ts
// Solo el dueño del pedido, y solo mientras espera repartidor.
// Devuelve puntos anónimos: ni id, ni nombre, ni coordenada exacta.
{
  count: number,          // repartidores online dentro del radio
  points: [{ lat, lng }], // posiciones difuminadas, máx. 12
  radiusKm: number,
}
```

Reglas:

| Regla | Motivo |
|---|---|
| `order.client_id === req.user.userId` | Mismo patrón que `GET /orders/:id/contact` (ciclo 14) |
| Solo si `status = 'PENDING_ASSIGNMENT'` | Fuera de la espera no hay nada que mostrar |
| Sin `driver_id` ni nombre en la respuesta | Un punto no necesita identidad; con ella es rastreo |
| Coordenadas redondeadas a ~3 decimales (≈110 m) **y** con un desplazamiento fijo por repartidor y por pedido | Redondear solo no basta: el punto sigue siendo estable y seguible. El desplazamiento se deriva de `hash(driver_id + order_id)`, así que es constante dentro del pedido (el punto no tiembla entre polls) pero distinto en otro pedido |
| `updated_at > now() - interval '5 minutes'` | `is_online` queda pegado si la app muere sin avisar; sin esto se pintan fantasmas |
| Radio 5 km sobre el punto de recojo | Fuera de eso no es "cerca" |
| Tope de 12 puntos | Más satura el mapa y no dice nada |

Distancia: fórmula de Haversine en SQL. **No hay PostGIS** en la base (verificado: el informe lo
menciona como intención, no está instalado). Para el volumen actual —decenas de repartidores— un
`WHERE` con Haversine sobre `driver_gps_track` es de sobra; si algún día molesta, se acota primero
con un recuadro de lat/lng antes de calcular.

Nota: el `count` es real; los `points` son ilustrativos. Está bien que lo sean —inDrive hace lo
mismo— pero **no hay que mentir con el número**: si `count` es 0, la UI lo dice.

---

## 2. Precio sugerido — backend

### `GET /orders/:id/fee-suggestion` *(nuevo)*

Misma autorización que el anterior. Devuelve:

```ts
{
  suggested: number | null,  // tarifa recomendada, ya redondeada a 0.50
  reason: 'no_drivers' | 'below_average' | 'waiting_too_long' | 'ok',
  acceptedAverage: number | null,  // referencia de la zona, si hay datos
  sampleSize: number,
}
```

Lógica, en orden:

1. **`no_drivers`** — cero repartidores en el radio. Subir el precio no arregla esto; la UI debe
   decir "no hay repartidores cerca ahora", **no** sugerir subir. Es la diferencia entre una
   recomendación y una extorsión suave.
2. **`below_average`** — la tarifa está por debajo del promedio aceptado en la zona en los últimos
   14 días. Sugerir ese promedio.
3. **`waiting_too_long`** — más de 2 min sin aceptar, con repartidores cerca y tarifa en promedio o
   por encima. Sugerir `fee + 1.00`.
4. **`ok`** — nada que sugerir todavía.

El promedio sale de `orders` + `deliveries` (pedidos ya asignados, `delivery_fee` en el momento de
asignar) filtrando por cercanía al punto de recojo. **Con `sampleSize < 5` se devuelve
`acceptedAverage: null`** y no se usa la regla 2: con la base actual (24 pedidos) el promedio no
significa nada, y una recomendación construida sobre tres datos es peor que ninguna.

---

## 3. Mobile

### `NearbyDrivers` *(nuevo componente)*

Puntos anclados a coordenadas, dentro del mapa como `Marker`. **Sin animación con
`useNativeDriver`**: es exactamente lo que rompió las ondas. Los puntos se mueven porque cambian sus
coordenadas entre polls, no porque haya una animación corriendo dentro del marcador. Si se quiere
suavizar el salto, se interpola en JS con `useNativeDriver: false`, o no se suaviza — un salto cada
15 s es aceptable y es lo que hace inDrive.

- Poll cada 15 s mientras `step === 'searching'`, cortado al salir.
- Punto: círculo de 10 px, color primario al 60 %, sin borde ni sombra (no compiten con las ondas).
- `count === 0`: no se pinta nada y la hoja lo dice.

### `SearchingSheet` — la recomendación

Reemplaza los tres textos por tiempo. Cada estado tiene su propia forma:

| `reason` | Texto | Acción |
|---|---|---|
| `no_drivers` | "No hay repartidores cerca en este momento" | Ninguna. **No ofrecer subir** |
| `below_average` | "Los mandados de esta zona se toman en promedio por {avg}" | Botón "Subir a {avg}" |
| `waiting_too_long` | "Está tardando. Subir S/1.00 suele acelerarlo" | Botón "Subir a {fee+1}" |
| `ok` | "{count} repartidores cerca ya lo están viendo" | Ninguna |

El botón genérico de "+S/0.50" se mantiene siempre disponible: la recomendación sugiere, no
reemplaza el control manual.

**Honestidad del copy (importante).** "Ya lo están viendo" solo se puede decir si de verdad se les
notificó. Hoy `POST /orders` manda push a los repartidores online (`orders.ts:195`), así que es
cierto para quienes tenían la app viva. Si eso cambia, el texto tiene que cambiar con ello: decir
que hay gente mirando cuando no la hay es la clase de detalle que destruye la confianza en la
estimación cuando el usuario lo descubre.

---

## 4. Fases

| Fase | Alcance | Verificación |
|---|---|---|
| **1** | `GET /orders/:id/nearby-drivers` con las reglas de privacidad | Un cliente ajeno recibe 403. La respuesta no contiene `driverId` ni nombres. Dos pedidos distintos difuminan al mismo repartidor a puntos distintos |
| **2** | `NearbyDrivers` en el mapa + poll | Con dos repartidores online cerca se ven dos puntos; al ponerlos offline desaparecen en ≤ 15 s |
| **3** | `GET /orders/:id/fee-suggestion` | Sin repartidores cerca devuelve `no_drivers` y `suggested: null`. Con menos de 5 datos, `acceptedAverage: null` |
| **4** | `SearchingSheet` con los cuatro estados | Los cuatro se ven forzando cada condición; `no_drivers` no muestra botón de subir |
| **5** | Docs (`AGENTS.md`, `_index.md`) | — |

Las fases 1–2 y 3–4 son independientes entre sí.

---

## 5. Decisiones a cerrar

| # | Decisión | Opciones |
|---|---|---|
| **D1** | Radio de "cerca" | 5 km fijo, o adaptativo (crecer hasta encontrar al menos 3). Propuesta: **5 km fijo** ahora; adaptativo esconde que no hay nadie |
| **D2** | Frecuencia del poll | 15 s. Con muchos clientes esperando a la vez es una consulta por cliente cada 15 s — barata hoy, revisable |
| **D3** | ¿Mover los puntos entre polls? | Propuesta: **no**. Interpolar posiciones que no medimos es inventar movimiento |
| **D4** | ¿Mostrar el `count` exacto o rangos? | Propuesta: **exacto**. "3 repartidores cerca" es verificable; "varios" no dice nada |

## Riesgos

- **Privacidad es el riesgo principal de este ciclo.** El endpoint que se agrega expone posiciones de
  personas reales a otras. Las reglas de §1 no son opcionales: sin el desplazamiento por pedido, dos
  mandados seguidos permiten triangular a un repartidor concreto.
- **`is_online` pegado.** Ya pasa hoy: si la app del repartidor muere sin avisar, la fila queda en
  `true`. El filtro por `updated_at` lo tapa acá, pero el problema de fondo sigue: conviene un
  barrido que marque offline lo que no reporta hace más de 5 minutos.
- **Animaciones dentro del mapa.** Está documentado arriba y ya costó dos correcciones: nada con
  `useNativeDriver` dentro de un `Marker`.
- **El promedio de tarifas con pocos datos.** Ver §2: por debajo de 5 muestras no se usa.
