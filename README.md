# api-b2b — NestJS (padrão WMS / Força de Vendas)

Template para uma API que conversa com o Flutter em `app-forca-vendas`.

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
psql "$DATABASE_URL" -f prisma/migrations/manual/001_add_b2b_account_columns.sql
npx prisma generate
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

## Rodando local

```bash
cd api-b2b
cp .env.example .env
npm install
npm run start:dev
```

Depois:

```bash
curl -s http://localhost:8000/api/health
```

