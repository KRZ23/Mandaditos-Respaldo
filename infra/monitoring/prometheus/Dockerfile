# Prometheus de Mandaditos (APF3, O-02). La misma imagen corre en local
# (docker compose) y en Railway: la configuración se arma al arrancar con las
# variables de entorno, porque Prometheus no las lee en su YAML.
FROM prom/prometheus:v3.1.0
COPY entrypoint.sh /etc/prometheus/entrypoint.sh
USER root
RUN chmod +x /etc/prometheus/entrypoint.sh && mkdir -p /prometheus && chown -R nobody:nobody /prometheus /etc/prometheus
USER nobody
ENTRYPOINT ["/etc/prometheus/entrypoint.sh"]
