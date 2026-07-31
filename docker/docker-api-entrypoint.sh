#!/bin/sh
set -e

if [ "${RUN_MIGRATIONS_ON_BOOT:-false}" = "true" ]; then
  echo "==> RUN_MIGRATIONS_ON_BOOT: prisma migrate deploy"
  prisma migrate deploy --schema=./prisma/schema.prisma
fi

exec node dist/main.js
