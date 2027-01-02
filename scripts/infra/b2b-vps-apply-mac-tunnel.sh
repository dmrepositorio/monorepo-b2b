#!/usr/bin/env bash
# Aponta API B2B (Laravel) para o túnel Mac→MGE (host.docker.internal:18380).
# Rode depois de ./scripts/infra/b2b-sankhya-mac-tunnel.sh -d com VPN ligada no Mac.
set -euo pipefail

SSH_KEY="${DOKPLOY_B2B_SSH_KEY:-$HOME/.ssh/dokploy_social_hel1}"
SSH_OPTS=()
[[ -f "${SSH_KEY}" ]] && SSH_OPTS=(-i "${SSH_KEY}")
HOST="${DOKPLOY_B2B_SSH_HOST:-ubuntu-4gb-hel1-1}"
COMPOSE_DIR="${DOKPLOY_B2B_COMPOSE_DIR:-/etc/dokploy/compose/b2b-api-ic0ha1/code}"
CONTAINER="${B2B_API_CONTAINER:-b2b-api-ic0ha1-api-1}"
TUNNEL_BASE="${SANKHYA_B2B_TUNNEL_API_URL:-http://host.docker.internal:18380}"
TUNNEL_URL="${TUNNEL_BASE%/}/mge/service.sbr"
REMOTE_PORT="${SANKHYA_B2B_TUNNEL_REMOTE_PORT:-18380}"

echo "==> Testando túnel no host B2B (127.0.0.1:${REMOTE_PORT})"
if ! ssh "${SSH_OPTS[@]}" "${HOST}" "curl -sS -m 8 -o /dev/null -w '%{http_code}' http://127.0.0.1:${REMOTE_PORT}/mge/service.sbr" | grep -q 200; then
  echo "Túnel inativo no VPS B2B. No Mac: VPN + ./scripts/infra/b2b-sankhya-mac-tunnel.sh -d" >&2
  exit 1
fi

echo "==> Bridge socat (172.17.0.1:${REMOTE_PORT} → 127.0.0.1:${REMOTE_PORT})"
ssh "${SSH_OPTS[@]}" "${HOST}" \
  "pkill -f 'socat TCP-LISTEN:${REMOTE_PORT},bind=172.17.0.1' 2>/dev/null || true; \
   nohup socat TCP-LISTEN:${REMOTE_PORT},bind=172.17.0.1,reuseaddr,fork TCP:127.0.0.1:${REMOTE_PORT} </dev/null >/tmp/b2b-sankhya-socat.log 2>&1 & sleep 1"

echo "==> Backup .env do compose B2B"
ssh "${SSH_OPTS[@]}" "${HOST}" \
  "test -f ${COMPOSE_DIR}/.env && cp -a ${COMPOSE_DIR}/.env ${COMPOSE_DIR}/.env.bak-\$(date +%Y%m%d%H%M%S)"

echo "==> Atualizando API_SANKHYA_URL → ${TUNNEL_URL}"
ssh "${SSH_OPTS[@]}" "${HOST}" "python3 - <<'PY'
from pathlib import Path
import re
path = Path('${COMPOSE_DIR}/.env')
text = path.read_text()
key = 'API_SANKHYA_URL'
val = '${TUNNEL_URL}'
pat = re.compile(rf'^{re.escape(key)}=.*$', re.M)
line = f'{key}={val}'
text = pat.sub(line, text) if pat.search(text) else text.rstrip() + '\\n' + line + '\\n'
path.write_text(text)
print('OK', path)
PY"

echo "==> Recriando container ${CONTAINER}"
ssh "${SSH_OPTS[@]}" "${HOST}" \
  "cd ${COMPOSE_DIR} && docker compose -p b2b-api-ic0ha1 up -d --no-build --force-recreate api"

echo "==> Smoke login Sankhya via container"
sleep 6
ssh "${SSH_OPTS[@]}" "${HOST}" \
  "docker exec ${CONTAINER} wget -qO- --timeout=8 http://host.docker.internal:${REMOTE_PORT}/mge/service.sbr >/dev/null && echo 'B2B API container → túnel Mac → MGE: OK'"
