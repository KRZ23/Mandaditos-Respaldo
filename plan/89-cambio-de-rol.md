# Ciclo 89 — Un repartidor puede pasar a modo cliente, y volver

> **Estado: implementado en la rama `claude/cambio-de-rol`.** Necesita la migración
> `85_cambio_de_rol.sql` en producción **antes** de desplegar el backend, y una build de la app
> para el botón.

## Por qué

Una cuenta tenía un solo rol (`users.role`), y ese rol viaja en el JWT: `POST /orders` exige
`CLIENT`, ofertar exige `DRIVER`, la app arma sus pantallas según él. Dos consecuencias:

- **Un repartidor no podía pedir un mandado** con su cuenta. Necesitaba otra, con otro correo.
- **Un cliente no podía pasar a repartir.** `POST /admin/drivers` (ciclo 85) rechazaba su correo
  con `email_taken`, así que el admin tenía que pedirle un correo nuevo, y la persona terminaba
  con dos cuentas, dos historiales y dos contraseñas.

El dueño pidió: un botón para que el repartidor cambie de rol, de repartidor a cliente y de vuelta,
**solo para repartidores**; y que el admin pueda **convertir** la cuenta de un cliente existente en
repartidor, en vez de exigirle otro correo.

## El modelo

Se separan dos cosas que `role` mezclaba:

| | Qué es | Dónde vive | Quién lo cambia |
|---|---|---|---|
| **Ser repartidor** | Tener documentos, turnos, calificaciones, haber sido habilitado | `users.is_driver` (nuevo) | Solo el admin, al dar el alta |
| **Modo actual** | Cómo está usando la app ahora | `users.role` (`CLIENT` o `DRIVER`) | La persona, con el botón, si `is_driver` |

`role` sigue siendo lo que lee todo el código —el JWT, `requireRole`, el `RootNavigator`—, así que
casi nada cambia de forma. Un CHECK impide `role = 'DRIVER'` sin `is_driver`: el modo repartidor no
se puede alcanzar por otra vía.

## Cambiar de modo — `POST /auth/switch-role`

Pasa al otro modo y devuelve **una sesión nueva**, con el mismo payload que el login.

**Cuándo se niega (409, con el motivo):**

| Desde | Motivo | `code` |
|---|---|---|
| Cualquiera | La cuenta no es de repartidor | `not_driver` (403) |
| Repartidor | Tiene una entrega en curso | `entrega_en_curso` |
| Repartidor | Tiene un encargo en custodia esperando relevo | `custodia_pendiente` |
| Repartidor | Tiene una oferta viva (duran 2 minutos) | `oferta_viva` |
| Cliente | Tiene un mandado o un pedido de comercio abierto | `pedido_abierto` |

**Qué hace, en una transacción con la fila del usuario bloqueada:**

1. Cambia `role`.
2. Sube `token_version`. El JWT del modo anterior —y el refresh, que copia la versión— dejan de
   valer. Sin esto, el token viejo de repartidor seguiría ofertando desde el modo cliente. El
   precio: si la persona tenía sesión en otro teléfono, esa sesión se cierra. Es lo correcto: ese
   teléfono estaba en el modo anterior.
3. Al pasar a cliente, lo saca de línea (`driver_gps_track.is_online = false`).

Después desconecta sus sockets abiertos: el socket de repartidor está en la room `drivers` y
seguiría recibiendo `order:new`.

## Términos

La compuerta del ciclo 72 compara `terms_version` con la versión vigente. Un cliente convertido ya
la tiene, pero **nunca vio la adenda de repartidor** (custodia, traspaso, soltar, cobro). Se agrega
`users.driver_terms_version`: en modo repartidor la compuerta exige esa columna, y aceptar desde el
modo repartidor escribe las dos. Los repartidores de hoy la heredan de su `terms_version`.

## Convertir un cliente en repartidor (admin)

- `POST /admin/drivers` con el correo de un **cliente** responde `409 cuenta_cliente` con
  `{ userId, nombre }`, en vez del `email_taken` genérico. Con el de un repartidor, comercio o admin
  sigue siendo `email_taken`.
- `POST /admin/users/:id/enable-driver` `{ reason, vehiclePlate?, phone? }`: marca `is_driver`,
  guarda la placa, y con la revisión encendida deja la cuenta en `PENDING_REVIEW` (que en modo
  cliente no cambia nada: solo impide ponerse en línea). **Conserva contraseña e historial**, así
  que no hay enlace de invitación. Audita `DRIVER_ENABLED` y le avisa por push.
- En el panel, "Nuevo repartidor" ofrece el botón **Habilitar como repartidor** cuando el correo es
  de un cliente.

No se agrega "quitarle el permiso de repartidor": para eso está suspender.

## Lo que pasa a mirar `is_driver` en vez de `role`

Un repartidor en modo cliente sigue siendo repartidor para todo lo que no es "qué está haciendo
ahora":

| Dónde | Por qué |
|---|---|
| `GET /admin/users?role=DRIVER` y la tarjeta de Personas | Si no, desaparece del filtro mientras pide algo |
| `POST /admin/driver-shifts` | Se le puede asignar turno aunque ahora esté en modo cliente |
| `GET /drivers/:id/profile` | El cliente sigue viendo el perfil de quien le entregó |
| Finanzas (lista de repartidores) | Su ganancia no desaparece del panel |
| `POST /admin/drivers/:id/invitation` | La invitación es de la persona, no del modo |

Lo que sigue con `role`, a propósito: `requireRole` (qué puede hacer el token de este momento), la
room `drivers` del socket, `orderMapper` (si el que mira es el repartidor asignado).

## La app

- `User` trae `isDriver` y `driverTermsVersion`.
- **Botón "Pasar a modo cliente / repartidor"** en el perfil del repartidor y en el del cliente
  (solo si `isDriver`), con confirmación propia (`confirmar()`).
- `authStore.switchRole()`: llama al endpoint, guarda los tokens nuevos, detiene la ubicación en
  segundo plano si deja el modo repartidor, limpia el borrador del mandado y los pedidos en
  memoria, reconecta el socket con el token nuevo, y cambia `user`. El `RootNavigator` ya elige las
  pantallas por `user.role`: no hace falta navegar a mano.

## Riesgos

- **El DW ve el modo, no la persona.** `fn_sincronizar_usuario` copia `role` a `dim_usuarios.rol`
  en cada UPDATE, así que la dimensión muestra el modo actual. Los reportes por repartidor usan
  `conductor_id_original`, que no depende de eso.
- **Otro teléfono con la sesión abierta** se cierra al cambiar de modo (ver arriba).
