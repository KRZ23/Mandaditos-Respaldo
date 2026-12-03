# Grafana de Mandaditos (APF3, O-02): fuente de datos, tablero y alertas ya
# cargados, para que local y Railway muestren lo mismo sin configurar a mano.
FROM grafana/grafana-oss:11.4.0
COPY provisioning /etc/grafana/provisioning
COPY dashboards /etc/grafana/dashboards
ENV GF_AUTH_ANONYMOUS_ENABLED=false \
    GF_USERS_ALLOW_SIGN_UP=false \
    GF_ANALYTICS_REPORTING_ENABLED=false \
    GF_ANALYTICS_CHECK_FOR_UPDATES=false \
    GF_DATE_FORMATS_DEFAULT_TIMEZONE=America/Lima
