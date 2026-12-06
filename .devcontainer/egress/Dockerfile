# syntax=docker/dockerfile:1
#
# Proxy de salida de los agentes (plan-infrastructure, fase 2, tarea 2; propuesta aprobada el 2026-11-11).
#
# Base fijada por digest el 2026-11-12.
FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0

RUN apt-get update \
 && apt-get install -y --no-install-recommends squid \
 && rm -rf /var/lib/apt/lists/*

COPY squid.conf /etc/squid/squid.conf
COPY allowlist.txt /etc/squid/allowlist.txt

# Puerto no privilegiado: no necesita ninguna capability.
USER proxy
EXPOSE 3128
CMD ["squid", "-N", "-f", "/etc/squid/squid.conf"]
