# b2b — monorepo Nx (API + loja + admin)

Monorepo **Nx + pnpm** da plataforma B2B / Força de Vendas (padrão `wms-monorepo`).
O app Flutter continua em `app-forca-vendas` (repo irmão).

**Deploy / homolog (Obsidian):** `desenvolvimento/social distribuidora/operations/guia-deploy-b2b-gilliard.md`

## Estrutura

```
apps/
  api/     # NestJS (porta 8000/8001, prefixo /api)
  front/   # Next.js — loja B2B/B2C (e-commerce)
  web/     # Vite + React — painel admin
packages/  # libs compartilhadas (futuro)
scripts/   # deploy Dokploy, proxy reverso
docker/
docker-compose.dokploy.yml   # produção hel1 (api + front + web)
Dockerfile          # API
Dockerfile.front    # loja Next (standalone)
Dockerfile.web      # admin (nginx)
```

A esteira de desenvolvimento (agentes, hooks, MCPs e o fluxo de entrega) está mapeada em [`docs/entrega/ESTEIRA.md`](docs/entrega/ESTEIRA.md).

## URLs homolog / produção

| Peça | URL |
|------|-----|
| API | https://api-b2b.socialdistribuidora.com.br/api |
| **Loja** (catálogo, carrinho) | https://b2b.socialdistribuidora.com.br |
| **Login cliente PJ** | https://b2b.socialdistribuidora.com.br/entrar |
| **Admin** | https://b2b.socialdistribuidora.com.br/login · dashboard `/painel` |
| Admin (subdomínio opcional) | https://painel-b2b.socialdistribuidora.com.br/login |

Não confundir **`/login`** (admin) com **`/entrar`** (cliente loja).

## Rodando local

> Guia: `desenvolvimento/social distribuidora/operations/b2b-painel-local.md`

```bash
cd b2b
cp apps/api/.env.example apps/api/.env
cp .env.example .env
pnpm install
pnpm dev          # api + web (+ front conforme targets Nx)
```

| Serviço | URL local |
|---------|-----------|
| API | `http://127.0.0.1:8001/api` |
| Painel admin | `http://localhost:4201/login` |
| Swagger | `http://127.0.0.1:8001/docs` |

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

```bash
export DOKPLOY_B2B_SSH_HOST=root@95.216.159.146   # se não tiver alias SSH
./scripts/dokploy-b2b-sync-deploy.sh
```

- **Compose:** `docker-compose.dokploy.yml` — build `api`, `front`, `web`
- **HTTPS:** Cloudflare → `wms-homolog` → Traefik hel1 (`scripts/infra/b2b-hel1-traefik-dynamic.yml`)
- **Sankhya:** só pela API Gateway (OAuth). Credenciais e nota modelo no painel (Configurações → Integrações → API Gateway); empresa padrão no mesmo cartão ou em `EMPRESA_PADRAO_CODEMP`.

## Painel admin (`apps/web`)

| Tela | Rota web | API |
|------|----------|-----|
| Login | `/login` | `POST /api/admin/auth/login` |
| Dashboard | `/painel` | — |
| Usuários | `/usuarios` | `GET /api/admin/users` |

Auth: `X-API-KEY` + `Authorization: Bearer <token>`.

## Loja (`apps/front`)

| Fluxo | Rota |
|-------|------|
| Login / cadastro PJ | `/entrar`, `/entrar/senha`, `/entrar/verificar` |
| Catálogo | `/`, `/busca`, `/produto/:id` |

SSR chama a API com `API_URL` + `API_KEY` (server-only).

## App mobile

- `POST /api/gateway/login?type=seller` — vendedor (Sankhya)
- `POST /api/gateway/login?type=b2b` — empresa (senha local)

Repo GitHub: `Social-Distribuidora/monorepo-b2b` (redirect de `api-b2b`).
