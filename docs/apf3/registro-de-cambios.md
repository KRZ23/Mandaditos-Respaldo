# Registro de cambios (RFC) de producción

Gestión del cambio, APF3. Cada cambio que llega a `main` queda con su registro: qué cambia, riesgo,
cómo se probó, cómo se vuelve atrás y qué evidencia deja. Los datos son los del Pull Request real;
las fechas están en UTC.

> **Estos cuatro registros son retroactivos.** Los cambios del 2026-11-04 se hicieron y se unieron
> antes de escribir su RFC. Se documentan después, con los datos reales del PR, y sirven de modelo
> para los siguientes, que sí se escriben **antes** de unir. A partir del PR #43 la plantilla va en
> la descripción del Pull Request.

## Cómo se clasifica

| Tipo | Cuándo | Aprobación | Ejemplo |
|---|---|---|---|
| Estándar | Bajo riesgo, procedimiento conocido, no toca dinero, datos personales ni autenticación | El CI en verde | Documentación, recordatorios |
| Normal | Cambia comportamiento, esquema o configuración | CI en verde y revisión del dueño | Copia de archivos, CI |
| Emergencia | Restaura el servicio o cierra una vulnerabilidad | El dueño; RFC dentro de las 24 h | Corregir un backup que no avisa |

**Riesgo = probabilidad × impacto**, de 1 a 5 cada uno. 1-4 bajo, 5-9 medio, 10-14 alto, 15-25 crítico.

## Plantilla

```
RFC-AAAA-NNN  <título>
Tipo:            estándar | normal | emergencia
Servicio:        API | base | app | pagos | infraestructura | documentos
Qué cambia:
Qué no cambia:
Riesgo:          probabilidad (1-5) × impacto (1-5) = puntaje
Plan de prueba:
Plan de rollback:  (cómo, y cuánto tarda)
Aprobación:
Evidencia:       PR, ejecución del CI, captura o medición
Resultado:
Revisión posterior: fecha y acciones
```

## RFC-2026-001 · CI y backup de la base (PR #39)

| Campo | |
|---|---|
| Tipo | Normal |
| Servicio | Infraestructura (CI, backups) |
| Qué cambia | Workflow de GitHub Actions (`tsc`, base reconstruida desde `src/schema/`, pruebas) y un servicio cron que hace `pg_dump` cifrado hacia R2 |
| Qué no cambia | El código de la API ni el esquema de la base |
| Riesgo | 2 × 3 = **6 (medio)**: el servicio nuevo lee la base de producción, pero solo en lectura |
| Prueba | En local: dump, cifrado, restauración y conteos idénticos; 96 de 96 pruebas. En producción: corrida real con el log `OK` |
| Rollback | Pausar o borrar el servicio `backup-db` (1 min); `git revert` del merge para quitar el workflow (2-5 min). Ninguno toca datos |
| Aprobación | CI en verde y revisión del dueño |
| Evidencia | PR #39 (`d2ab66f`), creado 12:59 y unido 13:08; ejecución `41834061681` en verde, 1 min 12 s |
| Resultado | Éxito. Dos corridas fallaron antes por permisos del token de R2 (B-02, B-03); la tercera subió el dump |
| Revisión posterior | Se encontró que el aviso de fallo no funcionaba (B-06); se corrigió en RFC-2026-002 |

## RFC-2026-002 · Aviso de fallo del backup (PR #40)

| Campo | |
|---|---|
| Tipo | **Emergencia leve** (corrige un control que no funcionaba) |
| Servicio | Infraestructura |
| Qué cambia | `infra/backup/backup.sh`: el aviso de fallo pasa de `trap … ERR` a `trap … EXIT` con el código de salida |
| Qué no cambia | Lo que respalda, el cifrado y el destino |
| Riesgo | 2 × 2 = **4 (bajo)** |
| Prueba | Servidor de ping simulado: con la subida rota llegan `/start` y `/1`. Prueba aislada del comportamiento de bash |
| Rollback | `git revert` del merge (2-5 min); `backup-db` reconstruye desde `main` |
| Evidencia | PR #40 (`7eb246c`), creado 13:27 y unido 13:50; el CI quedó en verde |
| Resultado | Éxito |
| Revisión posterior | Probar el aviso con una falla real es parte del simulacro mensual |

## RFC-2026-003 · Copia cifrada de archivos subidos (PR #41)

| Campo | |
|---|---|
| Tipo | **Normal, riesgo alto** (toca datos personales: documentos de identidad) |
| Servicio | API, infraestructura, documentos |
| Qué cambia | `services/uploadsBackup.ts` cifra con `age` los archivos de `/app/uploads` y los sube a R2 cada 6 h; lo borrado se aparta 30 días. La política de privacidad declara las copias |
| Qué no cambia | Cómo se suben, sirven o borran los archivos |
| Riesgo | 3 × 4 = **12 (alto)**: un fallo podría vaciar la copia, o saturar el arranque del backend |
| Mitigaciones | Freno de seguridad (no mueve nada con menos de la mitad de lo respaldado); sin variables de R2 queda apagado; módulo ESM cargado de forma perezosa |
| Prueba | 8 pruebas nuevas (104 de 104); 1 200 archivos contra un S3 simulado; código compilado en Node 22.23 |
| Rollback | Quitar las variables `R2_*` del backend (apaga la copia, 1 min) o `git revert` (2-5 min). No toca archivos |
| Aprobación | CI en verde, revisión del dueño y condición previa: regla de ciclo de vida de `uploads-eliminados/` creada en R2 |
| Evidencia | PR #41 (`a146dab`), creado 13:40 y unido 13:51; ejecución `41840259036` en verde; primera pasada real `3 en el volumen, 3 subido(s), 0 apartado(s)` a las 13:54:50 |
| Resultado | Éxito |
| Revisión posterior | Primera pasada con muchos archivos y simulacro de restauración de un archivo (recordatorio mensual) |

## RFC-2026-004 · Recordatorios y documentación (PR #42)

| Campo | |
|---|---|
| Tipo | Estándar |
| Servicio | Documentos, infraestructura |
| Qué cambia | Workflow que abre un issue semanal y uno mensual; informe del APF3; registro de simulacros |
| Qué no cambia | Nada que corra en producción |
| Riesgo | 1 × 2 = **2 (bajo)** |
| Prueba | El YAML del workflow se valida; el PDF se revisó página por página |
| Rollback | `git revert` (2-5 min) |
| Evidencia | PR #42 (`8359476`), creado 13:57 y unido 14:05; ejecución `41842809033` en verde |
| Resultado | Éxito |
| Revisión posterior | Lanzar el workflow una vez a mano para confirmar el correo |

## Métricas de estos cuatro cambios

| Métrica | Valor | Cómo se calculó |
|---|---:|---|
| Cambios registrados | 4 | PR #39 a #42 |
| Con CI en verde antes de unir | 4 de 4 | Ejecuciones de Actions |
| Tiempo desde crear el PR hasta unirlo | 9, 23, 11 y 8 min (mediana 10) | `createdAt` y `mergedAt` |
| Cambios que requirieron corrección posterior | 1 de 4 (25 %) | RFC-001 → RFC-002 |
| Rollbacks ejecutados | 0 | — |
| Despliegues fallidos | 0 | Railway |

Un cambio de cuatro necesitó corrección posterior, y se detectó antes de que importara: el aviso de
fallo estaba roto, pero el backup nunca falló de noche. Es el único dato de tasa de fallo del cambio
que se puede sostener con evidencia; no se extrapola a un sprint.
