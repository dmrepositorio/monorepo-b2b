# Migração da API antiga (Laravel) para esta API (NestJS)

Inventário da `forca-vendas/api-forca-vendas` e o que já foi portado.

---

## 1. O que a API antiga é

Ela **não é dona dos dados**. É uma fachada HTTP sobre o **Sankhya (MGE)**: quase
todo endpoint vira uma chamada JSON ao ERP, e o Oracle é acessado por **SQL cru
tunelado por HTTP** (`DbExplorerSP.executeQuery`) — não há conexão Oracle direta.

O único dado próprio é o Postgres local (`users` + `user_integrations`), que
guarda o vínculo comercial do vendedor (CODVEND/CODEMP) que **o Sankhya da
Social não tem**.

| Métrica | Valor |
|---|---|
| Rotas sob `/api` | ~103 (v1 + v2), ~8 mortas |
| Controllers | 39 |
| Services | 37 |
| Repositories | 76 (31 bindings ativos) |
| Serviços Sankhya usados | 26 |
| Testes de regra de negócio | **zero** |

---

## 2. Achado que muda o plano

O relatório listava "as views `vw_js_app_*` podem não existir" como risco.
**Sondei o Sankhya da Social e está confirmado — elas não existem:**

```
select count(1) from all_views where lower(view_name) like 'vw_js%'  ->  0
```

| Objeto | Situação |
|---|---|
| `VW_JS_APP_USUARIOEXTERNO` | ORA-00942 — não existe |
| `AD_USUARIOEXTERNO` | ORA-00942 — **não existe** |
| `VW_JS_APP_EMPRESA` | ORA-00942 — não existe |
| `VW_JS_APP_CARTEIRA_CLIENTE` | ORA-00942 — não existe |
| `TGFPAR.AD_ORIGEMAPP` | ORA-00904 — coluna não existe |
| `TGFEMP.CEP` / `AD_CODCENCUS` | ORA-00904 — não existem |
| `CODEMP 22` (fallback hardcoded) | não existe no TSIEMP |
| `TGFPAR`, `TGFVEN`, `TSIUSU`, `TSIEMP`, `TSICUS`, `TGFEMP` | OK |

**Consequência:** o cadastro e o login B2B da API antiga **não funcionam neste
ambiente** — não há como ler (view ausente) nem gravar (tabela ausente) o
usuário externo. O mesmo vale para a atribuição de vendedor por proximidade de
CEP, que depende de `VW_JS_APP_EMPRESA` e cai num `CODEMP 22` inexistente.

Guardar a conta localmente não foi preferência de arquitetura: é a única forma
de o fluxo funcionar.

---

## 3. Domínios da API antiga

| Domínio | Endpoints | Fonte | Usado pelo app? | Portar |
|---|---:|---|---|---|
| **Auth / Conta B2B** | 12 | `MobileLoginSP` + view/tabela ausentes + Postgres | Sim | ✅ **feito** |
| Produtos (v1+v2) | 19 | `vw_js_app_produto`, `AD_APPPRODUTODETALHE`, Fraga | Sim (v2 é a viva) | Alta |
| Pedidos | 15 | `VW_JS_APP_PEDIDO`, `TGFCAB`/`TGFITE`, `CACSP.*` | Sim (núcleo) | Alta |
| Clientes / Endereço | 15 | `TGFPAR`, `TSIEND/TSIBAI/TSICID`, `PesquisaCepSP` | Sim | Média |
| Pagamentos (FixPay/PIX) | 8 | API Checkout + `AD_PAGAMENTOPEDIDOAPP` | Sim | Alta |
| Catálogo de referência | 15 | `TGFREG`, `TSICID`, `TGFMAR`, `TGFNAT`… | Parcial | Baixa/Média |
| Empresa / Vendedor | 5 | `VW_JS_APP_EMPRESA`, `TGFVEN`, `TGFEMP` | Sim | Média |
| Frete | 7 | `AD_UDKFCO` + ActionButtons 950/951/466 | Sim | Alta |
| Veículo / Fraga | 6 | `ad_vehicle*` + Fraga GraphQL | Sim | Média/Alta |
| Mensageria (Neppo) | 1 | API Neppo | Sim | Baixa |
| Painel web (Inertia/LDAP) | ~10 | LDAP + Postgres | **Não** | ❌ descartar |

---

## 4. Ordem sugerida das próximas ondas

0. **Fundação** — já existe: cliente Sankhya + camada de query em
   `src/modules/sankhya/`. Falta o gerador de paginação Oracle
   (`OFFSET … FETCH NEXT`) quando entrarem listagens.
1. **Catálogo + Empresa/Vendedor** — só leitura, exercita todos os canais.
   `OperationService`/`NegotiationService` são pré-requisito de pedidos.
2. ~~Auth + conta B2B~~ — **feito**.
3. **Clientes + Endereço + Veículo/Fraga** — alimentam os seletores do app.
4. **Produtos** — v2 primeiro (é a superfície viva); é dependência dura de pedidos.
5. **Pedidos + Liberações** — maior risco de regressão financeira.
6. **Pagamentos** — por último: falha aqui é irreversível (cobrança).

> Antes de cada onda: gravar request/response reais da API atual para diff.
> Não há um único teste cobrindo regra de negócio no projeto antigo.

---

## 5. Armadilhas a não repetir

