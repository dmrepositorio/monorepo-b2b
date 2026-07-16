# api-b2b — NestJS (padrão WMS / Força de Vendas)

Template para uma API que conversa com o Flutter em `app-forca-vendas`.

## Como autentica

- Envie `X-API-KEY: <valor>`
- `API_KEY` (env) aceita múltiplas chaves separadas por `|` (ex.: `key1|key2`)
- Rotas marcadas com `@Public()` (ex.: `GET /api/health`) não exigem chave.

## Endpoints

- `GET /api/health` (público)
- `GET /api/demo/sum?a=<int>&b=<int>` (protegido)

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

