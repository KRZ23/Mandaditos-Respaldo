# Ciclo 66 — Borrado de cuenta

## Contexto

Google Play exige, desde que una app permite crear cuentas, **dos** caminos para borrarlas: uno
dentro de la app y una URL pública donde pedirlo sin tenerla instalada. Sin los dos, las
actualizaciones se rechazan y la app puede salir de la tienda. Era el bloqueante más grande de
[`65-login-google.md`](65-login-google.md), y es independiente del login con Google: hace falta
igual.

## El borrado no es un DELETE

`users` la referencian 29 claves foráneas y casi todas son `NO ACTION` a propósito: pedidos,
entregas, reembolsos, reclamos y la auditoría del panel son registros contables y legales. Un
`DELETE FROM users` revienta contra esas claves, y forzar `CASCADE` borraría la contabilidad.

Así que se separa lo que el usuario llama "mi cuenta" en dos cosas:

| Se borra de verdad | Se conserva |
|---|---|
| Nombre, correo, teléfono, foto | Pedidos, cobros y reembolsos ya ocurridos |
| Documentos (DNI, licencia, SOAT) y sus archivos | Reclamos del Libro de Reclamaciones |
| Historial de ubicaciones (`driver_gps_track` e `_history`) | Sanciones y auditoría del panel |
| Sesiones: `refresh_tokens`, `push_tokens`, `password_resets` | |

La fila de `users` sobrevive como **lápida** para que esos registros sigan apuntando a algo. Sin
nombre y sin correo no identifica a nadie.

## Alcance

| Componente | Qué se hace |
|---|---|
| Esquema | `users.deleted_at` y tabla `account_deletion_requests` |
| Backend — app | `GET /users/me/deletion` y `DELETE /users/me` |
| Backend — web | `GET`/`POST /borrar-cuenta`, una página HTML sin sesión |
| Backend — panel | Bandeja de solicitudes y su resolución, auditada |
| Backend — sesiones | `checkSession` y el login rechazan una cuenta borrada |
| Mobile | "Eliminar mi cuenta" en el perfil de cliente y de repartidor |

## 1. La lápida — `66_borrado_cuenta.sql`

```sql
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
```

El `UPDATE` que la escribe:

```sql
SET email = 'borrado_' || id::text || '@cuenta.invalid',
    first_name = 'Cuenta', last_name = 'eliminada',
    phone = NULL, photo_file_name = NULL, public_key = NULL, vehicle_plate = NULL,
    password_hash = '!', token_version = token_version + 1, deleted_at = now()
```

- El correo se **sustituye** en vez de vaciarse porque la columna es `UNIQUE NOT NULL`: dos
  cuentas borradas chocarían. `.invalid` es el dominio que el RFC 2606 reserva para esto — no
  existe ni puede existir, así que nadie recibe un correo ahí por accidente.
- `token_version + 1` invalida en el acto cualquier JWT vivo. Es la misma revocación que usa el
  cambio de contraseña, y por eso el borrado no necesita lista negra.
- El correo original queda libre: quien se arrepiente puede registrarse de nuevo con él. La
  cuenta es otra.

Todo va en una transacción. Los **archivos** —la foto y los documentos— se borran del disco
**después** de que la transacción cierre bien: al revés, un rollback dejaría una cuenta viva sin
sus archivos.

## 2. Cuándo no se puede

No es burocracia: cada caso es algo que quedaría a medias.

| Bloqueo | Por qué |
|---|---|
| `pedido_en_curso` | Alguien está esperando en la puerta |
| `entrega_en_curso` | El encargo está en la calle, en su moto |
| `reembolso_pendiente` | Es plata nuestra que le debemos, y después no sabríamos a quién mandarla |
| `reclamo_abierto` | Tiene un plazo legal de respuesta |
| `es_comercio` | Un comercio tiene obligaciones abiertas y la cuenta suele ser de varias personas |
| `es_admin` | Esa cuenta no es una persona ejerciendo un derecho, es el acceso al panel |

