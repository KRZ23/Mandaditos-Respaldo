# Ciclo 43 — Sanciones con plazo

## Por qué

Al revisar los frenos existentes aparecieron tres huecos, y los tres tenían la
misma forma: **una espera sin final**.

### 1. El repartidor que abandona no pagaba nada

El ciclo 38 le puso freno al cliente que crea y cancela en cadena —cooldown
escalonado de 0/10/60/1440 minutos— y se olvidó del otro lado. `abandonos` se
contaba, se guardaba y se pintaba en el panel, pero **no disparaba nada nunca**.

Lo único que tocaba a un repartidor que aceptaba y soltaba en bucle era
`bidLimiter`, con 30 ofertas por minuto, que está para que no reviente el
servidor y no para frenar a una persona.

La asimetría no tenía justificación. Las dos conductas dejan a alguien
esperando, y la del repartidor hace más daño: cancelar un mandado antes de que
salga no le cuesta nada a nadie, mientras que abandonarlo a medias deja a un
cliente esperando con su encargo en la moto de otro, y le suma al mandado uno de
los tres `released_count` que tiene antes de morir solo.

### 2. La única suspensión posible era la perpetua

El ciclo 39 dejó `account_status = 'SUSPENDED'` sin ninguna forma de decir hasta
cuándo. La única salida era que un admin entrara y apretara "restaurar".

Eso no es una escala, es un interruptor. Y cuando el único castigo disponible es
desproporcionado, lo que pasa en la práctica es que **las faltas leves se quedan
sin sancionar**: nadie echa a un repartidor de por vida por contestar mal en el
chat, así que no se hace nada y la conducta sigue.

### 3. La bandeja de documentos no avisaba a nadie

`PENDING_REVIEW` bloquea al repartidor hasta que alguien mire sus papeles, y no
había nada que le recordara a nadie que hay papeles que mirar. Si el panel no se
abre en un fin de semana, la persona queda bloqueada sin explicación y sin que
el bloqueo sea decisión de nadie. Un panel al que hay que acordarse de entrar no
vigila nada.

Hoy no molesta porque `DRIVER_REQUIRES_REVIEW` está apagada. El día que se
encienda en producción, sí.

## Decisiones

### D1 — Los escalones del repartidor son más altos que los del cliente

`[0, 15, 60, 240]` minutos frente a `[0, 10, 60, 1440]` del cliente, con dos
principios heredados:

- **La primera es gratis.** Un percance al día es la vida real: se pincha una
  llanta, se cae la moto, aparece una urgencia. Castigar desde la primera trata
  igual al que tuvo mala suerte que al que abusa, y el primero es muchísimo más
  común.
- **El techo coincide con la ventana de conteo (24 h).** Cuando el castigo
  máximo vence, los abandonos que lo produjeron ya salieron de la ventana. No se
  puede acumular hasta el infinito, que es lo que convierte un cooldown en una
  expulsión encubierta.

Cuatro horas es duro con siete repartidores, pero se recupera dentro del mismo
día.

### D2 — Desaparecer cuesta el doble que avisar

| Motivo | Qué pasó | Peso |
|---|---|---|
| `DRIVER_PERCANCE` | Lo soltó él: eligió motivo, escribió qué pasó. El cliente se enteró en el acto. | 1 |
| `DRIVER_INACTIVO` | Se lo quitó el barrido: dejó de reportar o no llegó nunca. El mandado estuvo muerto hasta 12 min. | 2 |
| `ADMIN` | Se lo quitó el equipo. | 0 |

**Si pesaran igual, avisar del percance sería la opción tonta** — saldría más
barato desaparecer, que es exactamente la conducta que no queremos.

Un solo `DRIVER_INACTIVO` pesa 2 y cae directo en el escalón de 15 minutos:
desaparecer una vez ya cuesta, aunque sea la primera.

`ADMIN` no cuenta porque la decisión fue de una persona y su sanción va aparte.
Cobrárselo también acá sería castigarlo dos veces por lo mismo.

### D3 — Tres tramos de suspensión, y la perpetua hay que elegirla

| Tramo | Duración | Para qué |
|---|---|---|
| `LEVE` | 24 h | Mal trato en el chat, una foto fuera de lugar |
| `GRAVE` | 7 días | Reincidencia, o incidente con el encargo sin pérdida |
| `INDEFINIDA` | — | Robo, agresión, documentos falsos |

El campo **no tiene valor por defecto** ni en el servidor ni en la app: la pena
más dura no puede ser lo que sale de omitir un campo. El botón de confirmar no
se habilita hasta que se elige tramo.

### D4 — El vencimiento se comprueba en dos sitios, no solo en el barrido

`checkSession` mira `suspended_until <= now()` además del barrido de cada
minuto. Si el proceso estuvo caído, el barrido puede llevar horas sin pasar, y
**que alguien siga bloqueado después de cumplir su plazo porque un temporizador
no corrió sería convertir un fallo nuestro en una sanción suya.**

