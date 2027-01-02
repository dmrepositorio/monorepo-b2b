#!/usr/bin/env bash
# Sobe API, painel e loja já construídos, com banco vazio e descartável, e usa um navegador de verdade.
# Precisa de: CI_BANCO (postgresql://usuario:senha@host:5432), CI_S3, CI_S3_USUARIO e CI_S3_SENHA.
set -euo pipefail
cd "$(dirname "$0")/../.."
R="$PWD"; T="$(mktemp -d)"; pids=(); BANCO="ci_$$_$RANDOM"
fim() {
  local r=$?
  [ $r = 0 ] || tail -n 40 "$T"/*.log
  for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done
  wait 2>/dev/null || true
  psql -q "$CI_BANCO/postgres" -c "drop database if exists $BANCO with (force)" || true
  rm -rf "$T"
}
trap fim EXIT
psql -q "$CI_BANCO/postgres" -c "create database $BANCO"
export DATABASE_URL="$CI_BANCO/$BANCO" API_KEY=chave-do-ci HOST=127.0.0.1 PATH="$R/apps/api/node_modules/.bin:$PATH"
# A estrutura-base é a da versão 058; as migrações seguintes rodam de verdade, como na publicação.
psql -q -v ON_ERROR_STOP=1 "$DATABASE_URL" -f apps/api/prisma/estrutura-base.sql >/dev/null
for f in apps/api/prisma/migrations/manual/[0-9]*.sql; do
  n="$(basename "$f")"; [ "${n:0:3}" -gt 058 ] || echo "insert into migrations_manuais(nome) values ('$n') on conflict do nothing;"
done | psql -q -v ON_ERROR_STOP=1 "$DATABASE_URL"
(cd apps/api && node prisma/migrations/aplicar-manuais.js && node prisma/migrations/aplicar-manuais.js | grep -q 'nenhuma migration pendente')
export CI_SENHA="$(node -p 'require("crypto").randomBytes(12).toString("hex")')"
NODE_PATH=apps/api/node_modules node scripts/ferramentas/criar-admin.js admin@ci.local "$CI_SENHA" 'Admin do CI' >/dev/null
(cd apps/api && exec env NODE_ENV=production PORT=8101 API_PUBLIC_URL=http://127.0.0.1:8101/api MINIO_ENDPOINT="$CI_S3" MINIO_REGION=us-east-1 \
  MINIO_PATH_STYLE=true MINIO_ACCESS_KEY="$CI_S3_USUARIO" MINIO_SECRET_KEY="$CI_S3_SENHA" MINIO_BUCKET=b2b-ci node dist/main.js) >"$T/api.log" 2>&1 & pids+=($!)
(cd apps/web && exec env B2B_API_PORT=8101 "$R/node_modules/.bin/vite" preview --host 127.0.0.1 --port 4301 --strictPort) >"$T/painel.log" 2>&1 & pids+=($!)
L=apps/front/.next-prod
cp -r "$L/static" "$L/standalone/apps/front/.next-prod/"; cp -r apps/front/public "$L/standalone/apps/front/"
(cd "$L/standalone" && exec env NODE_ENV=production HOSTNAME=127.0.0.1 PORT=4310 API_URL=http://127.0.0.1:8101/api node apps/front/server.js) >"$T/loja.log" 2>&1 & pids+=($!)
for u in http://127.0.0.1:8101/api/health http://127.0.0.1:4301/ http://127.0.0.1:4310/; do
  timeout 60 bash -c "until curl -fsS -m 5 -o /dev/null $u 2>/dev/null; do sleep 1; done" || { echo "Não respondeu: $u"; exit 1; }
done
timeout 90 node scripts/ci/navegador.mjs
