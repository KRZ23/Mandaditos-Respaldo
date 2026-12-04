# Simulacro de restauración cronometrado (RTO medido). Corre como servicio
# TEMPORAL de Railway: baja el último dump de R2, lo restaura en un Postgres que
# vive solo dentro de este contenedor, mide cada paso y termina. Al acabar se
# borra el servicio: el dump y la clave no quedan en ningún equipo personal
# (observación O-01 del APF3).
FROM postgres:17-alpine
RUN apk add --no-cache bash age aws-cli coreutils bc
COPY simulacro.sh /usr/local/bin/simulacro.sh
RUN chmod +x /usr/local/bin/simulacro.sh
ENTRYPOINT []
CMD ["bash", "/usr/local/bin/simulacro.sh"]
