# Ciclo 24 — Disponibilidad que se apaga sola y mandados que se pueden dar de baja

**Depende de:** Ciclo 18 (cancelar audita y borra), Ciclo 20 (espera y frescura del GPS), Ciclo 23 (hojas propias)

> **ESTADO: IMPLEMENTADO**

## Motivo

Dos cosas que quedaban colgadas sin que nadie pudiera cerrarlas:

1. **Un repartidor seguía "en línea" para siempre** si su app moría, se quedaba sin batería o perdía
   la red. `is_online` solo bajaba cuando él tocaba el interruptor. En la base había una fila así con
   casi dos días de antigüedad.
2. **Un mandado abandonado no se podía dar de baja desde la lista.** Cerrar la app durante la espera
   deja el pedido vivo en el servidor, y el único camino era volver a la pantalla de espera y
   cancelar desde ahí.

---

## 1. El repartidor sale de línea solo — `services/presence.ts`

```sql
UPDATE driver_gps_track
   SET is_online = false
 WHERE is_online = true
   AND updated_at < now() - ($1 || ' minutes')::interval
RETURNING driver_id
```

Cada minuto, con el corte en `DRIVER_STALE_MINUTES` (5). Arranca en `index.ts`, después de
`initTrackingWs` porque el aviso necesita `getIo()`.

- **No toca `updated_at`.** Esa columna es "última vez que reportó"; pisarla haría parecer fresca a
  la fila que justamente se apaga por vieja.
- **`RETURNING driver_id` + `driver:offline` a `user:{driverId}`.** Al que sigue con la app abierta
  hay que decírselo: su interruptor seguiría en "En línea" mientras el servidor ya no lo cuenta para
  nada, y no tendría forma de entender por qué no le llega ni un mandado. Si no está conectado el
  evento se pierde y da igual — al abrir, `GET /gps/me` le da el estado real.
- El margen es holgado: el socket persiste la posición cada 15 s contra un corte de 5 minutos.

`POST /orders` filtra además por frescura al elegir a quién mandarle la push, porque entre barrido y
barrido hay hasta un minuto de ventana y la notificación caería en un teléfono apagado hace rato.

---

## 2. Eliminar y ocultar desde la lista

Mantener presionada la tarjeta en "Mis Mandados" abre `OrderActionsSheet`. Qué ofrece depende de
dónde esté el mandado, y eso lo decide `config/orderStatus.ts` del servidor, no la pantalla:

| Estado | Acción |
|---|---|
| `PENDING_ASSIGNMENT` | Eliminar — "Todavía no lo tomó nadie" |
| `ASSIGNED` | Eliminar — avisa que se le notificará al repartidor |
| `PICKED_UP`, `IN_TRANSIT` | Nada: el repartidor ya tiene el encargo. Explica por qué y manda al chat |
| `DELIVERED` | Nada: falta confirmarlo desde el seguimiento |
| `COMPLETED_CONFIRMED` | Ocultar del historial (solo en este teléfono) |

Eliminar es `PUT /orders/:id/status` con `CANCELLED`: el servidor archiva el snapshot en
`order_audit` y borra la fila. La app no inventa un borrado propio.

**Si el eliminado era el que esperaba repartidor, se limpia el borrador.** Sin eso, volver a Inicio
revivía la pantalla de espera de un mandado que el servidor ya había borrado.

El repartidor asignado ya estaba cubierto: `order:deleted` lo saca de la entrega activa
(`ActiveDeliveryScreen`).

### Ocultar ≠ borrar — `store/hiddenOrdersStore.ts`

Un mandado completado es el registro de algo que pasó, con su pago y su entrega. Borrarlo del
servidor sería romper el historial y la contabilidad; lo que satura es la lista, así que se saca de
la lista y nada más.

- Persistido en AsyncStorage, aparte de los pedidos. **No viaja a la cuenta**: entrar desde otro
  teléfono muestra el historial entero, que es lo correcto para un registro.
- Con salida — ocultar sin deshacer es una trampa: botón "Mostrar N ocultos" en la cabecera.
- **El conteo sale de los pedidos que existen**, no del largo de `hiddenIds`: ahí quedan ids de
  mandados que el servidor ya no devuelve, y el botón ofrecería traer de vuelta cosas que no van a
  aparecer.
- Si se ocultan todos, el estado vacío lo dice ("Todos tus mandados están ocultos en este teléfono")
  en vez de mentir con "No tienes mandados".

Solo aplica a `COMPLETED_CONFIRMED`: un `DELIVERED` todavía espera que lo confirmes, y esconderlo
sería esconder trabajo pendiente.

---

## 3. Por qué una hoja propia y no `Alert`

`Alert.alert` dibuja el diálogo nativo de Android —su tipografía, sus botones— en medio de una app
que en todo lo demás es claymorphism. Y no puede mostrar el estado del mandado ni distinguir
visualmente la acción destructiva de la que no lo es.

`OrderActionsSheet` es una hoja inferior con el estilo de la app: cabecera con la descripción y su
`OrderStatusBadge`, acciones como filas con icono y una línea de contexto, eliminar en rojo y ocultar
en neutro.

**La confirmación de borrado es un segundo paso dentro de la misma hoja**, no un diálogo encima de
otro. La hoja vuelve al primer paso cada vez que se abre para otro mandado: si no, una hoja cerrada
en modo confirmación reaparecería pidiendo borrar algo distinto.

El fallo al eliminar tampoco es un `Alert`: es una franja en la propia lista que se descarta al
tocarla.

---

## 4. Decisiones

- **D1 — El barrido vive en el backend, no en `pg_cron`.** La lógica queda junto al código que la
  necesita y el proceso siempre está corriendo. El `UPDATE` es idempotente, así que varias instancias
  no se estorban.
- **D2 — Al apagar a alguien se le avisa.** Un interruptor que miente sobre el estado del servidor es
  peor que uno que se baja solo delante del usuario.
- **D3 — Completado se oculta, no se borra.** Y solo en el dispositivo: el historial es del registro,
  no de la vista.
- **D4 — La app no ofrece lo que el servidor va a rechazar.** Los estados donde no se puede cancelar
  salen de `config/orderStatus.ts`; la hoja explica el motivo en vez de mostrar un botón que termina
  en un error genérico.