**`ResponseInterceptor` re-executa a requisição inteira.** Middleware global que,
em 401/403, renova o token e chama `app()->handle($request)` de novo. POSTs não
idempotentes podem executar **duas vezes** (pagamento FixPay gerado 2×, segundo
e-mail de cadastro). Um `X-API-KEY` inválido dispara login no Sankhya. **Não portar** —
retry pertence ao cliente HTTP.

**Valores hardcoded que decidem negócio** — inventariar antes de cada onda:

| Valor | Onde | Efeito |
|---|---|---|
| `codemp = 22` + faixa CEP `[20000,80000)` | `ExternalUserService` | Filial/vendedor do B2B — **CODEMP 22 não existe** |
| Negociação `11` (dinheiro) | `PaymentService` | Re-simulação de preço sem juros |
| TOP `1018` para origem B2B | `OrderController` | Todo pedido B2B |
| Frete grátis se `vlrnota - vlrfrete >= 1500` | `ShippingService` | Aplicado só a `$shipping[0]`, query **sem ORDER BY** |
| `cab.ad_digitalorigemapp = 'B2B'` | `ProductSnkRepository::findPrices` | Fallback de 1 chamada ao ERP **por produto** |
| ActionIDs `950`, `951`, `466`, `892` | frete e PIX | `466` sem documentação |
| Sufixo `.jspxsnk02` no Cookie JSESSIONID | 4 lugares (o `DbExplorer` não usa) | Trocar de nó quebra metade das chamadas |

## 5.1 Paridade de contrato com o app

O app é intolerante a desvio. Verificado em `lib/core/data/datasources/rest_client.dart`
e nos models de `lib/modules/auth/data/models/`:

| Regra | Onde | Consequência de errar |
|---|---|---|
| `statusCode != 200 && != 230` → `ServerException` | `rest_client.dart:_handleRequest` | **HTTP 201 quebra o login.** Todo POST precisa de `@HttpCode(200)` |
| `empresa.nomefantasia/razaosocial/cgc` são `String` não-nulável | `company_model.dart` + `company.dart` | `TypeError` — e como `TypeError` estende `Error`, não `Exception`, o `catch` do repositório **não pega**: trava sem mensagem |
| `codusu`, `codvend`, `codemp`, `codcencus`, `codcencuspai` passam por `num.parse` | `user_model.dart`, `result_center_model.dart` | Null derruba o parse |
| `customer.cliente` e `customer.ativo` são `bool` não-nulável | `customer.dart` | `TypeError` |
| `error` pode ser `{campo:[msgs]}` | `rest_client.dart:_handleError` | Faz `join('\n')` — o mapa precisa chegar inteiro |
| Validação → **HTTP 412** | `ResponseFactory::preconditionFailed` | Muda o título exibido |

Campos que o app lê com default e portanto são opcionais: `ad_produdorrural`,
`ad_orgaopublico` (`?? false` — e **nenhuma das duas colunas existe** no TGFPAR
desta base), `fornecedor`, `classificms` (nuláveis).

**Divergências que eu introduzi e corrigi** (diff antiga × nova × app):

- `nomeusu` vinha do nome local; a antiga usa `$snk->nomeusu ?? Str::upper(erp_username)`
  — ERP primeiro. O vendedor via "Gilliard Damaceno" onde via "GILLIARD.DEV".
- `email` com a mesma precedência invertida — e o e-mail alimenta o
  `isGoogleTestingAuth` do `menu_cubit.dart`, que liga/desliga filtro de busca.
- `codvend` usava `??`, que aceita `0` como válido. **7121 clientes têm
  CODVEND = 0** no TGFPAR, então o fallback nunca disparava. Agora usa `||`.
- Login B2B podia responder `200 autorizado:true` com `empresa.cgc = null` →
  crash não-capturável no app. Agora aborta com 400, como a antiga.
- `BadRequestException({campo:[msgs]})` perdia o mapa: o filtro lia só
  `resp.message`/`resp.error` e mandava "Bad Request Exception".
- Throttle global de 60/min (a antiga usa 12000/min) estrangularia o uso normal.
- `nomeparc` sem Title Case (a antiga aplica `mb_convert_case`).

**Bugs do original já corrigidos aqui:**

- `code` validado como `integer` rejeitava os ~1% de códigos com zero à esquerda
  que o próprio sistema gerava — o usuário recebia um código que a API recusava.
  Aqui é string com `/^\d{6}$/`.
- `/user/verify` e `/user/regenerate` não tinham throttle nenhum (força bruta em
  10⁶ combinações). Aqui têm.
- CPF/CNPJ mascarado ia cru para o SQL (não achava o cliente **e** era superfície
  de SQL injection). Aqui normaliza e escapa.
- Token do Sankhya lido no construtor estourava `TypeError` em cold start.
  Aqui a sessão é preguiçosa.

---

## 6. O que não portar

- `routes/web.php` + `routes/auth.php` — painel Inertia/Breeze, LDAP, telas de
  perfil e tokens. Nada disso é usado pelo app.
- `GET /api/gateway/token` — sempre devolve 400: o `.env` não tem nenhuma
  variável `GATEWAY_*`.
- `RequestService` e `SankhyaService` — os próprios arquivos estão marcados como
  obsoletos; foram substituídos por um cliente único.
- `SellerSankhya`, `CustomerEntity`, `findWithPassword` — código morto confirmado.
