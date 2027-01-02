#!/usr/bin/env bash
# Deploy monorepo B2B (Nx: NestJS api + Vite web) → Dokploy hel1
#
# Padrão wms-monorepo/scripts/dokploy-wms-sync-deploy.sh — rsync + compose no host.
#
# Uso:
#   ./scripts/dokploy-b2b-sync-deploy.sh
#
# Pré-requisitos:
#   - SSH ubuntu-4gb-hel1-1 (~/.ssh/dokploy_social_hel1)
#   - Túnel infra-tunnel-wms ativo (Postgres 15432, Redis, MinIO)
#   - Sankhya homolog: túnel systemd b2b-sankhya-tunnel → api.social :8380
#     (host.docker.internal:18381). Nunca :8180.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SSH_KEY="${DOKPLOY_B2B_SSH_KEY:-$HOME/.ssh/dokploy_social_hel1}"
SSH_OPTS=()
RSYNC_SSH=(ssh)
if [[ -f "${SSH_KEY}" ]]; then
  SSH_OPTS=(-i "${SSH_KEY}")
  RSYNC_SSH=(ssh -i "${SSH_KEY}")
fi
HOST="${DOKPLOY_B2B_SSH_HOST:-ubuntu-4gb-hel1-1}"
REMOTE_CODE="${DOKPLOY_B2B_COMPOSE_DIR:-/etc/dokploy/compose/b2b-api-ic0ha1/code}"
COMPOSE_PROJECT="${DOKPLOY_B2B_COMPOSE_PROJECT:-b2b-api-ic0ha1}"
STAMP="$(date +%Y%m%d%H%M%S)"

ssh_host="${HOST#*@}"
resolved_host="$(ssh -G "${HOST}" 2>/dev/null | awk '/^hostname / {print $2; exit}')"
[[ -n "${resolved_host}" ]] && ssh_host="${resolved_host}"

if ! ping -c1 -W2 "${ssh_host}" >/dev/null 2>&1 \
  && ! ssh "${SSH_OPTS[@]}" -o BatchMode=yes -o ConnectTimeout=8 "${HOST}" 'true' 2>/dev/null; then
  cat >&2 <<EOF
Erro: host '${HOST}' não resolve nesta máquina (alias SSH ausente?).

Opção A — ~/.ssh/config:
  Host ubuntu-4gb-hel1-1
    HostName 95.216.159.146
    User root

Opção B — uma linha antes do script:
  export DOKPLOY_B2B_SSH_HOST=root@95.216.159.146

Teste: ssh \${DOKPLOY_B2B_SSH_HOST:-root@95.216.159.146}
Chave pública precisa estar em authorized_keys do servidor (pedir pro Fabricio).
EOF
  exit 1
fi

echo "==> Snapshot remoto (compose + .env)"
ssh "${SSH_OPTS[@]}" "${HOST}" "
  mkdir -p '${REMOTE_CODE}'
  for f in docker-compose.yml .env; do
    test -f '${REMOTE_CODE}/'\$f && cp -a '${REMOTE_CODE}/'\$f '${REMOTE_CODE}/'\$f.bak-${STAMP} || true
  done
  docker ps -a --format '{{.Names}} {{.Image}}' | grep -i b2b || true
"

echo "==> Rsync monorepo → ${HOST}:${REMOTE_CODE}"
rsync -az --delete -e "${RSYNC_SSH[*]}" \
  --exclude node_modules \
  --exclude dist \
  --exclude .nx \
  --exclude coverage \
  --exclude .git \
  --exclude '*.log' \
  --exclude apps/api/.env \
  "${ROOT}/" "${HOST}:${REMOTE_CODE}/"

echo "==> Lendo env remoto (.env atual; container só como fallback)"
REMOTE_ENV="$(ssh "${SSH_OPTS[@]}" "${HOST}" \
  "cat '${REMOTE_CODE}/.env' 2>/dev/null || true")"
CONTAINER_ENV="$(ssh "${SSH_OPTS[@]}" "${HOST}" \
  "docker inspect b2b-api-ic0ha1-api-1 --format '{{range .Config.Env}}{{println .}}{{end}}' 2>/dev/null || true")"
# Container por último: após um deploy ruim ele pode ter SANKHYA_* vazio e
# não pode sobrescrever o .env remoto que ainda tem as credenciais certas.
MERGED_ENV="$(printf '%s\n%s' "${REMOTE_ENV}" "${CONTAINER_ENV}")"

get_env() {
  local key="$1"
  printf '%s\n' "${MERGED_ENV}" | awk -F= -v k="${key}" '$1==k {print substr($0,index($0,"=")+1); exit}'
}

