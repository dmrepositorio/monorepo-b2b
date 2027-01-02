#!/usr/bin/env bash
# Proxy reverso B2B: wms-homolog (178.105.147.61) → ubuntu-4gb-hel1-1 (95.216.159.146)
#
# DNS Cloudflare (proxy laranja → 178.105.147.61):
#   api-b2b.socialdistribuidora.com.br  → API
#   b2b.socialdistribuidora.com.br       → painel web
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
FRONT_HOST="${B2B_PROXY_FRONT_HOST:-root@178.105.147.61}"
TRAEFIK_FILE="${B2B_PROXY_TRAEFIK_FILE:-/etc/dokploy/traefik/dynamic/b2b-social-distribuidora.yml}"
API_DOMAIN="${B2B_API_DOMAIN:-api-b2b.socialdistribuidora.com.br}"
WEB_DOMAIN="${B2B_WEB_DOMAIN:-b2b.socialdistribuidora.com.br}"

echo "==> Instalando ${TRAEFIK_FILE} em ${FRONT_HOST}"
ssh "${FRONT_HOST}" "cp -a '${TRAEFIK_FILE}' '${TRAEFIK_FILE}.bak-$(date +%Y%m%d%H%M%S)' 2>/dev/null || true"
scp "${ROOT}/scripts/infra/b2b-reverse-proxy-wms-homolog.yml" "${FRONT_HOST}:${TRAEFIK_FILE}"
ssh "${FRONT_HOST}" "docker restart dokploy-traefik && sleep 8"

echo "==> Smoke API (${API_DOMAIN})"
ssh "${FRONT_HOST}" \
  "curl -sk -m 20 -o /dev/null -w 'api:%{http_code}\n' -H 'Host: ${API_DOMAIN}' https://127.0.0.1/api/health"

echo "==> Smoke web (${WEB_DOMAIN})"
ssh "${FRONT_HOST}" \
  "curl -sk -m 20 -o /dev/null -w 'web:%{http_code}\n' -H 'Host: ${WEB_DOMAIN}' https://127.0.0.1/"

echo ""
echo "DNS:"
echo "  A ${API_DOMAIN} → 178.105.147.61 (proxy laranja)"
echo "  A ${WEB_DOMAIN} → 178.105.147.61 (proxy laranja)"
echo "Hel1: instale também scripts/infra/b2b-hel1-traefik-dynamic.yml em /etc/dokploy/traefik/dynamic/"
