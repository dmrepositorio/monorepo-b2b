#!/usr/bin/env bash
# DEV LOCAL ONLY — não usar em homolog/prod (deploy usa 31.97.240.214:8380, padrão WMS).
# Túnel reverso Mac (VPN → MGE prod) → VPS B2B (ubuntu-4gb-hel1-1).
# Mesmo padrão do WMS: wms-monorepo/scripts/sankhya-mac-vpn-tunnel.sh
#
# Uso:
#   ./scripts/infra/b2b-sankhya-mac-tunnel.sh          # foreground
#   ./scripts/infra/b2b-sankhya-mac-tunnel.sh -d     # background
#   ./scripts/infra/b2b-sankhya-mac-tunnel.sh --stop
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SSH_KEY="${DOKPLOY_B2B_SSH_KEY:-$HOME/.ssh/dokploy_social_hel1}"
SSH_HOST="${DOKPLOY_B2B_SSH_HOST:-ubuntu-4gb-hel1-1}"
REMOTE_PORT="${SANKHYA_B2B_TUNNEL_REMOTE_PORT:-18380}"
MGE_HOST="${SANKHYA_TUNNEL_MGE_HOST:-api.socialdistribuidora.com.br}"
MGE_PORT="${SANKHYA_TUNNEL_MGE_PORT:-8380}"
PID_FILE="/tmp/b2b-sankhya-tunnel.pid"
LOG_FILE="/tmp/b2b-sankhya-tunnel.log"

stop_tunnel() {
  if [[ -f "${PID_FILE}" ]]; then
    local pid
    pid="$(cat "${PID_FILE}")"
    if kill -0 "${pid}" 2>/dev/null; then
      kill "${pid}" 2>/dev/null || true
      echo "Túnel B2B encerrado (pid ${pid})."
    fi
    rm -f "${PID_FILE}"
  else
    echo "Nenhum túnel B2B em ${PID_FILE}."
  fi
}

if [[ "${1:-}" == "--stop" ]]; then
  stop_tunnel
  exit 0
fi

if [[ ! -f "${SSH_KEY}" ]]; then
  echo "Chave SSH não encontrada: ${SSH_KEY}" >&2
  exit 1
fi

if ! curl -sS -m 5 -o /dev/null "http://${MGE_HOST}:${MGE_PORT}/mge/service.sbr"; then
  echo "MGE (${MGE_HOST}:${MGE_PORT}) inaccessível neste Mac — ligue a VPN antes." >&2
  exit 1
fi

stop_tunnel

SSH_CMD=(
  ssh -N
  -i "${SSH_KEY}"
  -o ExitOnForwardFailure=yes
  -o ServerAliveInterval=30
  -o ServerAliveCountMax=3
  -R "${REMOTE_PORT}:${MGE_HOST}:${MGE_PORT}"
  "${SSH_HOST}"
)

if [[ "${1:-}" == "-d" ]]; then
  nohup "${SSH_CMD[@]}" >>"${LOG_FILE}" 2>&1 &
  echo $! >"${PID_FILE}"
  echo "Túnel B2B em background pid $(cat "${PID_FILE}"). Log: ${LOG_FILE}"
  echo "VPS ${SSH_HOST}:127.0.0.1:${REMOTE_PORT} → ${MGE_HOST}:${MGE_PORT}"
  exit 0
fi

echo "Túnel B2B ativo: ${SSH_HOST}:127.0.0.1:${REMOTE_PORT} → ${MGE_HOST}:${MGE_PORT} (Ctrl+C)"
exec "${SSH_CMD[@]}"
