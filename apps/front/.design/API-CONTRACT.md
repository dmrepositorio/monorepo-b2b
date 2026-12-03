# Contrato da API — o que o front precisa saber

API NestJS no mesmo repositório (`../src`). Base local `http://localhost:8000/api`
(Swagger em `/api/docs`, só fora de produção).

## Regras que valem para TODAS as chamadas

1. **Dois cabeçalhos.** `X-API-KEY` em tudo; `Authorization: Bearer <jwt>` nas rotas com
   sessão. A API key **nunca** pode ir para o browser — todo acesso do cliente passa
   pelos route handlers do Next, que rodam no servidor.
2. **Envelope.** Sucesso é `{ "status": "success", "data": <payload> }`. Sempre
   desembrulhar `data`.
3. **Erro de validação é HTTP 412**, não 400:
   `{ status, trace_id, show, error }` — e `error` é **string OU `{ campo: [msgs] }``.
   Tratar os dois; o mapa alimenta os erros de campo do formulário.
4. **`forbidNonWhitelisted`** — mandar um campo a mais no body derruba a request com 412.
   Enviar exatamente os campos do DTO.
5. **POST devolve 200**, não 201.
6. **Paginação é por cursor**: `depois_de` na entrada, `proximo` na saída (nulo = acabou).
   Não existe total nem número de páginas.

## Público (só `X-API-KEY`, sem sessão)

| Rota | Devolve |
|---|---|
| `GET /api/public/products?search&depois_de&limit&codemp?&codgrupoprod?` | `{ proximo, produtos[] }` — **sem preço e sem saldo** (sem `preco`, `codtab`, `disponivel` e `unidades[].disponivel`) |
| `GET /api/public/products/:codprod?codemp?` | produto + `imagens[]`, `grupo`, `caracteristicas` — **sem preço e sem saldo** (sem `disponivel`, `unidades[].disponivel` e `estoque_por_local`) |
| `GET /api/companies` | `{ empresas: [{ codemp, nome, razao_social, cnpj }] }` |
| `GET /api/product-groups?grau&codgrupai` | `{ grau, categorias: [{ nome, codigo, codigos[] }] }` — padrão GRAU 2 |

Produto na listagem pública:
```jsonc
{ "codprod": 16114, "descrprod": "...", "referencia": "HF01", "marca": "HIPPER FREIOS",
  "unidade": "PC", "agrupamento_minimo": 2,
  "imagem": "https://storage-s3.../Img_Produtos/16114_1.png" }   // null é o caso comum (~66%)
```

## Autenticado (`X-API-KEY` + Bearer)

| Rota | Observação |
|---|---|
| `POST /api/gateway/login?type=b2b` | `{ cgc_cpf, password }` → `{ autorizado, token, usuario }`. Credencial errada = **400**, não 401 |
| `GET /api/gateway/me` | `{ id, nome, email, perfil, codvend, permissoes[] }` |
| `GET /api/products?codemp&search&codparc&codgrupoprod&depois_de&limit` | igual ao público **+ `preco`, `codtab` e saldo (`disponivel`)** |
| `GET /api/products/:codprod?codemp&codparc` | idem, com preço e saldo (`disponivel`, `unidades[].disponivel`, `estoque_por_local[]`) |
| `GET /api/plate/:placa` | `{ placa, marca, modelo, ano, ... }` — **consulta paga**, cache 24h |
| `GET /api/catalog/parts?marca&modelo&ano&codemp` | peças por veículo |
| `GET /api/negotiations?seller_id&limit` | **condições de pagamento** → `codtipvenda` |
| `GET /api/orders?customer_id&limit&rascunho` | lista de pedidos |
| `POST /api/orders` | cria o **rascunho** no ERP |
| `PATCH /api/orders/:nunota/itens` | `{ sequencia, quantidade }` — só quantidade |
| `DELETE /api/orders/:nunota/itens/:sequencia` | remove item |
| `POST /api/orders/:nunota/confirmar` | envia de verdade |
| `GET /api/dashboard/company?customer_id` | limite de crédito, valor em aberto |

O login devolve, dentro de `usuario`:
`customer: { codparc, codtab, codvend, ... }` (é de onde saem `codparc` e `codvend`) e
`empresa: { codemp, ... }`.

## Pedido — as armadilhas

```jsonc
POST /api/orders
{ "uuid": "<uuid v4 gerado no client>",   // idempotência: reenviar devolve duplicado:true
  "revisao": 1,                            // maior = edição; igual/menor = reenvio de rede
  "origem": "empresa",
  "codparc": 12345, "codvend": 45, "codemp": 1,
  "codtipvenda": 7,                        // OBRIGATÓRIO — vem de /api/negotiations
  "tipfrete": "S",
  "itens": [{ "codprod": 142469, "quantidade": 6 }] }
```

- **O preço quem define é o ERP** (`INFORMARPRECO:'False'`). `valor_unitario` é aceito e
  **descartado**. Não mandar.
- **Não existe desconto nem observação** — nem no cabeçalho nem no item.
- **`agrupamento_minimo`**: quantidade fora do múltiplo faz o ERP **recusar o pedido
  inteiro** no envio. O stepper tem que travar antes.
- Itens do mesmo `codprod` são somados automaticamente.
- Envio em andamento com o mesmo uuid devolve **409**.

Resposta: `{ nunota, numnota, dtneg, codparc, nomeparc, valor, status, status_desc,
pendente, rascunho, itens[], duplicado, avisos[], bloqueado }`.
`avisos[]` são do ERP (ex.: retido por crédito) — mostrar, não tratar como erro.

## Não existe na API (não inventar)

Cashback · desconto do Pix · "total sem desconto" · badge PROMO · favoritos ·
facets de marca com contagem · ordenação por preço/estoque · total de resultados ·
banners/campanhas · newsletter · notificações · busca massiva · dimensões do produto ·
produtos similares · códigos externos por produto.

Onde o design mostra um desses, renderizar sem ele e deixar um comentário curto dizendo
que falta endpoint — não preencher com mock.
