# Ciclo 73 — El precio usa la ruta real, y la ruta se ve

## Lo que pasaba

Un mandado corto mostraba **S/ 3.00** y el badge decía *"S/ 4.62 por km"*. Dividiendo: 0.65 km.
El precio estaba bien calculado; lo que fallaba era otra cosa, y eran tres cosas a la vez.

### 1. La distancia se estimaba en línea recta

El servidor calculaba `haversine × 1.3`. Ese 1.3 es un promedio, y en Paita no se cumple: el
puerto, los cerros y las avenidas sin cruce hacen que dos puntos a 600 metros en línea recta
estén a dos kilómetros de calle.

Y la app **ya sabía la distancia real**: `useRoutePreview` la pide a OSRM para dibujar la ruta, y
devolvía `info.distanceMeters`… que no usaba nadie. Estaba ahí, calculada, descartada.

Ahora viaja al servidor —en `/pricing/quote` y al crear el pedido— y el servidor la **acota**
antes de usarla, porque quien manda la distancia manda el precio:

```
techo   = max(recta × 2.5, recta + 1 km)
km      = min(max(declarada, recta), techo)
```

Por debajo, el piso es la línea recta: no se abarata un viaje declarando menos. Por arriba, el
"más un kilómetro" es lo que salva los tramos cortos —donde la proporción se dispara sola— sin
dejar inflar los largos, donde manda el múltiplo.

### 2. La hoja de precio no se enteraba de la sugerencia

`feeInput` se inicializaba una vez, en el primer render. Si la sugerencia llegaba con la hoja ya
abierta —que es lo normal, porque el `POST` tarda— el campo seguía mostrando el número viejo
aunque el borrador ya tuviera otro. Ahora sigue al borrador mientras el usuario no lo toque.

### 3. Faltaba el dato que explica el precio

*"S/ 4.62 por km"* sin decir cuántos kilómetros son no se puede juzgar. El badge ahora abre con
la distancia: **`0.6 km · S/ 4.62 por km · tarifa nocturna`**.

## Los kilómetros, sobre el mapa

Una pastilla flotante bajo la tarjeta superior, mientras se ve la ruta:

```
  ⟋ 1.4 km · 5 min
```

Sale de `info`, el mismo dato que ahora alimenta el precio, así que lo que se ve en el mapa y lo
que se cobra no pueden discrepar.

## Por qué un mandado corto se queda en S/ 3.00

Porque tiene que quedarse. `MIN_FEE` es el piso absoluto y la fórmula solo lo supera a partir de:

| Banda | El precio empieza a moverse desde |
|---|---|
| Diurno | **1.6 km** |
| Nocturno (18:00–23:00) | **1.3 km** |
| Madrugada (23:00–06:00) | **1.1 km** |

Debajo de eso, la sugerencia calculada es menor que S/ 3 y gana el mínimo. No es que el algoritmo
no se aplique: es que un viaje de seis cuadras no puede costar menos de tres soles, y por eso
existe el piso.

Con la distancia real, más viajes cruzan ese umbral: el de la captura medía 0.65 km en recta,
pero por calle bien podía ser 1.5 — y ahí sí se mueve.

## Verificación

| Caso | Resultado |
|---|---|
| `quote` sin `routeKm` (recta 0.53 km) | `km 0.69` — la estimación de siempre |
| Con `routeKm: 2.0` | `km 1.53` — acotado al techo, no a 2.0 |
| Con `routeKm: 99` | `km 1.53` — el inflado no pasa |
| Con `routeKm: 0.01` | `km 0.53` — el desinflado tampoco |
| Crear mandado con `routeKm: 1.4` | La fila guarda `route_km 1.40`, `route_min 5` |

**Sin verificar en pantalla:** la pastilla del mapa y el refresco del precio. Los emuladores están
cerrados. Las dos piezas compilan y salen del mismo `info` que ya se usaba para dibujar la ruta.
