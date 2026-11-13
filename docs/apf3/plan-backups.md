# Plan de backups y restauración

> **Propuesta, sin aplicar.** Responde a la observación del docente del APF2: no hay backups ni
> rollback de datos (riesgo R11 de `docs/apf2/6-despliegue.md`). Contiene supuestos marcados como
> **por verificar**.

## 1. Situación hoy

| Dato | Dónde vive | Copia |
|---|---|---|
| Base (Postgres 17) | Volumen `postgres-data` de Railway | **Ninguna** |
| Fotos y documentos de identidad | Volumen `backend-uploads` (`/app/uploads`) | **Ninguna** |
| Código | GitHub | Sí |
| Esquema | `backend/src/schema/` (se reconstruye con `ci_base.sh` / `replay_schema.sh`) | Sí, pero **sin datos** |

El esquema se reconstruye, los datos no. Perder el volumen es perder pedidos, cobros,
reembolsos y documentos de repartidores.

## 2. Por qué Railway no los deja activar

**Confirmado por el equipo: es el plan.** Los backups de volumen de Railway solo están en el plan
Pro; el proyecto corre en **Hobby**. (La documentación pública describe la función sin mencionar
el plan; la restricción la confirma la consola.) El "Not Authorized" de la API que figura en
`docs/01-despliegue.md` §1.6 era esto, no un rol.

Subir a Pro es una opción, pero **no resolvería el problema por sí sola**:

- Los backups se guardan en el mismo proyecto y entorno; solo se restauran ahí.
- "Wiping a volume deletes all backups": borrar el volumen borra también las copias.
- Los manuales se limitan al 50 % de la capacidad del volumen.

Por eso la copia que de verdad protege es una **externa a Railway**, y esa se puede hacer en Hobby.
El plan se diseña sin depender de Pro; Pro queda como refuerzo opcional (sección 4).

## 3. Estrategia en dos capas

### Capa 1: backups del volumen de Railway (**no disponible en Hobby**)

Solo si algún día se sube a Pro: diario y semanal en `postgres-data` y `backend-uploads`. Sirve
para volver rápido a un punto reciente, pero no es la defensa principal. Hasta entonces, el
respaldo es la capa 2.

### Capa 2: copia lógica fuera de Railway (funciona en Hobby)

Un `pg_dump` nocturno, cifrado y guardado en un proveedor distinto de Railway.

```
Railway (proyecto Mandaditos)                       Fuera de Railway
┌────────────────────────────┐                  ┌──────────────────────────┐
│ Servicio "backup" (cron)   │  pg_dump -Fc     │ Bucket S3-compatible     │
│  - cliente Postgres 17     │ ───────────────► │ (Cloudflare R2 o         │
│  - age (cifrado)           │  cifrado con age │  Backblaze B2)           │
│  - aws cli / rclone        │                  │ Versionado + retención   │
│ Red privada → Postgres     │                  └──────────────────────────┘
└────────────────────────────┘
```

Decisiones y por qué:

- **Servicio cron aparte dentro de Railway.** Postgres solo es accesible por la red privada; no
  se abre un proxy TCP público (regla del proyecto). Un servicio en el mismo proyecto llega por
  `postgres.railway.internal` sin exponer nada. Se programa con el *Cron Schedule* de Railway.
- **`pg_dump` 17, mismo formato que el restore ya probado** (`infra/postgres/README.md`):
  `pg_dump "$DATABASE_URL" --schema=public --no-owner --no-privileges -Fc`.
- **Cifrado antes de subir** (`age` con clave pública; la privada se guarda fuera de Railway y
  del bucket). La base contiene teléfonos, correos y referencias a documentos de identidad.
- **Proveedor distinto.** Cloudflare R2 (sin costo de salida, ya usan Cloudflare para DNS) o
  Backblaze B2. Es lo que cubre el caso "se pierde el proyecto de Railway".
- **Aviso si falla.** Al terminar, el job hace `curl` a un monitor tipo healthchecks.io. Si no
  llega el ping en 26 h, avisa por correo. Un backup que falla en silencio es peor que no tenerlo.

### Fotos y documentos (`backend-uploads`)

Un volumen se monta en un solo servicio, así que el servicio de backup **no puede leer**
`/app/uploads`. Opciones:

| Opción | Costo | Comentario |
|---|---|---|
| A. Backups de volumen de Railway (capa 1) | Bajo | **No disponible en Hobby** |
| B. Barrido en el backend que sube lo nuevo al bucket cifrado | Medio (código nuevo) | Copia fuera de Railway. Mismo patrón que `attachmentSweep` |
| C. Mover las subidas a un bucket (Railway Buckets o R2) | Alto | Elimina el volumen. Cambio de arquitectura, fuera de este plan |

**Recomendación (Hobby):** la opción B es la única que protege los documentos hoy. **Implementada** en `backend/src/services/uploadsBackup.ts`:

- Cada 6 h cifra con `age` los archivos nuevos de `/app/uploads` y los sube a `uploads/<nombre>.age` del mismo bucket.
- Lo que desaparece del volumen **no se borra de la copia: se mueve a `uploads-eliminados/`**, y una regla de ciclo de vida de ese prefijo lo borra a los **30 días**. Así un borrado accidental se puede deshacer durante ese plazo y una cuenta eliminada desaparece de la copia en un plazo dicho.
- **Freno:** si el volumen tiene menos de la mitad de lo respaldado, no se mueve nada (un volumen vacío no se lleva la copia detrás).
- Requisito en el bucket: regla de ciclo de vida para `uploads-eliminados/` a 30 días. Sin ella el plazo de la política de privacidad no se cumple.
- Se probó con 1 200 archivos contra un servidor S3 simulado (paginación, subida, copia y borrado) y en Node 22 con el código compilado.

