# Backups, rollback e integración continua

> Informe técnico del APF3 sobre una observación concreta del APF2: **el sistema no tenía backups
> ni un rollback de datos**. Cubre lo que se hizo, cómo se verificó y lo que queda abierto. Todo lo
> que figura como hecho se ejecutó el **2026-11-04** y se midió en el sistema real.

## 1. Observación recibida y respuesta

| # | Observación (APF2) | Acción aplicada | Estado |
|---|---|---|---|
| 1 | No hay backups de la base de datos | Backup nocturno cifrado, fuera de Railway (Cloudflare R2), con retención y aviso si falla | **Resuelto** y probado en producción |
| 2 | No hay rollback de datos | Procedimiento de restauración escrito (`restaurar.sh`) y **simulacro con el dump real de producción bajado de R2**: suma de control correcta, restauración en 3,4 s, 114 de 114 claves foráneas válidas | **Resuelto** (sección 7.1) |
| 3 | No hay verificación automática antes de unir cambios | Pipeline de integración continua en GitHub Actions | **Resuelto**, en verde en GitHub |
| 4 | Fotos y documentos de identidad (`/app/uploads`) sin copia | Copia cifrada hacia R2 cada 6 h, con plazo de 30 días para lo que se borra (sección 3.2) | **Resuelto** y probado en producción |
| 5 | Una copia que nadie descarga ni restaura no protege | Recordatorios automáticos semanal y mensual en GitHub, y registro de simulacros (sección 3.1) | **Resuelto**; el recordatorio queda activo al unir su PR |

| | Antes | Después |
|---|---|---|
| Copias de la base | 0 | 3 (viva, R2 nocturna, disco del equipo) |
| Copias de fotos y documentos | 0 | 2 (volumen y R2 cifrada, cada 6 h) |
| Si se pierde el volumen de Railway | Se pierde todo | Se restaura desde R2 (base: RPO 24 h; archivos: RPO 6 h) |
| Verificación de un cambio | Manual | Automática en cada PR: tipos, base reconstruida y 104 pruebas |

## 2. Por qué no bastaba activar los backups de Railway

El proyecto corre en el plan **Hobby** de Railway, y los backups de volumen están en el plan Pro.
Aun con Pro, no alcanzarían solos:

- Se guardan en el mismo proyecto y entorno, y solo se restauran ahí.
- Borrar el volumen borra también sus backups.
- Un backup en el mismo proveedor no cubre perder el proyecto o la cuenta.

Por eso la protección real es una copia **fuera de Railway**, y esa se puede hacer en Hobby.

## 3. Estrategia 3-2-1

| Copia | Qué es | Dónde | Medio | Fuera de sitio |
|---|---|---|---|---|
| 1 | Datos vivos | Volumen `postgres-data` (Railway) | Disco de bloque | No |
| 2 | Dump cifrado nocturno | Bucket R2 de Cloudflare | Almacenamiento de objetos | Sí |
| 3 | Descarga semanal del dump | Disco del equipo | Disco local | Sí |

Tres copias contando el original, dos o más tipos de medio, una o más fuera de sitio.

```
Railway (proyecto Mandaditos)                      Fuera de Railway
┌───────────────────────────┐   pg_dump 17      ┌──────────────────────────┐
│ Servicio backup-db (cron) │ ─ cifrado (age) ► │ Bucket R2                │
│ 03:00 Lima (08:00 UTC)    │                   │  diario/   (7 días)      │
│ Red privada → Postgres    │                   │  semanal/  (30 días)     │
└───────────────────────────┘                   │  mensual/  (90 días)     │
        │ ping de éxito o fallo                 └──────────────────────────┘
        ▼
  healthchecks.io → correo si no llega en 26 h
```

**Objetivos:** RPO 24 h para la base (el dump es nocturno), RPO 6 h para los archivos subidos, y
RTO 1 h (el tiempo de restauración se midió en el simulacro; el resto son pasos humanos).

### 3.1 Cuándo corre cada cosa

| Qué | Cuándo | Cómo se dispara |
|---|---|---|
| Dump de la base (`diario/`) | Todos los días, **03:00 Lima** (08:00 UTC) | Cron de Railway en `backup-db` |
| Copia semanal (`semanal/`) | **Domingos**, en la misma corrida (el día se decide en UTC) | Mismo script |
| Copia mensual (`mensual/`) | **Día 1 de cada mes**, en la misma corrida | Mismo script |
| Copia de archivos (`uploads/`) | **Cada 6 horas**, sin hora fija, y 60 s después de cada arranque del backend | Temporizador en el backend |
| Restauración de emergencia | **Nunca automática.** Solo a mano, si se pierde o corrompe algo | Procedimiento de la sección 7 |
| Bajar el dump al disco del equipo (copia 3) | **Lunes 09:00 Lima**, recordatorio semanal | Issue automático en GitHub |
| Simulacro de restauración | **Día 1 de cada mes, 09:00 Lima**, recordatorio mensual | Issue automático en GitHub |

