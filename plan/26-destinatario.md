# Ciclo 26 — ¿El mandado es para ti o para otra persona?

**Depende de:** Ciclo 23 (detalles de la solicitud, `recipient_phone`), Ciclo 15 (contacto y PII)

> **ESTADO: IMPLEMENTADO** (fases 1–4). D5 y D6 resueltas con las propuestas de §6.
>
> Migraciones 22 y 23 aplicadas. El trigger se verificó con un pedido de prueba dentro de una
> transacción con `ROLLBACK`: `es_para_tercero` llega al hecho junto con la categoría y la modalidad.

## Qué hay hoy

Nada explícito. Lo más cerca es `recipient_phone` (ciclo 23): un campo opcional, sin nombre, del que
solo se puede **inferir** que el mandado es para otro si el cliente se molestó en llenarlo. Y esa
inferencia es frágil: hay quien pone su propio número, y hay quien manda un encargo a su madre sin
apuntar ningún teléfono.

Consecuencias de que el sistema no lo sepa:

- El repartidor llega y **no sabe por quién preguntar**. Con suerte tiene un número al que llamar.
- `ContactCard` asume que el cliente es quien recibe: le ofrece llamarlo como si estuviera en la
  puerta.
- Las notificaciones dicen "Tu pedido fue entregado" a alguien que no estaba ahí.
- No hay forma de medir cuántos mandados son regalos o envíos a terceros, que es información de
  producto de primer orden.

---

## 1. Base de datos — `22_destinatario.sql`

```sql
ALTER TABLE orders
    ADD COLUMN recipient_type VARCHAR(10) NOT NULL DEFAULT 'SELF'
        CHECK (recipient_type IN ('SELF', 'OTHER')),
    ADD COLUMN recipient_name VARCHAR(100);
```

- `DEFAULT 'SELF'`: los pedidos que ya existen se leen como lo que se venía asumiendo. No se
  reinterpretan hacia atrás aunque tengan `recipient_phone` — poner `'OTHER'` a esos sería inventar
  una intención que el cliente nunca declaró.
- Enum y no booleano, por el mismo motivo que `delivery_mode`: se lee solo en las consultas y admite
  un tercer caso (`'BUSINESS'`, recepción en un local) sin migrar de tipo.
- `recipient_name` es **PII de un tercero**, igual que `recipient_phone`: mismo tratamiento en
  `mapOrder`.

## 2. Backend

- `config/errandDetails.ts`: `RECIPIENT_TYPES` y `DEFAULT_RECIPIENT_TYPE`, espejado en el móvil (R4).
- `POST /orders`, Zod:
  ```ts
  recipientType: z.enum(RECIPIENT_TYPES).default('SELF'),
  recipientName: z.string().max(100).optional(),
  ```
  Con `recipientType: 'OTHER'`, **`recipientName` pasa a ser obligatorio** — 400 si falta. Sin nombre,
  el repartidor no tiene por quién preguntar, que es justo el problema que este ciclo resuelve.
- `mapOrder`: `recipientType` va siempre (no identifica a nadie y le dice al repartidor qué esperar);
  `recipientName` solo con `canSeeContacts`, como el teléfono.
- `AvailableOrderEvent` (R4, los dos archivos): gana `recipientType`, **sin** el nombre.
- Textos de las notificaciones: `statusMessages` en `PUT /orders/:id/delivery-status` pasa a depender
  del pedido. Con `'OTHER'`: "Tu encargo fue entregado a María". La push al cliente en `DELIVERED` ya
  existe (`orders.ts:415`), solo cambia el texto.

## 3. Móvil — cliente

`ErrandExtrasSheet` se reordena. Hoy los dos teléfonos aparecen sueltos sin explicar por qué son dos.

```
Lugar de entrega
  [dirección]
  ┌──────────────┬────────────────────┐
  │   Para mí    │  Para otra persona │
  └──────────────┴────────────────────┘
  ── solo con "Para otra persona": ──
  Nombre de quien recibe   [__________]  ← obligatorio
  Teléfono de quien recibe [__________]
```

- Con **"Para mí"** los dos campos se ocultan y no se manda ninguno: el destinatario es el cliente y
  su teléfono ya está en `users.phone`. Guardar una copia sería duplicar PII que ya existe.
- El segmentado arranca en "Para mí", que es el caso mayoritario: quien no toca nada pide igual de
  rápido que antes.
- La fila resumen de `ErrandDetailsSheet` lo incluye: "A la puerta · Documentos · Para María".

## 4. Móvil — repartidor

Es quien más gana:

- **`OrderCard`**: chip "Para otra persona" cuando aplica. Cambia cómo se prepara — no es lo mismo
  entregar a quien pidió que a un tercero que quizá no espera nada.
