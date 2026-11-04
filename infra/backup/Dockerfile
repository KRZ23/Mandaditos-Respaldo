# Servicio de backup: pg_dump de la base de producción, cifrado con age y subido
# a Cloudflare R2. Corre como cron de Railway: hace su trabajo y TERMINA.
#
# Cliente 17 igual que el servidor (un dump 18 no lo lee un 17). Imagen base
# oficial de Postgres solo por el cliente; el servidor no se arranca.
FROM postgres:17-alpine
RUN apk add --no-cache bash age aws-cli curl
COPY backup.sh /usr/local/bin/backup.sh
RUN chmod +x /usr/local/bin/backup.sh
# La imagen base arranca un servidor Postgres: se anula.
ENTRYPOINT []
CMD ["bash", "/usr/local/bin/backup.sh"]
