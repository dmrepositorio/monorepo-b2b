# b2b — monorepo Nx (API + painel web)

Monorepo **Nx + pnpm** da plataforma B2B / Força de Vendas (padrão `wms-monorepo`).
O app Flutter continua em `app-forca-vendas` (repo irmão).

## Estrutura

```
apps/
  api/     # NestJS (porta 8000/8001, prefixo /api)
  web/     # Vite + React — painel admin
packages/  # libs compartilhadas (futuro)
scripts/   # túnel Sankhya, proxy reverso, criar-admin
docker/
docker-compose.yml
Dockerfile          # API
Dockerfile.web      # painel (nginx)
```

## Rodando local

> **Branch `homolog`:** só API — **sem** painel web no repo (porta 4201 não existe aí).  
> **Painel admin (monorepo):** branch `feat/b2b-monorepo` · guia `desenvolvimento/social distribuidora/operations/b2b-painel-local.md`

```bash
cd b2b
cp apps/api/.env.example apps/api/.env
cp .env.example .env
pnpm install
pnpm dev          # api + web em paralelo
```

| Serviço | URL local |
|---------|-----------|
| API | `http://127.0.0.1:8001/api` |
| Painel web | `http://localhost:4201` |
| Swagger | `http://127.0.0.1:8001/docs` |

O Vite faz proxy de `/api` → API local (porta em `B2B_API_PORT`).

### Produção

| Serviço | URL |
|---------|-----|
| Painel web | https://b2b.socialdistribuidora.com.br |
| API | https://api-b2b.socialdistribuidora.com.br/api |
| App Flutter | `API_URL=https://api-b2b.socialdistribuidora.com.br/api` |

### Primeiro admin do painel

```bash
pnpm admin:criar "admin@socialdistribuidora.com.br" "sua-senha" "Administrador"
```

## Docker

```bash
cp apps/api/.env.example apps/api/.env
pnpm docker:up
```

- API: `http://localhost:8000/api`
- Painel: `http://localhost:8081`

## Deploy

- **Dokploy:** `docker-compose.dokploy.yml` (API porta **8000**)
- **HTTPS público:** proxy reverso na `wms-homolog` → `./scripts/b2b-reverse-proxy-install.sh`
- **Sankhya:** `./scripts/b2b-sankhya-mac-tunnel.sh -d` (VPN + Mac)

## Painel admin (web)

Rotas consumidas pelo `apps/web`:

| Tela | API |
|------|-----|
| Login | `POST /api/admin/auth/login` |
| Sessão | `GET /api/admin/auth/me` |
| Usuários | `GET /api/admin/users` |
| Permissões | `GET /api/admin/permissions` |
| Check-ins | `GET /api/admin/checkins` |
| Fichas | `GET /api/admin/visit-registrations` |

Auth: `X-API-KEY` + `Authorization: Bearer <token>`.

## App mobile

- `POST /api/gateway/login?type=seller` — vendedor (Sankhya)
- `POST /api/gateway/login?type=b2b` — empresa (senha local)

Repo GitHub: `Social-Distribuidora/api-b2b` (renomear para `b2b` no GitHub quando fizer push).
