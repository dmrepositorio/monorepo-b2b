#!/bin/sh
set -e

echo "==> prisma generate"
prisma generate --schema=./prisma/schema.prisma

if [ "${RUN_MIGRATIONS_ON_BOOT:-false}" = "true" ]; then
  if [ -d prisma/migrations ] && find prisma/migrations -mindepth 1 -maxdepth 1 ! -name manual -print -quit | grep -q .; then
    echo "==> RUN_MIGRATIONS_ON_BOOT: prisma migrate deploy"
    prisma migrate deploy --schema=./prisma/schema.prisma
  else
    echo "==> RUN_MIGRATIONS_ON_BOOT ignorado (sem migrations versionadas; use prisma/migrations/manual/*.sql)"
  fi
fi

exec node dist/main.js