El cron de Railway puede tardar unos 2 minutos en arrancar. Las 6 horas de la copia de archivos
cuentan desde el arranque del backend: cada despliegue reinicia el reloj.

**Por qué recordatorios.** Una restauración no se programa: pisaría datos vivos. Y la copia 3 del
3-2-1 solo existe si alguien baja el dump. El workflow `.github/workflows/recordatorios-backup.yml`
abre un issue asignado al dueño (le llega por correo) con la lista de pasos, y si el del periodo
anterior sigue abierto, comenta en vez de duplicar. El resultado de cada simulacro se anota en
`docs/apf3/simulacros.md`.

### Decisiones de diseño

- **Servicio cron propio** dentro del proyecto, que llega a la base por la **red privada**. No se
  abre ningún proxy TCP público a producción.
- **`pg_dump` 17**, mismo formato mayor que el servidor (un dump 18 no lo lee un servidor 17).
- **Cifrado con `age` antes de salir de Railway.** La base contiene correos, teléfonos y
  referencias a documentos de identidad. Con la clave pública se cifra; solo quien tiene la
  privada descifra, y esa **no está en Railway, ni en el bucket, ni en el repositorio**.
- **Se verifica lo subido:** el script compara el tamaño del objeto en R2 con el local antes de
  declarar éxito. Un dump menor a 1 KB se rechaza.
- **Si falla, avisa.** Un backup que falla en silencio es peor que no tenerlo.
- **La retención la hace el bucket** con reglas de ciclo de vida por prefijo, no el script.

### 3.2 Copia cifrada de los archivos subidos

`/app/uploads` (volumen `backend-uploads`) guarda fotos de perfil, fotos de encargos, capturas de
pago y **documentos de identidad de repartidores**. En Hobby no tiene backups de volumen, así que lo
resuelve el propio backend (`backend/src/services/uploadsBackup.ts`):

```
/app/uploads  ──(age, clave pública)──►  R2: uploads/<nombre>.age            (lo que hay hoy)
      │ el archivo desaparece del volumen
      └──────────────────────────────────►  R2: uploads-eliminados/<nombre>.age
                                             regla del bucket: borrar a los 30 días
```

- **Solo se sube lo que falta.** Los nombres son aleatorios e inmutables (`avatar_<32 hex>`,
  `doc_<32 hex>`), así que el nombre es la identidad y no hace falta comparar contenido.
- **Cifrado antes de salir del servidor**, con la misma clave pública que el dump de la base.
- **Lo que se borra no se borra de la copia: se aparta.** Se mueve a `uploads-eliminados/` y una
  regla de ciclo de vida lo elimina a los 30 días. Dos efectos con un solo mecanismo y sin guardar
  estado: un borrado accidental se puede deshacer durante 30 días, y una cuenta eliminada
  desaparece de la copia en un plazo dicho. El reloj de los 30 días arranca al moverlo, porque
  copiar crea un objeto nuevo.
- **Freno de seguridad.** Si el volumen tiene menos de la mitad de lo ya respaldado, no se mueve
  nada: lo más probable es un volumen vacío o roto, y mover entonces sería llevarse la copia detrás.
- **Sin configuración, no corre y no estorba.** Sin las variables de R2 y la clave, la copia queda
  desactivada y el servidor arranca igual.
- **Política de privacidad.** Ahora declara las copias: hasta **90 días** la base (el dump mensual)
  y **30 días** los archivos borrados. Los plazos viven en `config/legal` y la página los importa,
  así que no pueden quedar desfasados sin que se note.

![Figura 7. Reglas de ciclo de vida del bucket: `diario` 7 días, `semanal` 30, `mensual` 90 y `uploads-eliminados` 30. Todas habilitadas.](img/07-reglas-ciclo-de-vida.png)

## 4. Integración continua (GitHub Actions)

`.github/workflows/ci.yml` corre en cada Pull Request hacia `main` y en cada push a `main`.

| Paso | Qué comprueba |
|---|---|
| `tsc --noEmit` | El backend compila sin errores de tipos |
| `ci_base.sh` | Reconstruye la base desde cero aplicando los **85 archivos** de `backend/src/schema/` sobre un Postgres 17 vacío |
| `npm run test:ci` | Ejecuta las pruebas del backend contra esa base |

