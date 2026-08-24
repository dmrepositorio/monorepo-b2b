# API NestJS B2B — build do monorepo Nx (apps/api), padrão wms-monorepo/Dockerfile
FROM node:20-alpine AS deps
RUN npm i -g pnpm@9
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
RUN pnpm install --frozen-lockfile

FROM node:20-alpine AS builder
RUN npm i -g pnpm@9
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/api/node_modules ./apps/api/node_modules
COPY . .

ENV DATABASE_URL="postgresql://build:build@127.0.0.1:5432/build"
RUN pnpm nx build api
RUN pnpm --filter=@b2b/api deploy --prod /deploy

RUN cp -r apps/api/prisma /deploy/prisma
RUN cd /deploy && npx prisma@5.22.0 generate --schema=./prisma/schema.prisma

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN apk add --no-cache wget openssl
RUN npm install -g prisma@5.22.0

COPY --from=builder /app/apps/api/dist ./dist
COPY --from=builder /deploy/node_modules ./node_modules
COPY --from=builder /deploy/prisma ./prisma
COPY docker/docker-api-entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 8000
ENTRYPOINT ["/entrypoint.sh"]
