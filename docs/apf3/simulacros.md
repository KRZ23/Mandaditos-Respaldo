# Registro de simulacros de restauración

Cada fila es una restauración real de un dump bajado de R2, en una base vacía local. Un backup que
nunca se restauró no cuenta como backup: este registro es la prueba de que sí. Se llena en el
simulacro mensual (recordatorio automático en GitHub, ver `.github/workflows/recordatorios-backup.yml`).

| Fecha | Dump | Suma SHA-256 | Restauración | Tablas | Última migración | FK válidas | users / orders / merchants / payments | Quién |
|---|---|---|---:|---:|---|---|---|---|
| 2026-11-04 | `mandaditos_20261104T130459Z.dump.age` | Correcta | 3,4 s | 80 | `86_login_google.sql` | 114 de 114 | 23 / 0 / 2 / 0 | Equipo |

Después de cada simulacro se borran la base de prueba y el dump descargado: contienen datos reales.