parse_db_pass() {
  local url="$1"
  printf '%s' "${url}" | sed -n 's|^postgresql://[^:]*:\([^@]*\)@.*|\1|p'
}

API_KEY="${B2B_API_KEY:-$(get_env API_KEY)}"
DATABASE_URL="${B2B_DATABASE_URL:-$(get_env DATABASE_URL)}"
DB_PASS="${B2B_DB_PASSWORD:-$(get_env DB_PASSWORD)}"
DB_USER="${B2B_DB_USER:-$(get_env DB_USERNAME)}"
DB_NAME="${B2B_DB_NAME:-$(get_env DB_DATABASE)}"
SANKHYA_URL="${B2B_SANKHYA_URL:-$(get_env API_SANKHYA_URL)}"
SANKHYA_USER="${B2B_SANKHYA_USER:-$(get_env SANKHYA_USERNAME)}"
SANKHYA_PASS="${B2B_SANKHYA_PASSWORD:-$(get_env SANKHYA_PASSWORD)}"
# hel1 não abre a 8380 direto. O systemd b2b-sankhya-tunnel.service escuta
# 127.0.0.1:18381 e encaminha para api.socialdistribuidora.com.br:8380
# (homolog, 4.36b109). O bridge publica em 172.17.0.1:18381.
# :8180 é produção. Não gravar esse destino no .env.
SANKHYA_MGE_DEFAULT="http://host.docker.internal:18381/mge/service.sbr"
if [[ -z "${SANKHYA_URL}" \
  || "${SANKHYA_URL}" == *":8180"* \
  || "${SANKHYA_URL}" == *"31.97.240.214"* \
  || "${SANKHYA_URL}" == *"api.socialdistribuidora.com.br"* \
  || "${SANKHYA_URL}" == *"host.docker.internal:18380"* ]]; then
  SANKHYA_URL="${SANKHYA_MGE_DEFAULT}"
fi
MINIO_HOST="${B2B_MINIO_ENDPOINT:-$(get_env MINIO_ENDPOINT)}"
[[ -z "${MINIO_HOST}" ]] && MINIO_HOST="$(get_env AWS_ENDPOINT)"
MINIO_KEY="${B2B_MINIO_ACCESS_KEY:-$(get_env MINIO_ACCESS_KEY)}"
[[ -z "${MINIO_KEY}" ]] && MINIO_KEY="$(get_env AWS_ACCESS_KEY_ID)"
MINIO_SECRET="${B2B_MINIO_SECRET_KEY:-$(get_env MINIO_SECRET_KEY)}"
[[ -z "${MINIO_SECRET}" ]] && MINIO_SECRET="$(get_env AWS_SECRET_ACCESS_KEY)"
MINIO_BUCKET="${B2B_MINIO_BUCKET:-$(get_env MINIO_BUCKET)}"
[[ -z "${MINIO_BUCKET}" ]] && MINIO_BUCKET="$(get_env AWS_BUCKET)"

if [[ -z "${DB_PASS}" && -n "${DATABASE_URL}" ]]; then
  DB_PASS="$(parse_db_pass "${DATABASE_URL}")"
  DB_USER="${DB_USER:-$(printf '%s' "${DATABASE_URL}" | sed -n 's|^postgresql://\([^:]*\):.*|\1|p')}"
  DB_NAME="${DB_NAME:-$(printf '%s' "${DATABASE_URL}" | sed -n 's|.*/\([^/?]*\).*|\1|p')}"
fi

: "${API_KEY:?Defina B2B_API_KEY ou mantenha .env remoto com API_KEY}"
: "${DB_PASS:?DB_PASSWORD/DATABASE_URL não encontrado}"
: "${SANKHYA_USER:?SANKHYA_USERNAME vazio — configure no .env remoto ou exporte B2B_SANKHYA_USER}"
: "${SANKHYA_PASS:?SANKHYA_PASSWORD vazio — configure no .env remoto ou exporte B2B_SANKHYA_PASSWORD}"
DB_USER="${DB_USER:-forca_vendas}"
DB_NAME="${DB_NAME:-forca_vendas}"

# JWT: preserva se já existir no .env remoto
JWT_SECRET="$(ssh "${SSH_OPTS[@]}" "${HOST}" \
  "grep -E '^JWT_SECRET=' '${REMOTE_CODE}/.env' 2>/dev/null | cut -d= -f2- || true")"
if [[ -z "${JWT_SECRET}" ]]; then
  JWT_SECRET="$(openssl rand -base64 48)"
fi

