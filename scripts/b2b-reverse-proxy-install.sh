#!/usr/bin/env bash
# Proxy reverso B2B: wms-homolog (178.105.147.61) → ubuntu-4gb-hel1-1 (95.216.159.146)
# DNS Cloudflare: b2b.socialdistribuidora.com.br → 178.105.147.61 (proxy laranja OK)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FRONT_HOST="${B2B_PROXY_FRONT_HOST:-root@178.105.147.61}"
BACKEND_IP="${B2B_PROXY_BACKEND_IP:-95.216.159.146}"
TRAEFIK_FILE="${B2B_PROXY_TRAEFIK_FILE:-/etc/dokploy/traefik/dynamic/b2b-api-social-distribuidora.yml}"
DOMAIN="${B2B_PROXY_DOMAIN:-b2b.socialdistribuidora.com.br}"

echo "==> Instalando ${TRAEFIK_FILE} em ${FRONT_HOST}"
ssh "${FRONT_HOST}" "cp -a '${TRAEFIK_FILE}' '${TRAEFIK_FILE}.bak-$(date +%Y%m%d%H%M%S)' 2>/dev/null || true"
scp "${ROOT}/scripts/b2b-reverse-proxy-wms-homolog.yml" "${FRONT_HOST}:${TRAEFIK_FILE}"
ssh "${FRONT_HOST}" "docker restart dokploy-traefik && sleep 8"

echo "==> Smoke (origin ${FRONT_HOST})"
ssh "${FRONT_HOST}" \
  "curl -sk -m 20 -o /dev/null -w 'b2b_proxy:%{http_code}\n' -H 'Host: ${DOMAIN}' https://127.0.0.1/api/regions"

echo ""
echo "DNS: A ${DOMAIN} → IP público do wms-homolog (178.105.147.61), proxy Cloudflare ligado."
