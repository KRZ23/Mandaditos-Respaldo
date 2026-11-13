Un backup que nadie restauró no cuenta como backup. Una vez al mes, restaurar de verdad.

## Simulacro (base)

- [ ] Bajar el último dump de `diario/` (mismos comandos del recordatorio semanal, con `diario/`).
- [ ] Verificar la suma de control.
- [ ] Restaurar en una base **vacía local** con `infra/backup/restaurar.sh <archivo.dump.age> <clave-privada.txt> <DATABASE_URL local>`.
- [ ] Comparar: tablas en `public` (80 al 04-nov), última migración, claves foráneas válidas, y conteos de `users`, `orders`, `merchants`, `payments`.
- [ ] Medir el tiempo de la restauración.
- [ ] **Borrar la base de prueba y el dump descargado** (tienen datos reales).
- [ ] Anotar el resultado en `docs/apf3/simulacros.md`.

## Simulacro (archivos)

- [ ] Bajar un archivo de `uploads/` del bucket, descifrarlo con `age -d -i clave.txt` y comprobar que abre.

## Revisión

- [ ] Las cuatro reglas de ciclo de vida del bucket siguen habilitadas (`diario` 7 d, `semanal` 30 d, `mensual` 90 d, `uploads-eliminados` 30 d).
- [ ] En Railway, el log del backend muestra `[Uploads] copia:` sin `FRENADO` ni errores.
- [ ] El token de R2 no vence pronto.

Cuando termines, cierra este issue.