El login además limpia la fila en el momento, porque ahí hay una persona delante
de la pantalla intentando entrar. El refresh no escribe: corre en cada
renovación y no es sitio para eso.

### D5 — Al sancionado se le dice cuánto, nunca por qué

El texto que escribe el admin es una nota interna —"reincidente, ver reclamo de
tal cliente"— y no está redactado para que lo lea el sancionado. Lo que sí se le
dice es hasta cuándo, que es lo único accionable.

### D6 — El admin recibe push

Hasta este ciclo las push iban siempre a alguien concreto: al cliente de este
mandado, al repartidor de aquella entrega. El panel no recibía nada.

`notifyAdmins()` busca por rol en vez de recibir ids, porque quién es admin
cambia sin que el código se entere. Los admins suspendidos quedan fuera.

Cuatro avisos:

| Cuándo | Por qué |
|---|---|
| Documento nuevo en la bandeja | Que no dependa de acordarse de entrar |
| Bandeja atrasada (>24 h) | Máximo uno cada 6 h; uno por minuto se silencia el primer día |
| Abandonos en cadena | El cooldown ya frena; esto es para que alguien **mire** |
| Suspensión cumplida | Para no sorprenderse de ver operando a quien sancionó |

## Lo que se arregló de paso

**`writeLimiter` nunca estuvo montado.** Estaba exportado desde que se creó y
ningún router lo usaba: los 120 por minuto que decía su documentación no se
aplicaban en ningún sitio. Ahora se monta en `index.ts` sobre los métodos que
escriben. Cuenta **por IP** —corre antes de cualquier `requireAuth`, así que
`req.user` no existe todavía—, y por eso el tope subió a 240: en Paita compartir
salida móvil es normal y un límite pensado para una persona se agotaría entre
siete.

**El registro compartía contador con el login.** 10 intentos cada 15 min por IP
entre los dos rompía las dos mitades: quien se equivocaba de contraseña seis
veces se quedaba sin poder crearse la cuenta, y varios usuarios tras el mismo
NAT se gastaban la ventana entre todos. Ahora `registerLimiter` va a 5 por hora
—crear cuentas es raro y caro de deshacer— y el login se queda con su ventana
corta —equivocarse al entrar es común y no deja nada detrás.

## Esquema

`36_sanciones_temporales.sql`:

- `users.suspended_until TIMESTAMPTZ` — `NULL` con la cuenta suspendida
  significa indefinida.
- CHECK `users_suspension_coherente` — una cuenta activa no puede conservar
  fecha de fin. Sin esto, olvidar limpiarla al restaurar dejaría usuarios
  "activos y suspendidos a la vez" sin forma de saber cuál dato es el bueno.
- `sanction_log` — cada vez que un freno **automático** rechaza a alguien. Las
  que decide una persona siguen en `admin_audit`. Se escribe cuando el freno
  rebota, no cuando se calcula: lo que hay que poder reconstruir es el efecto,
  no la aritmética, y recalcularlo después daría otro número porque la ventana
  de 24 h se mueve sola.
- `v_abandonos_por_repartidor` — la definición del conteo con peso, en un solo
  sitio. El backend y el panel tienen que dar el mismo número, y dos consultas
  que deben coincidir terminan no coincidiendo.

⚠ `order_audit.created_at` es `timestamp` **sin zona**. Todas las comparaciones
llevan `AT TIME ZONE 'UTC'`; sin eso, el cast implícito usa la zona de la sesión
y en Perú (UTC-5) la ventana se corre cinco horas. Es el mismo fallo que ya
costó arreglar en el cooldown del cliente del ciclo 38.

## Verificación

`scripts/verificar-ciclo-43.sh` — 20 comprobaciones. La parte de base va en
`BEGIN`/`ROLLBACK`; la de HTTP usa cuentas bajo `@v43.test` que borra
`verificar-ciclo-43-limpiar.sh`.

`scripts/probar-barrido-43.ts` — el barrido de punta a punta contra la base
real: restaura una suspensión cumplida, avisa de la bandeja, reporta abandonos
en cadena, y comprueba que **ninguno de los tres avisos se repite** en su
ventana.

Un fallo encontrado por la verificación y no por el typecheck: los pesos entraban
al `sum()` como parámetros sin tipo inferido —el `CASE` no se lo daba— y Postgres
respondía `function sum(text) does not exist`, en tiempo de ejecución y solo en
el camino que se supone que frena a alguien. Se arregló con `::int` explícito.

## Pendiente

- Encender `DRIVER_REQUIRES_REVIEW=true` en producción; el aviso de bandeja
  atrasada no sirve de nada mientras nadie pase por revisión.
- Los rate limits siguen en memoria del proceso. Con varias instancias, cada una
  contaría por su lado — incluido el `ultimoAvisoDocumentos` de este ciclo, que
  haría que cada nodo avisara por su cuenta.