APIBRASIL_URL="${B2B_APIBRASIL_URL:-$(get_env APIBRASIL_URL)}"
APIBRASIL_TOKEN="${B2B_APIBRASIL_TOKEN:-$(get_env APIBRASIL_TOKEN)}"
CATALOG_API_URL="${B2B_CATALOG_API_URL:-$(get_env CATALOG_API_URL)}"
CATALOG_API_KEY="${B2B_CATALOG_API_KEY:-$(get_env CATALOG_API_KEY)}"
# SMTP do código de verificação do cadastro PJ. Sem isto no .env reescrito
# abaixo, cada deploy apagava o MAIL_* e a API subia com "e-mails não serão
# enviados" — o cliente via "código enviado" e nada chegava.
MAIL_HOST="${B2B_MAIL_HOST:-$(get_env MAIL_HOST)}"
MAIL_PORT="${B2B_MAIL_PORT:-$(get_env MAIL_PORT)}"
MAIL_USERNAME="${B2B_MAIL_USERNAME:-$(get_env MAIL_USERNAME)}"
MAIL_PASSWORD="${B2B_MAIL_PASSWORD:-$(get_env MAIL_PASSWORD)}"
MAIL_FROM_ADDRESS="${B2B_MAIL_FROM_ADDRESS:-$(get_env MAIL_FROM_ADDRESS)}"
MAIL_FROM_NAME="${B2B_MAIL_FROM_NAME:-$(get_env MAIL_FROM_NAME)}"
if [[ -z "${MAIL_HOST}" ]]; then
  echo "Aviso: MAIL_HOST vazio — a API vai subir sem enviar e-mail (exporte B2B_MAIL_*)." >&2
fi

MINIO_HOST="${MINIO_HOST#http://}"
MINIO_HOST="${MINIO_HOST#https://}"
MINIO_HOST="${MINIO_HOST%%:*}"

