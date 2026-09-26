# Ciclo 67 — Política de privacidad y caducidad del rastro

## Contexto

[`66-borrado-cuenta.md`](66-borrado-cuenta.md) cerró uno de los dos bloqueantes de Play. El otro
que queda del lado del código es la **política de privacidad**: sin una URL pública con ella, el
envío se queda trabado en la consola —no rechazado, que es peor, porque no avisa hasta que se
intenta publicar—. `46-antes-de-publicar.md` ya lo tenía anotado como A3.

> **Corrección (ciclo 71).** Lo que sigue partía de un error: el rastro **sí** caducaba.
> `fn_purgar_gps_history(30)` existe desde el ciclo 37, programado en `pg_cron` a las 03:30 UTC, y
> `30_purga_gps_history.sql` hasta argumenta por qué va en la base y no en un `setInterval` de
> Node. El barrido que este ciclo agregó lo duplicaba **y lo contradecía**: la base borraba a los
> 30 días y la política prometía 90, así que se guardaba un tercio de lo prometido. El barrido se
> eliminó y las páginas dicen 30, que es lo que de verdad ocurre.

Escribirla obligó a mirar algo que parecía incómodo: **el rastro de ubicación de los repartidores
no caducaba nunca** —lo que, como se vio después, era falso—. Con suficientes puntos de `driver_gps_history` se sabe dónde vive alguien, a qué hora
sale y por dónde anda el fin de semana. "Lo guardamos para siempre" es exactamente lo que un
revisor marca cuando la app declara ubicación precisa, y tampoco se podía defender: nadie
necesita el recorrido de hace dos años.

Así que la política no se escribió sola; primero hubo que hacer verdad lo que iba a decir.

## Alcance

| Componente | Qué se hace |
|---|---|
| ~~Backend — retención~~ | **Revertido en el ciclo 71**: ya lo hacía `pg_cron` a los 30 días desde el ciclo 37 |
| Backend — vistas | Armazón común de las páginas legales |
| Backend — política | `GET /privacidad`, escrita contra lo que el código hace |
| Mobile | Enlace a la política desde el perfil de cliente y de repartidor |
| Entorno | `SUPPORT_EMAIL` documentado en `.env.example` |

## 1. El rastro caduca

```ts
export const DIAS_DE_RASTRO = 90
```

Noventa días cubren con margen lo que puede necesitarse: un reclamo del Libro se responde en 15
días hábiles, y una investigación por un encargo perdido o un accidente ocurre en las semanas
siguientes, no meses después.

`driver_gps_track` **no** se toca: es una fila por repartidor con su última posición, no un
historial. Se sobrescribe sola y desaparece con la cuenta.

El barrido sigue el patrón de los otros seis (`startGpsRetentionSweep`, una pasada al arrancar
por si el proceso estuvo caído, `timer.unref()`).

## 2. La política dice lo que el código hace

`src/views/privacidad.ts` no es una plantilla rellenada: cada dato que nombra existe en una
tabla, y cada plazo que promete lo cumple un barrido o una ley.

La constante del plazo **se importa** de `gpsRetentionSweep`:

```ts
import { DIAS_DE_RASTRO } from '../services/gpsRetentionSweep'
```

Si alguien cambia el número allá, la página cambia sola. Prometer un plazo y guardar otro es peor
que no decir nada.

Puntos que la política afirma y que el código sostiene:

| Afirmación | Dónde vive |
|---|---|
| El chat va cifrado de punta a punta y el servidor no puede leerlo | `order_messages.ciphertext`, ciclo 41 |
| Los datos de la tarjeta nunca llegan a nuestros servidores | `payments` guarda `provider_payment_id`, no el PAN |
| Las fotos y documentos no se sirven desde una carpeta pública | `express.static` retirado en el ciclo 28 |
| Las contraseñas se guardan con bcrypt | `auth.ts` |
| La ubicación solo se recoge de repartidores con turno activo | `POST /gps/online` |
| Los reclamos se conservan dos años | D.S. 011-2011-PCM, ciclo 33 |

También nombra explícitamente los **datos de terceros** —el nombre, teléfono y dirección de quien
recibe el encargo, que nunca aceptó nada—, que `33-legal-peru.md` dejó marcado como pregunta
abierta. La política dice que se usan solo para esa entrega y que quien los escribe confirma
tener permiso. **Eso es lo mínimo defendible, no la respuesta**: sigue pendiente lo que diga el
abogado.

> **Esta política no está revisada por un abogado.** Describe con precisión lo que el sistema
> hace. El encuadre legal —base de licitud, derechos ARCO, cómo se articula con la Ley 29733 y su
> reglamento— tiene que revisarlo alguien con título antes de publicarla.

## 3. Armazón común

`src/views/legalLayout.ts` sostiene las dos páginas públicas: mismos estilos, misma cabecera con
el nombre de la empresa, y un pie que enlaza una con la otra. Un revisor que llega a cualquiera
de las dos encuentra la otra a un clic.

HTML a mano, sin motor de plantillas: son páginas que tienen que seguir funcionando dentro de dos
años sin que nadie las mire.

## 4. En la app

"Política de privacidad" va bajo "Eliminar mi cuenta", en el perfil del cliente y del repartidor.
Abre la **misma URL pública** que se declara en Play Console, así que las dos nunca se
desincronizan.

## Verificación

| Caso | Resultado |
|---|---|
| `GET /privacidad` | 200 `text/html`, identifica al proveedor (`LEGAL_NAME` + RUC, ciclo 74), los 90 días, Culqi, Ley 29733 y el D.S. 011-2011-PCM |
| `GET /borrar-cuenta` tras el refactor | 200, y con enlace cruzado a `/privacidad` |
| `POST /borrar-cuenta` | sigue registrando la solicitud |
| Punto de GPS de hace 100 días | `purgarRastroVencido()` lo borra; quedan 0 |

## Lo que sigue faltando antes de publicar

1. **Desplegar** y poner las dos URLs reales en Play Console (política y borrado de cuenta), más
   el formulario de *Seguridad de los datos* declarando ubicación precisa, fotos, teléfono y
   datos de pago.
2. **Revisión legal** de la política y de los T&C que `33-legal-peru.md` detalla — los del
   cliente todavía no existen.
3. Definir el **plazo concreto** de conservación de los registros contables. Hoy la política dice
   "el que exige la normativa"; conviene un número.
4. `SUPPORT_EMAIL` apuntando a una casilla que alguien mire de verdad.