Resultados:

- **En local:** 85 archivos de schema aplicados sin fallos; **96 de 96 pruebas**, 0 saltadas, 13 s.
- **En GitHub:** PR #39, check "Backend (tipos, base y pruebas)" en **verde, 1 min 12 s**
  (ejecución `41834061681`).
- **Con la copia de archivos** (PR #41) la suite pasó a **104 pruebas** y el CI siguió en verde
  (1 min 13 s, ejecución `41840259036`).

El paso de la base es el que más valor da: prueba que los archivos de `src/schema/` son de verdad
la fuente de verdad. Railway ya aplica las migraciones al desplegar (`npm run migrate` como
pre-deploy); el CI evita que un cambio roto llegue hasta ahí.

**El check es obligatorio para `main`** (protección de rama con el status check
"Backend (tipos, base y pruebas)"). Un cambio que no lo pasa no se puede unir. Se dejó sin forzar
a administradores, para que el dueño pueda saltárselo en una emergencia; no se exigen revisiones de
otra persona ni se permiten force-push ni borrar la rama.

![Figura 5. Checks del Pull Request #39: el CI y el despliegue del servicio de backup, ambos en verde.](img/05-ci-verde.png)

## 5. Qué se implementó

| Pieza | Archivo |
|---|---|
| Pipeline de CI | `.github/workflows/ci.yml` |
| Base de pruebas para CI | `backend/scripts/ci_base.sh` |
| Imagen del servicio de backup | `infra/backup/Dockerfile` |
| Dump, cifrado, subida y verificación | `infra/backup/backup.sh` |
| Restauración | `infra/backup/restaurar.sh` |
| Copia cifrada de archivos subidos | `backend/src/services/uploadsBackup.ts` |
| Pruebas de esa copia | `backend/test/uploadsBackup.test.ts` |
| Recordatorios semanal y mensual | `.github/workflows/recordatorios-backup.yml` y `.github/recordatorios/` |
| Registro de simulacros | `docs/apf3/simulacros.md` |
| Plan completo | `docs/apf3/plan-backups.md` |

Configuración en producción (Railway): servicio `backup-db`, origen `main`, directorio
`/infra/backup`, cron `0 8 * * *`, sin reintentos automáticos ante fallo. Las credenciales de R2,
la clave pública de `age`, la URL de aviso y la referencia a la base están como variables del
servicio; ningún secreto está en el repositorio. El servicio `backend` recibe las mismas variables de
R2 **por referencia** a `backup-db` (`${{backup-db.R2_…}}`), sin copiar ningún secreto.

## 6. Pruebas y defectos encontrados

### 6.1 Prueba en local (antes de tocar producción)

Dump de la base local, cifrado con `age`, descifrado y restaurado en una base vacía. Conteos:

| Tabla | Original | Restaurada |
|---|---:|---:|
| `users` | 22 | 22 |
| `orders` | 26 | 26 |
| `merchants` | 13 | 13 |
| `payments` | 19 | 19 |
| Tablas en `public` | 80 | 80 |

### 6.2 Corrida real en producción

| Hora (UTC) | Resultado |
|---|---|
| 12:45 | Dump correcto (370 610 bytes). **Falló la subida**: `AccessDenied` |
| 12:53 | Dump correcto. **Falló la subida**: `AccessDenied` (bucket ya corregido) |
| **13:05** | **Éxito.** Dump de 370 610 bytes subido y verificado en R2. Todo el proceso: 5 s |

Log de la corrida exitosa:

```
Starting Container
dump cifrado: mandaditos_20261104T130459Z.dump.age (370610 bytes)
OK: mandaditos_20261104T130459Z.dump.age
```

### 6.3 Registro de defectos

| ID | Defecto | Causa | Corrección |
|---|---|---|---|
| B-01 | Redeployar un servicio cron no lo ejecuta | Railway espera a la hora programada | Se programó el cron unos minutos adelante para forzar la primera corrida y se devolvió a `0 8 * * *` |
| B-02 | La subida fallaba con `AccessDenied`; el bucket tenía un valor raro | La variable `R2_BUCKET` contenía el token de la API de Cloudflare en vez del nombre del bucket | Se corrigió a `backupsmandaditos`. **El token quedó escrito en un log de Railway: debe rotarse** |
| B-03 | `AccessDenied` al escribir con el bucket ya correcto | El token de R2 se creó sin permiso de escritura (la prueba de listado pasaba, la de escritura no) | Se corrigieron los permisos a "Lectura y escritura de objetos"; la prueba de escritura pasó y la siguiente corrida real salió bien |
| B-04 | `restaurar.sh` fallaba con `schema "public" already exists` | El dump trae `CREATE SCHEMA public` y la base destino ya lo tiene | Se filtra esa entrada del índice del dump antes de restaurar |
| B-05 | `restaurar.sh` imprimía la URL de destino con la contraseña | `echo` de la variable | Se quitó; ahora solo imprime `restaurado` |
| B-06 | Dos corridas fallidas **no avisaron** a healthchecks (solo se ven eventos `Started`, ningún `Fail`) | El aviso de fallo usaba `trap … ERR`, que en bash **no se dispara cuando falla un comando dentro de una función** (la subida a R2 lo es). Se comprobó con una prueba aislada | El aviso final ahora va en `trap … EXIT` con el código de salida (`/0` éxito, `/N` fallo). Prueba local con un servidor de ping simulado: con la subida rota llegan `/start` y `/1` |

Lección de B-06: el mecanismo de alerta también hay que probarlo **con una falla real**. Un aviso
que nunca se vio fallar no está probado, y aquí era justo el que debía avisar.

Lección de B-02 y B-03: las credenciales se probaron **antes** con una prueba de escritura
independiente (`aws s3 cp` de un archivo de prueba) y no solo con un listado. Una lectura que
funciona no prueba que la escritura también.

### 6.4 Copia de archivos: pruebas y primera pasada en producción

| Prueba | Resultado |
|---|---|
| 8 pruebas unitarias nuevas: cifrado descifrable (también con la CLI `age`), idempotencia, apartar borrados, freno, errores parciales, nombres raros y subcarpetas | 8 de 8; suite completa 104 de 104 |
| 1 200 archivos contra un servidor S3 simulado (listado paginado, subida, copia, borrado) | 1.ª pasada sube 1 200; 2.ª sube 0; al borrar 5 del volumen, 1 195 vivos y 5 apartados |
| Código compilado cargado en **Node 22.23** (`age-encryption` es solo ESM y el backend compila a CommonJS) | Cifra y descifra bien |
| **Primera pasada real en producción**, 13:54:50 UTC | `[Uploads] copia: 3 en el volumen, 3 subido(s), 0 apartado(s)`, sin errores |

`age-encryption` se carga de forma perezosa dentro de la copia: si un runtime no pudiera cargarlo,
falla la copia con su mensaje y no el arranque del servidor.

## 7. Plan de rollback y restauración

### Código (backend y panel)

1. `git revert` del merge del cambio y Pull Request a `main`. Railway despliega la versión
   revertida con el mismo healthcheck (2-5 min).
2. Atajo: Railway → Deployments → Rollback, solo si el despliegue anterior figura con
   `canRollback: true`.
3. Verificar: `GET /health` y un login de prueba.

### Esquema de la base

Cada migración se escribe con su reverso. `npm run migrate` corre como pre-deploy: si una
migración falla, el despliegue se aborta y sigue la versión anterior. No deshace lo que ya aplicó,
por eso antes de una migración riesgosa conviene tener un dump reciente.

### Datos (lo que antes no existía)

1. Detener escrituras (poner el backend en mantenimiento).
2. Bajar el último dump de `diario/` del bucket y descifrarlo con la clave privada de `age`.
3. **Restaurar primero en local** y comprobar los conteos por tabla.
4. Restaurar en producción con el dueño de acuerdo (proxy TCP temporal que se borra al terminar).
5. Recrear los jobs de `pg_cron`: el esquema `cron` no entra en el dump.
6. Reiniciar el backend y comprobar `GET /health` y un login.

Si se pierde el volumen completo: crear uno nuevo y seguir desde el paso 2.

### Archivos subidos

1. Listar `uploads/` en el bucket y bajar los objetos necesarios.
2. Descifrar cada uno: `age -d -i clave-privada.txt <nombre>.age > <nombre>`.
3. Copiarlos al volumen `backend-uploads` con su nombre original (sin el sufijo `.age`).
4. Un archivo borrado por error se recupera de `uploads-eliminados/` durante 30 días, igual.

Con el volumen nuevo y vacío, el freno de seguridad impide que la copia se vacíe sola: no mueve nada
hasta que haya al menos la mitad de lo respaldado.

Comando de restauración (el destino es siempre una base **de prueba** salvo decisión del dueño):

```bash
infra/backup/restaurar.sh <archivo.dump.age> <clave-privada.txt> <DATABASE_URL destino>
```

### 7.1 Simulacro con el dump real (2026-11-04)

Se bajó de R2 el archivo `diario/mandaditos_20261104T130459Z.dump.age` producido por la corrida de
producción y se restauró en una base vacía del Postgres local, descifrándolo con la clave privada.

```
suma de control
  esperado: 9042c98b1ee4f33946ee378e00bd342ff722c7858d020289a1f7e1dbf6e048d7
  real    : 9042c98b1ee4f33946ee378e00bd342ff722c7858d020289a1f7e1dbf6e048d7
  SUMA OK

restauración (descifrar + pg_restore)
  restaurado
  tiempo de restauración: 3445 ms

conteos del dump de producción restaurado
  users             : 23
  orders            : 0
  merchants         : 2
  payments          : 0
  deliveries        : 0
  merchant_charges  : 0
  schema_migrations : 85
  tablas public     : 80
  última migración  : 86_login_google.sql
  claves foráneas   : 114 validadas de 114
```

| Comprobación | Resultado |
|---|---|
| El archivo bajado es el que se subió (SHA-256) | Correcto |
| El dump se descifra solo con la clave privada | Correcto |
| Restauración sobre base vacía, sin errores | Correcto, 3,4 s |
| Las 80 tablas del esquema `public` | Presentes |
| Migraciones registradas hasta la última (86) | Presentes |
| Integridad referencial | 114 de 114 claves foráneas válidas |

El simulacro prueba que **el backup sirve**: se puede bajar, descifrar y restaurar completo. Los
conteos son los de producción en ese instante (23 usuarios y 2 comercios; todavía sin pedidos
guardados), no de la copia local de pruebas, que es una foto más vieja.

**Sobre el RTO:** el tiempo medido (3,4 s) es solo el de la restauración. El RTO real incluye los
pasos humanos (avisar, bajar el archivo, aprobar, reiniciar el backend), que no se midieron; con el
procedimiento escrito se estima por debajo de la meta de 1 h. Al terminar se borraron la base de
prueba y los archivos temporales, porque contenían datos reales.

## 8. Riesgos y pendientes

| Pendiente | Riesgo | Responsable |
|---|---|---|
| **Rotar el token de R2** (su valor quedó en un log de Railway por B-02) y actualizar las dos variables | Medio: el token solo tiene acceso al bucket de backups, pero el valor está expuesto | Dueño |
| **Recordatorios de backup**: el PR que los agrega debe unirse para que queden activos | Medio | Dueño |
| **Restauración de archivos con el procedimiento escrito**: el simulacro de archivos (bajar y descifrar uno) está en el recordatorio mensual pero aún no se hizo | Medio | Equipo |
| Decidir si el cambio de política obliga a una nueva aceptación (`TERMS_VERSION` no se subió) | Bajo | Dueño |
| **Guardar la clave privada de `age`** en el gestor de contraseñas y en una segunda ubicación, fuera del repositorio | **Alto**: sin ella los backups no se pueden descifrar | Dueño |
| Bajar el dump al disco del equipo cada semana (copia 3): ahora lo recuerda un issue automático | Medio | Equipo |
| Respaldo de secretos (`PAYMENT_TOKEN_KEY`): perderla deja ilegibles los tokens de Mercado Pago | Alto | Dueño |
| Subir a plan Pro (opcional): agrega backups de volumen como una capa más | Bajo | Decisión del dueño |

## 9. Evidencias

![Figura 1. Bucket R2 `backupsmandaditos`, prefijo `diario/`: el dump cifrado de 370,61 KB y su suma de verificación (65 B), del 04-nov-2026 a las 08:0x (hora de Lima).](img/01-bucket-r2.png)

El acceso público del bucket figura como **Deshabilitado**.

![Figura 2. healthchecks.io: eventos `Started` de las corridas y el `OK` de la corrida exitosa (4 s). El estado pasó de `new` a `up`. La URL de ping está oculta a propósito.](img/02-healthchecks.png)

En esta captura solo aparecen eventos `Started` para las dos corridas fallidas y ningún `Fail`: es la evidencia del defecto B-06, ya corregido.

![Figura 3. Railway: servicio `backup-db` junto a `backend` y `Postgres`. "Last run succeeded" y "Next in 18 hours"; las 7 variables del servicio, con valores ocultos.](img/03-railway-variables.png)

![Figura 4. Build del servicio desde `main` (despliegue `d7495e5e`) usando `infra/backup/Dockerfile`.](img/04-build-desde-main.png)

![Figura 6. Railway, servicio Postgres, pestaña Backups: crear backups y programarlos exige el plan Pro ("Upgrade to Pro to create new backups, set up automated schedules, or enable point-in-time recovery").](img/06-railway-backups-pro.png)

La Figura 5 está en la sección 4 y la Figura 7 en la sección 3.2.

El simulacro de restauración (sección 7.1) está documentado con la salida real de los comandos.
