#!/usr/bin/env bash
# Tipos, testes e build, em três grupos paralelos. Mostra o log só do que falhou.
set -uo pipefail
cd "$(dirname "$0")/../.."
export NX_DAEMON=false NX_TUI=false NEXT_TELEMETRY_DISABLED=1
B="$PWD/node_modules/.bin"; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
rodar() {
  local nome=$1 pasta=$2 ini=$SECONDS; shift 2
  if (cd "$pasta" && "$@") >"$T/$nome.log" 2>&1; then echo "ok    $nome ($((SECONDS - ini)) s)"
  else echo "FALHA $nome"; tail -120 "$T/$nome.log"; return 1; fi
}
grupo() { local r=0 p; for p in "$@"; do wait "$p" || r=1; done; return $r; }
rodar tipos-api apps/api "$B/tsc" --noEmit -p tsconfig.json & a=$!
rodar tipos-painel apps/web "$B/tsc" --noEmit -p tsconfig.app.json & b=$!
rodar tipos-loja apps/front "$B/tsc" --noEmit -p tsconfig.json & c=$!
grupo $a $b $c || exit 1
# Em runner com poucos núcleos, o CI reduz os workers (JEST_WORKERS/VITEST_WORKERS)
# e tira os testes de tempo da rodada paralela (JEST_EXCLUI) para rodá-los isolados.
jestargs=(--maxWorkers="${JEST_WORKERS:-5}")
[ -n "${JEST_EXCLUI:-}" ] && jestargs+=(--testPathIgnorePatterns /node_modules/ ${JEST_EXCLUI})
rodar testes-api apps/api "$B/jest" "${jestargs[@]}" & a=$!
rodar testes-painel apps/web "$B/vitest" run --maxWorkers="${VITEST_WORKERS:-3}" & b=$!
rodar testes-loja apps/front "$B/vitest" run --maxWorkers="${VITEST_WORKERS:-3}" & c=$!
grupo $a $b $c || exit 1
grep -hE '^Tests:|Tests  ' "$T"/testes-*.log
rodar build-api . "$B/nx" build api --skip-nx-cache & a=$!
VITE_API_URL=/api VITE_API_KEY=chave-do-ci rodar build-painel . "$B/nx" build web --skip-nx-cache & b=$!
grupo $a $b || exit 1
API_URL=http://127.0.0.1:8101/api API_KEY=chave-do-ci NEXT_PUBLIC_SITE_URL=http://127.0.0.1:4310 NEXT_DIST_DIR=.next-prod \
  rodar build-loja . "$B/nx" build front --skip-nx-cache
