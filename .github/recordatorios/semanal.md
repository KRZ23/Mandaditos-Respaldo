Copia 3 del 3-2-1: el dump cifrado tiene que vivir también en un disco del equipo, fuera de Railway y de R2.

## Hacer

- [ ] Mirar [healthchecks.io](https://healthchecks.io): el check `backup-mandaditos` debe estar en verde y con corridas de esta semana.
- [ ] Bajar el último dump y su suma de control (en una terminal normal, en dos pasos):

```bash
read -rs "AK?Access Key ID: "; echo; read -rs "SK?Secret Access Key: "; echo
```
```bash
mkdir -p ~/respaldos-mandaditos && docker run --rm -v ~/respaldos-mandaditos:/out -e AWS_ACCESS_KEY_ID="$AK" -e AWS_SECRET_ACCESS_KEY="$SK" -e AWS_DEFAULT_REGION=auto --entrypoint aws mandaditos-backup:test s3 sync s3://backupsmandaditos/semanal/ /out/ --endpoint-url https://569fc0297a93ba439399caee21794fbb.r2.cloudflarestorage.com && echo "DESCARGA OK"; unset AK SK
```

- [ ] Comprobar la suma: `cd ~/respaldos-mandaditos && for f in *.dump.age; do [ "$(cat $f.sha256)" = "$(sha256sum $f | cut -d' ' -f1)" ] && echo "OK $f" || echo "MAL $f"; done`
- [ ] Comprobar que la clave privada de `age` sigue guardada en el gestor de contraseñas y en la segunda ubicación.

Cuando termines, cierra este issue.
