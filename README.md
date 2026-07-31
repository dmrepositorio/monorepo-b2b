# b2b-monorepo — API NestJS (padrão `wms-monorepo`)

Monorepo **Nx + pnpm** da API B2B / Força de Vendas. O app Flutter continua em
`forca-vendas/app-forca-vendas` (repo irmão).

## Estrutura

```
apps/api/          # NestJS (porta 8000, prefixo /api)
packages/          # libs compartilhadas (futuro)
scripts/           # túnel Sankhya, proxy reverso, criar-admin
docker/            # entrypoint produção
docker-compose.yml # local: postgres + api
docker-compose.dokploy.yml
```

## Rodando local

```bash
cd api-b2b   # repo GitHub: Social-Distribuidora/api-b2b
cp apps/api/.env.example apps/api/.env
pnpm install
pnpm dev
```

Docker:

```bash
cp apps/api/.env.example apps/api/.env
pnpm docker:up
```

## Deploy

- **Dokploy:** compose `docker-compose.dokploy.yml` (porta **8000**)
- **HTTPS público:** proxy reverso na `wms-homolog` → `./scripts/b2b-reverse-proxy-install.sh`
- **Sankhya:** `./scripts/b2b-sankhya-mac-tunnel.sh -d` (VPN + Mac)

---

## Como autentica

- Envie `X-API-KEY: <valor>`
- `API_KEY` (env) aceita múltiplas chaves separadas por `|` (ex.: `key1|key2`)
- Rotas marcadas com `@Public()` (ex.: `GET /api/health`) não exigem chave.

## Endpoints

- `GET /api/health` (público)
- `GET /api/demo/sum?a=<int>&b=<int>` (protegido)

### Autenticação

- `POST /api/gateway/login?type=seller` — `{ username, password }`
- `POST /api/gateway/login?type=b2b` — `{ cgc_cpf, password }`

Resposta: `{ autorizado: true, usuario: {...} }` ou, quando a conta existe mas
ainda não pode entrar, `{ autorizado: false, motivo: "..." }`.

### Conta da empresa

- `GET /api/user/exists/:cpfCnpj`
- `POST /api/user` — `{ cgc_cpf, password }`
- `PUT /api/user/verify` — `{ cgc_cpf, code }`
- `PUT /api/user/regenerate/:cpfCnpj`
- `POST /api/user/password/redefine/:cnpj` → devolve `{ usuario: <id> }`
- `PUT /api/user/password/change/:id` — `{ code, password }`

O `code` é **string de 6 dígitos** (aceita zero à esquerda).

## Vendor x Company

| | vendor (`type=seller`) | company (`type=b2b`) |
|---|---|---|
| Senha | Sankhya (`MobileLoginSP.login`) | bcrypt em `users.password` |
| Cadastro | provisionado (seed em `user_integrations`) | `POST /api/user` |
| Vínculo ERP | `erp_sync_id`=CODUSU, `seller_code`=CODVEND | `erp_sync_id`=CODPARC |

A conta é sempre local (`users`); o `user_integrations` faz a ponte com o ERP.

## Banco

`prisma/schema.prisma` reflete a tabela criada pela API Laravel, mais 4 colunas
do fluxo de conta. Aplique uma vez:

```bash
psql "$DATABASE_URL" -f apps/api/prisma/migrations/manual/001_add_b2b_account_columns.sql
pnpm nx run api:prisma-generate
```

> As views `vw_js_app_*` da API antiga **não existem** no Sankhya da Social
> (`ORA-00942`), nem a tabela `AD_USUARIOEXTERNO`. Por isso a conta B2B passou
> a ser local e as consultas usam tabela padrão: `TGFPAR`, `TGFVEN`, `TSIUSU`,
> `TSIEMP`, `TSICUS`.

## Formato de resposta (wrapper)

Sucesso (sempre):

```json
{ "status": "success", "data": { "..." } }
```

Erro:

```json
{
  "status": "precondition_failed" | "bad_request" | "unauthorized" | "not_found" | "exception",
  "trace_id": "<uuid>",
  "show": true | false,
  "error": "<string ou array>"
}
```

## Rodando local (legado npm — use pnpm acima)

```bash
cd apps/api
cp .env.example .env
pnpm install   # na raiz do monorepo
pnpm dev
```

Depois:

```bash
curl -s http://localhost:8000/api/health
```