echo "==> Escrevendo .env NestJS (sem expor no chat)"
ssh "${SSH_OPTS[@]}" "${HOST}" "cat > '${REMOTE_CODE}/.env'" <<EOF
NODE_ENV=production
COMPOSE_PROJECT_NAME=${COMPOSE_PROJECT}
DATABASE_URL=postgresql://${DB_USER}:${DB_PASS}@host.docker.internal:15432/${DB_NAME}
API_KEY=${API_KEY}
JWT_SECRET=${JWT_SECRET}
JWT_EXPIRES_IN=30d
PORT=8000
HOST=0.0.0.0
API_SANKHYA_URL=${SANKHYA_URL}
SANKHYA_USERNAME=${SANKHYA_USER}
SANKHYA_PASSWORD=${SANKHYA_PASS}
MINIO_ENDPOINT=${MINIO_HOST:-host.docker.internal}
MINIO_PORT=19000
MINIO_USE_SSL=false
MINIO_ACCESS_KEY=${MINIO_KEY}
MINIO_SECRET_KEY=${MINIO_SECRET}
MINIO_BUCKET=${MINIO_BUCKET:-checkin-fachada}
MINIO_BUCKET_CADASTRO_VISITA=cadastro-visita
APIBRASIL_URL=${APIBRASIL_URL:-https://gateway.apibrasil.io}
APIBRASIL_TOKEN=${APIBRASIL_TOKEN}
CATALOG_API_URL=${CATALOG_API_URL}
CATALOG_API_KEY=${CATALOG_API_KEY}
MAIL_HOST=${MAIL_HOST}
MAIL_PORT=${MAIL_PORT:-465}
MAIL_USERNAME=${MAIL_USERNAME}
MAIL_PASSWORD=${MAIL_PASSWORD}
MAIL_FROM_ADDRESS=${MAIL_FROM_ADDRESS}
MAIL_FROM_NAME=${MAIL_FROM_NAME:-Social Distribuidora}
VITE_API_URL=https://api-b2b.socialdistribuidora.com.br/api
FRONT_API_URL=http://api:8000/api
NEXT_PUBLIC_SITE_URL=https://b2b.socialdistribuidora.com.br
RUN_MIGRATIONS_ON_BOOT=false
EOF

echo "==> Compose Dokploy (api + loja front + painel web)"
ssh "${SSH_OPTS[@]}" "${HOST}" \
  "cp -f '${REMOTE_CODE}/docker-compose.dokploy.yml' '${REMOTE_CODE}/docker-compose.yml'"

echo "==> Traefik hel1 — api-b2b + b2b (desativa b2b-api.yml legado)"
TRAEFIK_YML="${DOKPLOY_B2B_TRAEFIK_YML:-}"
if [[ -z "${TRAEFIK_YML}" ]]; then
  for candidate in \
    "${SCRIPT_DIR}/infra/b2b-hel1-traefik-dynamic.yml" \
    "${ROOT}/scripts/infra/b2b-hel1-traefik-dynamic.yml" \
    "${ROOT}/../scripts/infra/b2b-hel1-traefik-dynamic.yml"; do
    if [[ -f "${candidate}" ]]; then
      TRAEFIK_YML="${candidate}"
      break
    fi
  done
fi
if [[ -z "${TRAEFIK_YML}" || ! -f "${TRAEFIK_YML}" ]]; then
  echo "Erro: b2b-hel1-traefik-dynamic.yml não encontrado (esperado em ${SCRIPT_DIR}/infra/)" >&2
  exit 1
fi
ssh "${SSH_OPTS[@]}" "${HOST}" "
  sudo cp -a /etc/dokploy/traefik/dynamic/b2b-api.yml /etc/dokploy/traefik/dynamic/b2b-api.yml.bak-${STAMP} 2>/dev/null || true
  sudo mv /etc/dokploy/traefik/dynamic/b2b-api.yml /etc/dokploy/traefik/dynamic/b2b-api.yml.disabled-${STAMP} 2>/dev/null || true
"
scp "${SSH_OPTS[@]}" "${TRAEFIK_YML}" "${HOST}:/tmp/b2b-services.yml"
ssh "${SSH_OPTS[@]}" "${HOST}" \
  "sudo cp -a /etc/dokploy/traefik/dynamic/b2b-services.yml /etc/dokploy/traefik/dynamic/b2b-services.yml.bak-${STAMP} 2>/dev/null || true; \
   sudo mv /tmp/b2b-services.yml /etc/dokploy/traefik/dynamic/b2b-services.yml"

echo "==> Proxy wms-homolog (LE Cloudflare → hel1)"
WMS_PROXY_YML="${SCRIPT_DIR}/infra/b2b-reverse-proxy-wms-homolog.yml"
if [[ -f "${WMS_PROXY_YML}" && -f "${SSH_KEY}" ]]; then
  scp "${SSH_OPTS[@]}" "${WMS_PROXY_YML}" root@178.105.147.61:/tmp/b2b-social-distribuidora.yml
  ssh "${SSH_OPTS[@]}" root@178.105.147.61 "
    cp -a /etc/dokploy/traefik/dynamic/b2b-social-distribuidora.yml /etc/dokploy/traefik/dynamic/b2b-social-distribuidora.yml.bak-${STAMP} 2>/dev/null || true
    mv /tmp/b2b-social-distribuidora.yml /etc/dokploy/traefik/dynamic/b2b-social-distribuidora.yml
    docker restart dokploy-traefik
  " || echo "AVISO: proxy wms-homolog não atualizado"
fi

echo "==> Build e up (api + front + web) — pode levar vários minutos"
ssh "${SSH_OPTS[@]}" "${HOST}" \
  "cd '${REMOTE_CODE}' && docker compose -p '${COMPOSE_PROJECT}' -f docker-compose.yml build api front web"
ssh "${SSH_OPTS[@]}" "${HOST}" \
  "cd '${REMOTE_CODE}' && docker compose -p '${COMPOSE_PROJECT}' -f docker-compose.yml up -d --remove-orphans"

ssh "${SSH_OPTS[@]}" "${HOST}" "sudo docker restart dokploy-traefik && sleep 10"

echo "==> Smoke hel1"
ssh "${SSH_OPTS[@]}" "${HOST}" "
  curl -sk -m 20 -o /dev/null -w 'api-health:%{http_code}\n' -H 'Host: api-b2b.socialdistribuidora.com.br' https://127.0.0.1/api/health
  curl -sk -m 20 -o /dev/null -w 'loja-root:%{http_code}\n' -H 'Host: b2b.socialdistribuidora.com.br' https://127.0.0.1/
  curl -sk -m 20 -o /dev/null -w 'painel-login:%{http_code}\n' -H 'Host: painel-b2b.socialdistribuidora.com.br' https://127.0.0.1/login
"

echo ""
echo "=== Deploy B2B monorepo ==="
echo "  API:    https://api-b2b.socialdistribuidora.com.br/api/health"
echo "  Loja:   https://b2b.socialdistribuidora.com.br"
echo "  Painel: https://painel-b2b.socialdistribuidora.com.br/login"
echo "  DNS:    painel-b2b → 178.105.147.61 (Cloudflare proxy) se ainda não existir"
echo "  Backup: ${REMOTE_CODE}/*.bak-${STAMP}"
echo "  Rollback: restaurar docker-compose.yml.bak + .env.bak e docker compose up"
