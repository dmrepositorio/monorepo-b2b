#!/usr/bin/env bash
# Prettier só nos arquivos NOVOS: reformatar os antigos esconderia a mudança no meio do diff.
set -euo pipefail
base="${1:?informe o commit de base}"
mapfile -d '' novos < <(git diff -z --name-only --diff-filter=A "$base...HEAD" -- '*.ts' '*.tsx' '*.mjs' ':!apps/api/prisma')
[ "${#novos[@]}" -gt 0 ] || { echo 'Formato: nenhum arquivo novo.'; exit 0; }
pnpm exec prettier --check "${novos[@]}"