- **`ActiveDeliveryScreen`**: el bloque de la entrega pasa de un botón genérico "Quien recibe" a
  **"Entregar a: María"** con su teléfono al lado. Es la información operativa del último metro.
- **`ContactCard`** necesita una aclaración: el chat y la llamada de esa tarjeta son **con el
  cliente**, no con el destinatario — el destinatario no tiene la app. Hoy eso se sobreentiende
  porque suelen ser la misma persona; en cuanto dejan de serlo, hay que decirlo.

## 5. Data Warehouse — `23_dw_destinatario.sql`

```sql
ALTER TABLE fact_pedidos ADD COLUMN es_para_tercero BOOLEAN DEFAULT false;
```

Atributo degenerado, como `modalidad_entrega`: son dos valores y una dimensión solo agregaría un
JOIN. Se carga en `fn_sincronizar_pedido()` — **partiendo de la versión de `21_dw_categorias.sql`**,
que es la vigente.

Alimenta la pregunta de producto: qué proporción de mandados son envíos a terceros, y si se cancelan
o tardan distinto.

---

## 6. Decisiones

- **D1 — Bandera explícita, no inferida de `recipient_phone`.** Inferir falla en los dos sentidos y
  deja al repartidor adivinando.
- **D2 — Con "otra persona", el nombre es obligatorio.** Es lo que hace útil el ciclo entero.
- **D3 — ~~Con "para mí" no se copia el teléfono del cliente al pedido~~. REVERTIDA.**
  El razonamiento original era evitar PII duplicada: el número ya está en `users.phone` y una copia
  puede quedar desincronizada. En la práctica salió peor: con "para mí" el campo quedaba **vacío**,
  y había que escribir a mano el propio número que la app ya conoce. Redundante para quien pide, y
  con riesgo de que el repartidor se quede sin ningún teléfono al que llamar.
  **Ahora se rellena con el número registrado y queda editable** — el de la cuenta no siempre es el
  bueno para ese encargo (el del trabajo, el de casa, el de quien está esperando).
  La desincronización sigue siendo real, pero es lo correcto: el pedido guarda el teléfono que valía
  **en ese momento**, no el que la cuenta tenga meses después.
  El campo sigue al tipo en los dos sentidos: al pasar a **"otra persona" se vacía**. Heredar ahí el
  número propio es peor que no tener nada — se manda sin querer y el repartidor llama al remitente
  creyendo que habla con quien recibe.
  Quien escribe el campo es `ErrandExtrasSheet`, no el store: es quien conoce el número de la cuenta,
  y hacerlo en los dos sitios provocaba un parpadeo (el store limpiaba, la hoja reponía un tick
  después).
- **D4 — `recipient_type` viaja en la lista de disponibles; `recipient_name` no.** Saber que es para
  un tercero ayuda a decidir si acepta; el nombre no, y es PII de alguien que no usa la app.

### Resueltas

- **D5 — El teléfono del destinatario también es obligatorio con "otra persona".** Un mandado a un
  tercero sin forma de contactarlo es un mandado que probablemente falla en la puerta. Lo valida el
  servidor con un `superRefine` y la app avisa antes de mandarlo, diciendo en qué hoja está lo que
  falta.
- **D6 — La máquina de estados no se toca en este ciclo.** El cliente sigue siendo quien confirma;
  ya recibe la push al marcarse `DELIVERED`, y ahora esa push nombra a quien recibió el encargo. El
  hueco de verdad se cierra con la prueba de entrega por foto (fase 7 del ciclo 19).

---

## 7. Fases

| # | Qué | Cierra con |
|---|---|---|
| 1 | Migración 22, config compartida, Zod con la validación condicional, `mapOrder`, contrato de socket (R4), textos de push | typecheck backend + migración aplicada |
| 2 | `ErrandExtrasSheet` reordenada, borrador, fila resumen | typecheck mobile |
| 3 | `OrderCard`, `ActiveDeliveryScreen`, aclaración en `ContactCard` | typecheck mobile |
| 4 | Migración 23 + `fn_sincronizar_pedido()` | migración aplicada y verificada |

## 8. Lo que este cambio deja al descubierto

Que el cliente sea siempre quien confirma la entrega **ya es frágil hoy**; este ciclo solo lo hace
visible. Un mandado a un tercero puede quedarse en `DELIVERED` para siempre si el cliente nunca abre
la app.

Medido en la base antes de escribir esto: de 8 pedidos vivos, **ninguno está en `DELIVERED`** (3
`ASSIGNED`, 2 `PENDING_ASSIGNMENT`, 2 `CANCELLED` anteriores al ciclo 18, 1 `COMPLETED_CONFIRMED`).
El hueco todavía no se ha materializado, pero tampoco hay volumen suficiente para descartarlo — con
un solo pedido completado en toda la base, la muestra no dice nada. Volver a medirlo cuando haya uso
real, antes de dar D6 por buena.