`GET /users/me/deletion` existe aparte del `DELETE` para que la pantalla avise **antes** de que
la persona se decida; el `DELETE` lo vuelve a comprobar por su cuenta, porque entre que abrió la
pantalla y confirmó pudo aceptar un pedido.

## 3. La vía sin la app

`GET /borrar-cuenta` sirve una página HTML escrita a mano —sin motor de plantillas, sin
dependencias— que nombra a la app y a la empresa, explica qué se borra y qué no, y tiene un
formulario con el correo.

**La web no borra nada.** Deja una fila en `account_deletion_requests` y el panel la resuelve.
Ejecutar el borrado con solo escribir un correo sería regalarle a cualquiera la cuenta ajena; lo
que Play exige es poder **pedirlo**, y eso es lo que hace. La respuesta es la misma exista o no
la cuenta: decir "ese correo no está registrado" convertiría el formulario en una forma de
averiguar quién usa la app.

`POST /admin/account-deletions/:id/resolve` cierra el circuito: el admin confirma por su cuenta
que quien escribió es el dueño, y con `execute: true` corre el mismo servicio que la app. Queda
en `admin_audit` con la acción `USER_DELETED` y el correo en el `snapshot` — la lápida ya no dice
de quién era, así que esa fila es lo único que queda para atender un "¿por qué desapareció mi
cuenta?".

## 4. En la app

"Eliminar mi cuenta" va debajo de "Cerrar sesión", **en gris y no en rojo**: el rojo ya lo tiene
la salida, y dos botones rojos pegados es la forma de que alguien toque el que no era.

Dos confirmaciones. La primera explica qué se borra y qué se conserva —nadie debería enterarse
después de que sus pedidos siguen en la contabilidad—; la segunda, porque esto no se deshace.
Al terminar, `logout()` antes de avisar: el token ya no vale y cualquier pantalla montada
empezaría a recibir 401.

## Verificación

Contra el backend real:

| Caso | Resultado |
|---|---|
| `GET /borrar-cuenta` | 200 `text/html`, identifica al proveedor (`LEGAL_NAME` + RUC, ciclo 74) |
| `POST` con correo válido / inválido | página de recibido / 400 |
| Cliente con pedido en curso | `canDelete: false`, `pedido_en_curso` |
| Cuenta recién creada | `canDelete: true` |
| `DELETE /users/me` | fila anonimizada, `deleted_at` puesta, avatar borrado del disco |
| Token anterior al borrado | 401 |
| Login de la cuenta borrada | 401 |
| `refresh_tokens` / `push_tokens` | 0 / 0 |
| Registrarse de nuevo con ese correo | 201 |
| Bandeja del panel sin ser admin | 403 |
| Resolver con correo inexistente | `NOT_FOUND` |
| Resolver una ya resuelta | 409 |
| Resolver con cuenta real | `DELETED`, login 401, fila en `admin_audit` |

En el emulador: el bloqueo sale como "Todavía no" con el motivo; la cadena de dos confirmaciones
borra la cuenta, cierra sesión y deja la pantalla de login con el aviso "Cuenta eliminada".

## Lo que falta antes de publicar

1. **Desplegar** el backend y poner la URL real —`https://.../borrar-cuenta`— en Play Console,
   en el formulario de *Seguridad de los datos*.
2. ~~**Política de privacidad** viva y enlazada, que diga qué se conserva y por cuánto tiempo.~~
   Hecha en [`67-privacidad-y-retencion.md`](67-privacidad-y-retencion.md); falta la revisión legal.
3. Definir el **plazo de conservación** de los registros contables. Hoy es "para siempre";
   la política debería decir un número. (El rastro de ubicación ya caduca a los 90 días.)
4. `SUPPORT_EMAIL` en el entorno: la página cae a `soporte@mandaditos.pe` si no está.