### Regla 3-2-1 aplicada

| Copia | Qué es | Dónde | Medio | Fuera de sitio |
|---|---|---|---|---|
| 1 | Datos vivos | Volumen `postgres-data` (Railway) | Disco de bloque | No |
| 2 | Dump cifrado nocturno | Bucket R2 o B2 | Almacenamiento de objetos | **Sí** |
| 3 | Descarga semanal del dump cifrado | Disco del equipo (PC del dueño o disco externo) | Disco local | **Sí** |

3 copias (contando el original), 2+ tipos de medio, 1+ fuera de sitio. La copia 3 no cuesta nada,
no depende del plan de Railway y sirve a la vez de simulacro: el equipo la restaura en el Docker
local (`mandaditos-pg-local`). Si el cliente exige proveedores separados, se sube también el dump
a un segundo bucket (3-2-1-1). Condiciones para que cuente: todo cifrado, simulacro mensual, alerta
si falla el dump, y la clave privada de `age` guardada en dos lugares distintos al bucket.

## 4. Objetivos y retención

| Indicador | Meta | Cómo se logra |
|---|---|---|
| **RPO** (datos que se pueden perder) | 24 h | Dump nocturno |
| **RTO** (tiempo para volver a operar) | 1 h | Runbook probado (sección 6) |
| Retención | 7 diarios, 4 semanales, 3 mensuales | Regla de ciclo de vida del bucket |

Si el RPO de 24 h es mucho (hay pagos de comercio), se sube a un dump cada 6 h; la base es chica y
el costo casi no cambia.

## 5. Plan de implementación

| Paso | Qué | Quién | Esfuerzo |
|---|---|---|---|
| 1 | ~~Verificar la causa~~ Confirmado: Hobby no incluye backups | — | — |
| 2 | Decidir si Pro se justifica más adelante (no bloquea nada de este plan) | Dueño | Decisión |
| 3 | Rutina semanal: bajar el dump cifrado a un disco del equipo y restaurarlo en local | Equipo | 30 min/semana |
| 4 | Crear bucket (R2/B2), usuario de solo escritura y regla de retención | Equipo | 30 min |
| 5 | Generar par de claves `age`; guardar la privada en gestor de contraseñas | Dueño | 10 min |
| 6 | Servicio `backup` (Dockerfile con cliente 17 + age + aws cli, script, cron) en `infra/backup/` | Equipo | 2-3 h |
| 7 | Monitor de ejecución con alerta por correo | Equipo | 20 min |
| 8 | **Simulacro de restauración** y registro como evidencia | Equipo | 1 h |
| 9 | (Etapa 2) Copia de `uploads` hacia el bucket | Equipo | 3-4 h |

## 6. Restauración (runbook)

**Pérdida de datos o corrupción, base accesible:**

1. Avisar y detener escrituras (poner el backend en mantenimiento o detener el servicio).
2. Bajar el último dump del bucket y descifrarlo con la clave privada de `age`.
3. Restaurar **primero en local** y verificar conteos: `docker run` con la imagen
   `mandaditos-postgres-cron:17` (procedimiento de `infra/postgres/README.md`: crear esquema
   `extensions` con `uuid-ossp` antes del `pg_restore`).
4. Restaurar a producción (proxy TCP temporal, con el dueño de acuerdo; se borra al terminar).
5. Recrear los jobs de `pg_cron` (el esquema `cron` no entra en el dump).
6. Reiniciar el backend y comprobar `GET /health` y un login de prueba.

**Se perdió el volumen completo:** crear el volumen, restaurar desde el backup de Railway si existe
o desde el bucket, y seguir desde el paso 3.

**Antes de una migración riesgosa:** `pg_dump` manual (backup "Backup now" + dump). `npm run migrate`
ya corre como pre-deploy y aborta si falla, pero no deshace lo que ya aplicó.

## 7. Cómo medir que funciona

- Registro de cada ejecución (fecha, tamaño, resultado) en el monitor.
- **Simulacro mensual**: restaurar el dump más reciente en la base local y comparar conteos por
  tabla con producción. Un backup que no se probó no cuenta como backup.
- Evidencia para el informe: captura del bucket con los dumps, salida del simulacro, tiempo real
  de restauración (para validar el RTO).

## 8. Costos estimados (por verificar con precios vigentes)

| Concepto | Orden de magnitud |
|---|---|
| Backups de volumen en Railway | Centavos de dólar al mes (incrementales, base chica) |
| Servicio cron en Railway | Centavos (corre minutos por día) |
| Bucket R2 / B2 | Dentro de la capa gratuita con la base actual |
| Subir a Pro (opcional, solo para la capa 1) | Única partida que cambia el presupuesto; no es necesaria para cumplir 3-2-1 |

## 9. Lo que este plan no cubre

- Alta disponibilidad / réplica en vivo (otro nivel de costo; ver Gestión de capacidad).
- Recuperación a un punto exacto en el tiempo (PITR): requiere archivado de WAL, innecesario para el volumen actual.
- Respaldo de secretos (`JWT_SECRET`, `PAYMENT_TOKEN_KEY`): **perder `PAYMENT_TOKEN_KEY` deja
  ilegibles los tokens de Mercado Pago** (pendiente ya anotado en AGENTS.md). Va en el gestor de
  contraseñas del dueño, no en el bucket.
