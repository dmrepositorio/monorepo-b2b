#!/usr/bin/env bash
# Roteamento Traefik na ubuntu-4gb-hel1-1 (Host → container API / web)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
HEL1_HOST="${B2B_HEL1_HOST:-ubuntu-4gb-hel1-1}"
TRAEFIK_FILE="${B2B_HEL1_TRAEFIK_FILE:-/etc/dokploy/traefik/dynamic/b2b-services.yml}"
API_CONTAINER="${B2B_API_CONTAINER:-b2b-api-ic0ha1-api-1}"
WEB_CONTAINER="${B2B_WEB_CONTAINER:-b2b-api-ic0ha1-web-1}"

TMP="$(mktemp)"
sed -e "s/b2b-api-ic0ha1-api-1/${API_CONTAINER}/g" \
    -e "s/b2b-api-ic0ha1-web-1/${WEB_CONTAINER}/g" \
    "${ROOT}/scripts/infra/b2b-hel1-traefik-dynamic.yml" > "${TMP}"

echo "==> Containers em ${HEL1_HOST}"
ssh "${HEL1_HOST}" "docker ps --format '{{.Names}}' | grep -E 'b2b|api' || true"

echo "==> Instalando ${TRAEFIK_FILE}"
ssh "${HEL1_HOST}" "sudo cp -a '${TRAEFIK_FILE}' '${TRAEFIK_FILE}.bak-$(date +%Y%m%d%H%M%S)' 2>/dev/null || true"
scp "${TMP}" "${HEL1_HOST}:/tmp/b2b-services.yml"
ssh "${HEL1_HOST}" "sudo mv /tmp/b2b-services.yml '${TRAEFIK_FILE}' && sudo docker restart dokploy-traefik && sleep 8"
rm -f "${TMP}"

echo "==> Smoke hel1"
ssh "${HEL1_HOST}" \
  "curl -sk -m 15 -o /dev/null -w 'api:%{http_code}\n' -H 'Host: api-b2b.socialdistribuidora.com.br' https://127.0.0.1/api/health; \
   curl -sk -m 15 -o /dev/null -w 'web:%{http_code}\n' -H 'Host: b2b.socialdistribuidora.com.br' https://127.0.0.1/"
