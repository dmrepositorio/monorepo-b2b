# Criação de pedido no ERP — obrigatório, opcional e o que falta

Levantado no Sankhya de homologação (`SANKHYA_HML`) via `CACSP.incluirNota` e
`CACSP.incluirAlterarItemNota`, a mesma via que a API B2B usa.

**Método:** não deduzi por `NOT NULL` nem por leitura de gatilho. Criei um
pedido que funciona e depois **removi um campo de cada vez**, gravando de novo,
para ver qual o ERP recusa. Cada linha das tabelas abaixo é uma tentativa real.
Onde é opcional, conferi no banco **em que valor o campo ficou** quando omitido
— porque "aceita sem" não é o mesmo que "não faz falta".

---

## Atualização de 26/07/2026 — leitura do Swagger oficial

O Swagger da Sankhya está salvo em [`sankhya-swagger.json`](sankhya-swagger.json)
(67 endpoints). Ele confirmou que `POST /Pedidos` é o **mesmo** `CACSP.incluirNota`
que já usávamos — não havia API nova a adotar — e que **todos os campos
obrigatórios já estavam sendo enviados**. O problema nunca foi campo faltando.

O que faltava eram dois campos que nenhuma mensagem de erro do ERP cobra:

| Campo | Onde vai | Efeito |
|---|---|---|
| `INFORMARPRECO` | `nota.itens`, irmão de `item`, **cru** (não `{$:}`) | Decide **quem define o preço** |
| `IGNOREDESCPROMOQTD` | dentro de cada `item` | `'True'` congela o valor enviado contra desconto promocional |

**A pegadinha:** `INFORMARPRECO` só existe no payload da chamada **única**
(cabeçalho + itens juntos). Como mandávamos os itens à parte pelo
`incluirAlterarItemNota`, **não havia onde colocá-lo** — o ERP rodava no padrão,
em silêncio.

Por isso o `OrderService.create` passou a mandar tudo numa chamada só, com
`INFORMARPRECO = 'False'`: **quem define o preço agora é a tabela do ERP.**
`VLRUNIT`, `VLRTOT`, `VLRDESC` e `PERCDESC` deixaram de ser enviados — com
`INFORMARPRECO 'False'` eles não são obrigatórios, e mandá-los só brigaria com a
tabela.

Isso resolve o item #1 desta doc. Os detalhes estão em §2.3 e §5.

---

# 1. CABEÇALHO (`CACSP.incluirNota` → `nota.cabecalho`)

## 1.1 Obrigatórios — sem eles o ERP recusa

| Campo | O que é | Mensagem se faltar |
|---|---|---|
| `DTNEG` | Data da negociação | *"O campo 'Data de Negociação' é obrigatório!"* |
| `CODPARC` | Código do cliente (TGFPAR) | *"O parceiro deve ser diferente de zero"* |
| `CODEMP` | Empresa que vende | *"O campo 'Empresa' é obrigatório!"* |
| `CODTIPOPER` | TOP — tipo de operação (usamos **1000**, Orçamento de venda interno) | *"O campo 'Tipo de Operação' é obrigatório!"* |
| `TIPMOV` | Tipo de movimento (**'P'** = pedido) | *"Tipo de movimento não informado (TIPMOV)"* |

São **5**. Todos já enviamos.

## 1.2 Opcionais — o ERP aceita sem, mas atenção ao que vira

| Campo | O que é | Omitido, fica | Risco |
|---|---|---|---|
| `CODEMPNEGOC` | Empresa de negociação | **1** (copia CODEMP) | Nenhum |
| `DHTIPOPER` | Versão vigente da TOP | resolvido sozinho | Nenhum |
| `TIPFRETE` | Tipo de frete | **'S'** | Nenhum |
| `CODTIPVENDA` | Tipo de negociação (forma de pagamento) | **36** — o padrão do cliente | ⚠️ Muda o prazo sem avisar |
| `CODVEND` | Vendedor | **0** (`<SEM VENDEDOR>`) | ⚠️ Perde comissão e meta |
| `CODNAT` | Natureza da operação | **0** | ⚠️ Zera a classificação contábil |
| `CODCENCUS` | Centro de resultado | **0** | ⚠️ Zera o rateio |

**Os quatro últimos são o ponto de atenção:** o ERP não reclama, mas grava zero
(ou o padrão do cliente). É perda silenciosa. Nós já enviamos os quatro —
`CODNAT` = 6010101 e `CODCENCUS` = 1302007, valores tirados dos 64 pedidos
reais desse vendedor. **Confirmar se são os corretos para todos os casos.**

## 1.3 Não enviamos e os pedidos reais enviam

Medido nas 530 colunas da TGFCAB, comparando nosso pedido com os reais de
out/2025:

| Campo | O que é | Nos reais | O que perguntar |
|---|---|---|---|
| `DTPREVENT` | **Previsão de entrega** | 100% | Data digitada, prazo fixo (D+2) ou por região? |
| `AD_ORIGEM` | **Origem do pedido** (campo Social) | 100%, valor `'1'` | Qual valor para app do vendedor e qual para o B2B? |
| `CIF_FOB` | Quem paga o frete | `F` 84.553 · `S` 55.403 · `C` 45.154 · `R` 31.022 | Mandamos `'S'`; qual o certo? |
| `CODPARCTRANSP` | Transportadora | 53% preenchem | Vendedor escolhe ou é pela região? |

---

# 2. ITEM (`nota.itens.item`, na mesma chamada do cabeçalho)

## 2.1 Obrigatórios — o que enviamos hoje

Com `INFORMARPRECO = 'False'` a lista **encolheu**: o preço é decidido pelo ERP,
então os campos de valor deixaram de ser obrigatórios e deixaram de ser enviados.

| Campo | O que é | Observação |
|---|---|---|
| `CODPROD` | Código do produto | *"O produto deve ser informado."* se faltar |
| `QTDNEG` | Quantidade | *"O campo 'Quantidade' deve ser maior que zero."* |
| `CODVOL` | Unidade (PC, CX...) | *"O volume informado 'null' não é válido"* |
| `CODLOCALORIG` | Local de estoque de origem | A API busca o local de maior saldo |
| `IGNOREDESCPROMOQTD` | Congela o valor enviado contra desconto promocional | Mandamos `'False'` — não estamos mandando preço, então o promocional deve valer |

## 2.2 O que o ERP preenche sozinho

Medido no pedido de teste **3368396**, que subiu só com `CODPROD` e `QTDNEG`:

```
vlrunit 126.507 | precobase 126.507 | nutab 2453
percdesc 0      | vlrdesc 0         | vlrtot 253.01
```

Ou seja: `VLRUNIT`, `PRECOBASE`, `NUTAB`, `VLRTOT`, `VLRDESC` e `PERCDESC` são
todos resolvidos pelo ERP. **Isso encerra o antigo item #1 desta doc** — não
precisamos mais calcular a cadeia `CODTAB → NUTAB` na mão.

### ⚠️ Mas a hipótese antiga sobre `NUTAB` estava errada

A doc supunha `TGFPAR.CODTAB` → `TGFTAB` → `NUTAB`, com o exemplo
cliente 23639 → `CODTAB` 23 → `NUTAB` **985**.

O ERP **não** usou a 985. Usou a **2453**, que é `CODTAB` **0** — a tabela
*genérica*, vigente desde 17/11/2025. A tabela do cliente (985) é de 06/10/2020.

| NUTAB | CODTAB | Vigor |
|---|---|---|
| 985 | 23 (do cliente) | 06/10/2020 |
| **2453** | **0 (genérica)** | **17/11/2025** ← foi esta |

E nos pedidos reais desse mesmo cliente o `NUTAB` **varia por item** (1987, 455,
97, 2291, 120...). Conclusão: a escolha da tabela é **por produto**, não uma por
cliente.

### ✅ Resolvido: existe `SNK_PRECO`, a função de preço do próprio ERP

Descoberta em 26/07 ao vasculhar a API antiga: o Oracle da Social tem a function
padrão do Sankhya **`SNK_PRECO(P_CODTAB, P_CODPROD)`**. Ela reproduz o preço do
ERP exatamente:

| Produto | `SNK_PRECO(23, …)` | Cobrado pelo ERP |
|---|---|---|
| 142469 | 126,507 | **126,507** |
| 142471 | 107,2274 | **107,2274** |

O `23` é o `TGFPAR.CODTAB` do cliente. Ou seja: **a tabela do cliente vale sim**
— minha dedução anterior por `TGFEXC`/`TGFTAB` é que estava errada (dava
130,4196, que é o preço da tabela 0).

Isso destrava duas coisas que estavam bloqueadas:
1. Levar preço correto na carga offline, por tabela de cliente.
2. Incluir produto novo em rascunho já no ERP sem inventar preço (§7.2.1).

O `NUTAB 2453` gravado no item continua sem explicação — ele aponta para
`CODTAB 0` enquanto o preço veio da 23. Como o valor bate, é registro interno do
ERP e não muda o que fazemos.

O gatilho que validaria o preço — `TRG_CPND_TGFITE_VALVLRUNIT_SOC`, "Vlr. Unit
Validado?" — segue **DESABILITADO**.

## 2.3 Ainda não enviamos, e os pedidos reais enviam

| Campo | O que é | Nos reais |
|---|---|---|
| `ORIGEMBUSCA` | De onde veio o produto na busca | 100% |
| `AD_IDCONSULTA` | ID da pesquisa de produtos | 100% |
| `M3` | Metro cúbico (cubagem) | 100% |
| `AD_FLGVLRVALIDADO` | Marca "preço unitário validado" | 100% |

---

# 3. Regras condicionais — não são campos, são recusas situacionais

## 3.1 Conta de cobrança — **já nos barrou em produção de teste**
Gatilho `TRG_INC_UPD_TGFCAB_AGP_SOCIAL`. A regra é no cadastro do **cliente**:

- `AD_IMPRIMEBOL = 'S'` → precisa da conta de faturamento diário
- Senão → precisa de `AD_CODCTABCOBOLGP` (Banco Emissor de Boleto)
- `CODTIPVENDA = 493` → o cliente **não pode** ter imprime-boleto e precisa da
  conta de agrupamento

**Impacto medido:** dos 30.834 clientes ativos, **14.511 (47%) não passam.**
Dos cadastrados nos últimos 24 meses, só 45% conseguem comprar.

O gatilho libera quando `stp_get_codusulogado` é **7 ou 0**. Nosso usuário
técnico não é nenhum dos dois.

## 3.2 Transportadora nas vendas à vista
Gatilho `TRG_VAL_TRANSP_TIPNEG_SOCIAL`. Se `CODTIPVENDA` ∈ (11, 318, 319, 399,
403, 417, 486), então `AD_CODPARCREDESPACHO` só pode ser 1, 10000, 10001, 29708.

⚠️ **318 e 319 já aparecem na lista de pagamento que a API oferece.**

## 3.3 Bloqueios por cliente
- *"Venda a prazo bloqueada para o parceiro X"*
- *"Tipo de negociação X não autorizado para o cliente Y — ver Grupo autorização"*

Hoje `GET /negotiations` devolve as mais usadas, **sem filtrar por cliente**.
Perguntar se deve filtrar.

## 3.4 Limite de crédito
`LIMCRED` nasce zerado: só **11%** dos clientes dos últimos 24 meses têm limite.

## 3.5 Produto repetido no mesmo pedido — **importante para o rascunho**
Gatilho `TRG_COMPOUND_PRODREP_TGFITE`:

> *"ORA-20201: Pedido 3368398 com produto repetido: 142469"*

O mesmo `CODPROD` **não pode aparecer duas vezes** no pedido. Isso é inofensivo
num pedido montado de uma vez, mas **é praticamente garantido num rascunho**
editado ao longo de dias: o vendedor adiciona a mesma peça hoje e de novo amanhã.

👉 A API agrupa por `CODPROD` somando as quantidades antes de enviar. Vale
também mostrar no app, para o vendedor não achar que perdeu um item.

## 3.6 Agrupamento mínimo — `TGFPRO.AGRUPMIN`
> *"Produto 7 - LAMPADA NEOLUX - TESTE deve ser negociado em múltiplos de 5.0."*

O produto só pode ser vendido em saltos: 5, 10, 15. Quantidade quebrada faz o
ERP recusar **o pedido inteiro**. Normalmente é caixa fechada.

**Onde mora:** `TGFPRO.AGRUPMIN` (o valor) + `TGFPRO.USAIMPAGRUPMIN = 'S'` (se é
imposto). No produto 7: `AGRUPMIN` 5, `USAIMPAGRUPMIN` 'S'.

⚠️ **Não é o `MULTIPVENDA`**, que era o palpite óbvio — ele está nulo ou 1 em
todos os produtos ativos, inclusive no próprio produto 7 que foi recusado.

Escala na base:

| | |
|---|---|
| Ativos que impõem agrupamento | **6.136** |
| Desses, que giraram em 12 meses | **1.736** |
| Valores comuns | 2 · 10 · 4 · 5 · 20 · 50 · 25 · 8 |

Não é caso de borda. O app **precisa** levar `AGRUPMIN` na carga e travar a
quantidade na tela — senão o vendedor monta o pedido com 7, sai satisfeito, e o
erro só aparece na sincronização, dias depois, longe do cliente.

## 3.7 Produto sem custo na matriz
Gatilho `TRG_TGFITE_AD_GASTOVAR`:

> *"Não foi encontrado o preço de custo na Matriz [...] Informe ao Departamento
> de Compras para que o custo do Produto seja gerado."*

Recusa produto sem custo cadastrado. Atingiu o produto 7 (demo) no teste; em
produção pode atingir item novo recém-cadastrado.

---

# 4. Comportamentos do serviço que valem confirmar

| Assunto | Situação hoje | Perguntar |
|---|---|---|
| `VLRFRETE` | O `CACSP` **aceita e grava zero em silêncio** (testado nos 4 caminhos). Contornamos gravando por `saveRecord` depois. | Qual o caminho correto? |
| Valores de frete | 70.590 pedidos usam só **26 valores distintos**, todos redondos (7, 9, 5, 3, 11, 22) | Existe tabela de frete? |
| Confirmação | O pedido nasce em aberto (`STATUSNOTA = 'A'`). **Deixou de ser pendência:** esse é justamente o estado de rascunho no ERP — ver §7. `CACSP.confirmarNota` passa a ser a ação de "enviar". | — |
| Cabeçalho órfão | ✅ **Resolvido de graça pela chamada única.** Cabeçalho e itens entram na mesma transação: item recusado faz rollback de tudo. Medido — as 4 tentativas que falharam em 26/07 chegaram a consumir os NUNOTA 3368397–3368400, mas **nenhum deles existe na TGFCAB**. Antes, com o item numa segunda chamada, o cabeçalho sobrevivia sozinho. | — |

---

# 5. Resumo por prioridade

| # | Item | Tipo | Prioridade |
|---|---|---|---|
| ~~1~~ | ~~`NUTAB` / `PRECOBASE`~~ | Campo | ✅ **Resolvido** em 26/07 pelo `INFORMARPRECO` |
| 1 | Conta de cobrança no cadastro do cliente | Regra | **Alta** — barra 47% da base, e agora **também barra o rascunho** (§7). Comprovado: CODPARC 190 e 868 recusados |
| 2 | Usuário da integração (exceção 7/0 do gatilho) | Config | **Alta** — pode resolver 1 e o frete juntos |
| 3 | `CODNAT` e `CODCENCUS` fixos no código | Valor | **Alta** — confirmar se valem para todos os casos |
| ~~4~~ | ~~Idempotência no envio~~ | Fluxo | ✅ **Implementado** (§7.4) |
| 4 | Tabela genérica (`CODTAB` 0) em vez da do cliente | Regra | **Alta** — confirmar se é o esperado (§2.2) |
| ~~6~~ | ~~Limpar cabeçalho órfão~~ | Fluxo | ✅ **Resolvido** pela chamada única (§4) |
| 6 | Múltiplo de venda na carga diária | Campo | Média — senão o erro só aparece dias depois (§3.6) |
| 8 | `DTPREVENT` — previsão de entrega | Campo | Média |
| 9 | `AD_ORIGEM` — origem do pedido | Campo | Média |
| 10 | `CIF_FOB` — valor correto | Campo | Média |
| 11 | `CODPARCTRANSP` — transportadora | Campo | Média |
| 12 | Formas de pagamento filtradas por cliente | Regra | Média |

---

# 6. O que cada código significa

Consultado no cadastro do próprio ERP (TGFNAT, TSICUS, TGFTOP, TGFTPV, TGFPAR
e o dicionário de opções TDDOPC).

## 6.1 Códigos que a API envia fixos hoje

| Campo | Valor | Significa | Onde está cadastrado |
|---|---|---|---|
| `CODEMP` | **1** | SOCIAL DISTRIBUIDORA PEÇAS E ACESSÓRIOS (razão: SOCIAL DISTRIBUIDORA LTDA) | TSIEMP |
| `CODTIPOPER` | **1000** | ORÇAMENTO DE VENDA — INTERNO | TGFTOP |
| `DHTIPOPER` | **26/01/2023 10:38:30** | Versão vigente da TOP 1000 (ela tem 38 versões; 340 mil pedidos usam esta) | TGFTOP |
| `CODNAT` | **6010101** | RECEITA DE VENDAS DE MERCADORIAS | TGFNAT |
| `CODCENCUS` | **1302007** | DEPARTAMENTO DE VENDAS | TSICUS |
| `TIPMOV` | **'P'** | Pedido | — |
| `TIPFRETE` | **'S'** | **Incluso** (frete dentro da nota). O outro valor é `'N'` = Extra nota. Uso real: 216.151 com `'S'`, 1 com `'N'` | TDDOPC |

## 6.2 TOPs da família de pedido

| Código | Descrição | Situação |
|---|---|---|
| **1000** | ORÇAMENTO DE VENDA — INTERNO | ativa — é a que usamos |
| 1001 | ORÇAMENTO DE VENDA — EXTERNO | ativa |
| 1002 | LISTAGEM DE PEDIDO | ativa |
| 1003 | ORÇAMENTO COMPLEMENTAR — EXTERNO | ativa |

## 6.3 `CIF_FOB` — quem contrata o frete

| Valor | Significa | Uso real (TOP 1000) |
|---|---|---|
| `F` | **FOB** — contratação por conta do **destinatário** (o cliente) | 84.553 |
| `S` | **Sem frete** | 55.403 ← *é o que a API grava hoje* |
| `C` | **CIF** — contratação por conta do **remetente** (a Social) | 45.154 |
| `R` | Transporte próprio do **remetente** | 31.022 |
| `D` | Transporte próprio do **destinatário** | — |
| `T` | Terceiros | — |

⚠️ A API grava `'S'` (Sem frete) mesmo quando manda valor de frete. Isso é
contraditório e precisa ser definido.

## 6.4 `AD_ORIGEM` — campo customizado da Social

| Valor | Opção cadastrada | Uso real |
|---|---|---|
| `1` | **Ativa** | 215.795 pedidos |
| `2` | **Passiva** | — |

Ou seja: **venda ativa** (o vendedor procurou o cliente) x **venda passiva**
(o cliente procurou a empresa).

👉 Isso responde a pergunta do B2B: quando a **empresa compra sozinha** pelo
app, é venda **passiva** (`'2'`). Quando o **vendedor** monta o pedido, é
**ativa** (`'1'`). Confirmar com o responsável.

## 6.5 Tipos de negociação citados

| Código | Descrição |
|---|---|
| **60** | VENDA — 28 *(padrão que a API usa; 5,8 milhões de pedidos)* |
| 36 | VENDA — 28/56 *(o que o ERP assume se omitirmos o campo)* |
| 40 | VENDA — 30/45/60/75/90 |
| 305 | A VISTA DEPÓSITO BANCÁRIO |
| **493** | CONFORME TABELA *(tem regra própria — ver §3.1)* |

**Os "à vista" com regra de transportadora (§3.2):**

| Código | Descrição |
|---|---|
| 11 | À VISTA >= R$ 1.000,00 — 2% |
| 318 | À VISTA <= R$ 1.000,00 SD |
| 319 | À VISTA DINHEIRO |
| 399 | À VISTA >= R$ 3.000,00 — 3% |
| 403 | À VISTA >= R$ 4.000,00 — 10% |
| 417 | À VISTA <= R$ 1.000,00 SD |
| 486 | À VISTA >= R$ 5.000,00 — 5% |

Repare que vários embutem **desconto** (2%, 3%, 5%, 10%) — mais um motivo para
o preço não ser livre.

## 6.6 Transportadoras permitidas nas vendas à vista

| Código | Nome |
|---|---|
| 1 | SOCIAL DISTRIBUIDORA LTDA |
| 10000 | **RETIRAR NA SOCIAL** |
| 10001 | SOCIAL-REDESPACHO |
| 29708 | MERCADO LIVRE |

Faz sentido: venda à vista pressupõe retirada no balcão ou entrega própria.

## 6.7 `CODVOL` — unidade

Vem do cadastro do produto (`TGFPRO.CODVOL`), não é escolha nossa.
Exemplo: produto 142469 → **`PC`** (peça). A API já busca automaticamente.

---

---

# 7. Fluxo de rascunho offline (definido em 26/07/2026)

O vendedor trabalha na rua sem internet. Em vez de "clicar e enviar", ele
**salva rascunho**, edita ao longo do dia, e envia quando conectar. Vale igual
para o vendedor e para a empresa no B2B — os dois usam o mesmo app Flutter.

## 7.1 Por que híbrido (local **e** ERP)

Nenhum dos dois sozinho atende:

| | Offline | Sobrevive reinstalar o app | Cliente que trava no gatilho §3.1 |
|---|---|---|---|
| Só local (SQLite) | ✅ | ❌ | ✅ |
| Só ERP | ❌ | ✅ | ❌ |
| **Híbrido** | ✅ | ✅ (o que já subiu) | ✅ (fica local) |

Então: **rascunho local sempre**; quando houver rede *e* o cliente passar no
gatilho, o rascunho também sobe para o ERP como pedido em aberto.

## 7.2 Os três estados

```
  RASCUNHO LOCAL          RASCUNHO NO ERP            ENVIADO
  (SQLite, offline)       STATUSNOTA 'A'             DTFATUR preenchida
                          AD_OFFLINE  'S'            AD_OFFLINE limpo
        │                       │                        │
        │  POST /orders         │  PATCH  .../itens      │
        │  {uuid, revisao}      │  DELETE .../itens/:seq │
        └──────────────────────>└───────────────────────>┘
                                   POST .../confirmar
```

- **Rascunho no ERP** é o pedido não confirmado que já sabemos criar.
- **Enviar** = `CACSP.confirmarNota`. Existe e a API antiga já usa
  (`SankhyaHttpService.php:890`); não está no Swagger público.
- **Confirmado ≠ `STATUSNOTA 'L'`.** Medido: confirmar preenche a `DTFATUR` e o
  `STATUSNOTA` continua `'A'`. Bate com a base — 272.204 pedidos da TOP 1000
  estão em `'A'` com pendente `'N'`. Quem quiser saber se foi enviado olha a
  `DTFATUR`, não o status.

## 7.2.1 ⚠️ Por que editar item não é simétrico

Este foi o achado que mudou o desenho, e custou algumas tentativas.

`CACSP.incluirAlterarItemNota` **exige `VLRUNIT` e `VLRTOT`** e **não tem
`INFORMARPRECO`** — ele só existe no bloco `itens` do incluirNota. Medido, campo
a campo:

| Enviado | Resposta do ERP |
|---|---|
| sem preço nenhum | *"O campo 'Perc. desconto' deve ser informado."* |
| + `PERCDESC`/`VLRDESC` | *"O campo 'Preço' deve ser informado."* |
| + `VLRUNIT` 0 | *"O campo 'Total' deve ser informado."* |

Ou seja: para incluir item por essa via, **alguém tem que dizer o preço**. E nós
não sabemos calculá-lo. Tentei deduzir a tabela vigente por `TGFEXC`/`TGFTAB`:

```
minha dedução:  130,4196  (NUTAB 2308)
o ERP cobrou:   126,507   (NUTAB 2453)
```

A regra de escolha da tabela é do ERP. Reproduzi-la por fora significaria vender
por um preço que ele não reconhece — exatamente o que o `INFORMARPRECO 'False'`
foi adotado para evitar. E não há *serviço* que responda "qual o preço?":
`CentralVendaRapidaSP.simularValoresNota` calcula **imposto** e exige o
`vlrUnit` como entrada.

> **Atualização:** existe `SNK_PRECO(CODTAB, CODPROD)` no banco, e ela bate com
> o ERP na vírgula (§2.2). Com ela **dá para incluir produto novo** por esta via
> sem inventar preço. A assimetria abaixo pode ser eliminada — ainda **não
> implementei**, o código em produção segue refazendo o pedido.

**Daí a assimetria:**

| Operação | Como | Precisa inventar preço? |
|---|---|---|
| Alterar **quantidade** | `PATCH /orders/:n/itens` — reaproveita o `VLRUNIT` que o ERP já gravou | Não |
| **Remover** item | `DELETE /orders/:n/itens/:seq` (`excluirItemNota`) | Não |
| Incluir **produto novo** | `POST /orders` com **revisão maior** — refaz o pedido pelo incluirNota | Não |

Incluir produto novo refaz o pedido inteiro porque o incluirNota é a única via
em que o ERP precifica sozinho. O rascunho antigo é apagado
(`DatasetSP.removeRecord`) e nasce um NUNOTA novo — o `uuid` é que mantém a
identidade do rascunho, não o NUNOTA.

## 7.2.2 `uuid` + `revisao`

Só o `uuid` não resolve. Ele responde *"é o mesmo rascunho?"*, mas o servidor
precisa distinguir duas coisas que chegam idênticas:

| Situação | O que o app manda | O que o servidor faz |
|---|---|---|
| Caiu a rede, reenviei | mesmo `uuid`, **mesma** `revisao` | Devolve o pedido existente, `duplicado: true` |
| Vendedor editou offline | mesmo `uuid`, `revisao` **maior** | Apaga o rascunho e refaz no ERP |

Sem a revisão, o servidor teria que escolher entre nunca atualizar (perde a
edição) ou sempre refazer (cada timeout de rede viraria pedido novo).

## 7.3 O marcador: `AD_OFFLINE`

Sem marcador o rascunho fica **indistinguível de pedido real em aberto** — e
isso não é hipótese: a TOP 1000 já tem **96.588** pedidos em `STATUSNOTA 'A'` +
`PENDENTE 'S'`, ~24 mil por ano. Rascunho abandonado entrando aí contamina funil
e meta do vendedor.

Testei os candidatos:

| Campo | Veredito |
|---|---|
| `APROVADO` | ❌ **Não serve.** Está `'N'` em 801.357 de 801.358 pedidos da TOP 1000 — é o padrão de todos. E 3 gatilhos mexem nele. |
| `AD_TIPOPEDIDO` | Livre (0 preenchidos) |
| **`AD_OFFLINE`** | ✅ **Escolhido.** Já existe na TGFCAB, **0 preenchidos**, e o nome é exatamente o caso de uso. |

Gravação confirmada no pedido 3368401 via `saveRecord`:

```
saveRecord(AD_OFFLINE) OK  →  leitura: ad_offline = 'S'
```

Ao confirmar o pedido, limpar o `AD_OFFLINE`.

## 7.4 O que a API ganhou — ✅ implementado em 26/07/2026

| Rota | O que faz |
|---|---|
| `POST /orders` | Sobe o rascunho. Com `uuid`+`revisao`: reenvio devolve o existente, revisão maior refaz. Agrupa itens repetidos. Marca `AD_OFFLINE`. |
| `PATCH /orders/:n/itens` | Altera quantidade de um item (`{sequencia, quantidade}`). |
| `DELETE /orders/:n/itens/:seq` | Remove item. |
| `DELETE /orders/:n` | Descarta o rascunho (`DatasetSP.removeRecord`) e solta o `uuid`. Recusa pedido já enviado. |
| `POST /orders/:n/confirmar` | Confirma e limpa o `AD_OFFLINE`. |
| `GET /orders?rascunho=true` | Rascunhos do vendedor ou da empresa. |

Tabela local `order_submissions` (`uuid` único, `nunota`, `revisao`). A linha é
reservada **antes** de chamar o ERP: como a criação leva ~10s, gravar o vínculo
só no fim deixaria dois reenvios simultâneos criarem dois pedidos. `nunota` nulo
significa "envio em andamento" e devolve 409.

Se a gravação falhar, a reserva é solta — senão um erro de cadastro (cliente sem
conta de cobrança, produto sem custo) travaria aquele `uuid` para sempre.

### Regra de propriedade e escopo de escrita (`DELETE /orders/:n` e rotas irmãs)

Todas as rotas de escrita sobre um pedido existente (`DELETE /api/orders/:nunota`,
`PATCH /api/orders/:nunota/itens`, `DELETE /api/orders/:nunota/itens/:sequencia`,
`POST /api/orders/:nunota/confirmar`, além de `POST /api/orders/:nunota/pix` e
refazer rascunho por `uuid` em `POST /api/orders`) passam por duas travas **antes**
de qualquer alteração no ERP (`DatasetSP.removeRecord`, `incluirAlterarItemNota`,
`excluirItemNota` ou `confirmarNota`):

1. **Autenticação e permissão (`SessionGuard`):** exige sessão válida e a
   permissão `pedidos.criar` (`@RequirePermission(PERMISSOES.PEDIDOS_CRIAR)`).
   Papel (`perfil`), `codparc` (da `user_integrations` tipo `company`) e
   `codvendSessao` (de `user_sessions.codvend`) saem sempre da sessão/banco,
   nunca da requisição.
2. **Posse do pedido (`AcessoService.exigirPedidoEscrita`):** lê o pedido direto
   na `TGFCAB` (restrito a `TIPMOV = 'P'`) e valida quem pode operar:
   - **`empresa` (cliente B2B):** somente quando `TGFCAB.CODPARC` é igual ao
     `codparc` da sessão. Qualquer `nunota` de outro `codparc`, inexistente ou
     que não seja pedido (`TIPMOV <> 'P'`) devolve **HTTP 403** com mensagem
     neutra (`"Acesso negado."`), sem alterar o pedido e sem indicar se o
     `nunota` existe.
   - **`vendedor`:** somente quando o cliente do pedido está **na carteira atual**
     do vendedor (`daCarteira`: `TGFPAR.CODVEND`, `TGFPAR.CODASSESSOR` ou
     promotor). Cliente fora da carteira devolve **HTTP 403** (`"Acesso negado."`),
     mesmo que o vendedor tenha sido o `TGFCAB.CODVEND` de um pedido antigo (a
     leitura em `GET /api/orders/:nunota` continua permitindo abrir o histórico
     de pedidos vendidos por ele).
   - **`admin` / `gestor` (back office):** `admin` tem acesso integral; `gestor`
     não recebe `pedidos.criar` por padrão (barrado com **403** no `SessionGuard`).
3. **Somente rascunho em aberto (`OrderService.exigirRascunho`):** o `DELETE`
   (e as demais rotas de escrita) cobre **apenas rascunhos** (`TIPMOV = 'P'`,
   `AD_OFFLINE = 'S'` e `DTFATUR` vazia). Pedidos comuns em aberto no ERP
   (`AD_OFFLINE <> 'S'`) e pedidos já enviados/confirmados (`DTFATUR` preenchida,
   mesmo que `AD_OFFLINE` não tenha sido limpa) são recusados com **HTTP 400**.
4. **Auditoria (`AuditMiddleware` + `AuditInterceptor`):** toda escrita e toda
   recusa **403** ficam registradas em `audit_log` com `user_id`, `sid`,
   `perfil`, `codvend`, `codparc`, `metodo`, `rota`, `status`, `nunota` e `ip`.

### Ciclo verificado em homologação

| Passo | Resultado |
|---|---|
| Sobe rascunho com 142469 ×2 + ×3 e 142470 ×1 | Virou **um** item qtd 5 + o outro. Preços do ERP: 126,507 e 185,9616 |
| Reenvio, mesma revisão | Mesmo NUNOTA, `duplicado: true` — nada criado |
| `PATCH` quantidade 5 → 7 | Preço preservado em 126,507 |
| `DELETE` item 2 | Removido, total recalculado |
| Revisão 2 com produto novo | Refez em NUNOTA novo; o antigo **sumiu** (sem órfão) |
| `confirmar` | `AD_OFFLINE` limpo, `DTFATUR` preenchida |
| Editar depois de confirmado | Recusado com mensagem clara |

## 7.5 Quando o app chama cada coisa (definido em 26/07/2026)

```
compondo o pedido ...... salva LOCAL a cada item. Zero chamada à API,
                         online ou offline — é o que evita ir ao servidor
                         a cada toque.
                              ↓
saiu da tela + tem rede  POST /orders {uuid, revisao, itens}
                         Sobe como rascunho no ERP. NÃO confirma.
                              ↓
                         Continua editável: PATCH/DELETE de item, ou
                         POST /orders com revisão maior.
                              ↓
botão "enviar" ......... POST /orders/:nunota/confirmar
                         A partir daqui não edita mais.
```

Subir e confirmar são **eventos separados de propósito**: o vendedor precisa
poder rever o pedido — ou deixá-lo parado enquanto tira uma dúvida com o
cliente — sem que ele já tenha virado pedido de verdade.

Sem rede, o pedido simplesmente fica no SQLite e sobe na próxima vez que houver
sinal. Cliente que não passa no gatilho §3.1 nunca sobe, e fica só local.

## 7.6 Vendedor e empresa — o que muda

O mecanismo de rascunho **não ramifica**: `uuid`/`revisao`, `AD_OFFLINE`,
`PATCH`, `DELETE`, `confirmar` e a listagem valem igual para os dois. A empresa
lista os próprios rascunhos com `?customer_id=X&rascunho=true`.

A única diferença é **quem originou a venda**, no campo `AD_ORIGEM`:

| `origem` no POST | `AD_ORIGEM` | Significa |
|---|---|---|
| `"vendedor"` *(padrão)* | `'1'` | Ativa — o vendedor procurou o cliente |
| `"empresa"` | `'2'` | Passiva — o cliente comprou sozinho pelo B2B |

Verificado em 26/07: pedido 3368407 gravou `'1'`, o 3368408 gravou `'2'`.

### ⚠️ O B2B será o primeiro a gravar 'Passiva'

| Valor | Uso na TOP 1000 |
|---|---|
| `'1'` Ativa | 799.700 |
| `'2'` Passiva | **0** |

Quem hoje filtra `AD_ORIGEM = '1'` em relatório, meta ou comissão **vai deixar de
enxergar as vendas do B2B**. Avisar antes de subir para produção.

## 7.7 Pendências deste fluxo

- **Carga diária de produtos/preços** (próximo passo combinado): o app baixa a
  tabela completa antes de o vendedor sair, depois só sincroniza o delta. É isso
  que faz o preço do rascunho já ser o preço do ERP — some a divergência entre
  o que foi prometido ao cliente e o que o pedido grava. Precisa levar junto o
  **múltiplo de venda** (§3.6).
- **Rascunho abandonado**: definir prazo de expurgo dos `AD_OFFLINE = 'S'` que
  nunca viram pedido.
- **Cabeçalho órfão** (§4) fica mais provável com reenvio automático.

---

---

# 8. Consulta de produto e estoque (26/07/2026)

Rotas novas para a aba de estoque do app:

| Rota | Devolve |
|---|---|
| `GET /products?search=&codemp=&codparc=` | código, descrição, referência, marca, unidade, preço, disponível, agrupamento mínimo |
| `GET /products/:codprod?codemp=&codparc=` | o acima + complemento, NCM, grupo, características e **saldo por local/empresa** |

O `codparc` é opcional e serve só para o preço sair da tabela do cliente
(`SNK_PRECO`). Sem ele vale a tabela 0.

## 8.0 Só produto de revenda (`USOPROD = 'R'`)

Regra informada pelo Gilliard em 26/07/2026: o vendedor só vende o que é
revenda. Consumo, brinde e imobilizado não entram na vitrine, na busca por
peça nem na carga do app.

Aplicado em `syncProdutos`, `produtosPorFiltro`, `findProdutosPorReferencias` e
`findProdutosPorGrupos`. O detalhe por código (`findProdutoDetalhe`) ficou sem
o filtro de propósito: quem chega lá já veio de uma lista filtrada.

**A expectativa era que cortasse metade. Medido, corta 3%:**

| `USOPROD` (ativos) | Quantidade |
|---|---|
| **R — revenda** | **166.962** |
| C — consumo | 4.614 |
| I | 213 |
| S | 210 |
| B | 186 |
| outros 8 usos | 54 |
| **Total ativo** | **172.239** |

Se a metade que se espera vier de outro corte (sem preço, sem saldo, grupo
específico), esse critério ainda não está no código — vale medir antes.

## 8.1 O contrato é menor que o da API antiga — e não dá para crescer

A API antiga é da **JS Peças**. As consultas de produto dela não leem
`TGFPRO`/`TGFEST`: passam por views `vw_js_app_*` e pela tabela custom
`AD_APPPRODUTODETALHE`. Conferido em `ALL_OBJECTS` na base da Social:

| Estrutura | Existe? |
|---|---|
| `VW_JS_APP_PRODUTO`, `VW_JS_APP_ESTOQUE_DETALHE`, `VW_JS_APP_EMPRESA` | ❌ |
| `AD_APPPRODUTODETALHE`, `AD_SPECIFICATIONS`, `AD_FRAGAIMAGENSPRODUTOS` | ❌ |
| `AD_PARTNUMBER`, `AD_APLICACOES`, `AD_AGRUPADOR`, `AD_BENEFICIOS`, `CURVA` | ❌ |
| `FUNC_PRECO_JS_APP` | ❌ |
| **`SNK_PRECO`** | ✅ |

Portanto **imagens, part number, aplicações, categoria, promoção, garantia,
similares e veículos compatíveis não têm origem nesta base.** Não é query a
escrever — é dado ausente. Só entram se vierem de outra fonte (catálogo externo,
Fraga) que alguém precisa fornecer.

## 8.2 ⚠️ O saldo em homologação é fictício

Ao testar, o `disponivel` vinha igual ao `codprod`. Não é bug: é o dado.

```
214.801 de 214.924 linhas:  ESTOQUE = CODPROD
as outras 123:              ESTOQUE = CODPROD - RESERVADO
```

O `TGFEST.ESTOQUE` do homolog está preenchido com o código do produto. Qualquer
tela que mostre saldo vai exibir número absurdo **até apontar para produção** —
não vale gastar tempo investigando isso de novo.

O mesmo vale para `TGFEST.AD_DHALTEST`: todas as 214.924 linhas com a mesma data
(24/07/2026), marca da cópia. Por isso ele vai na resposta como informativo, e
**não** serve para decidir delta de sincronismo (§7.7).

---

## Nota sobre os testes

Este levantamento gravou **13 pedidos de teste** em homologação
(NUNOTA 3368358–3368370), a maioria sem itens, porque cada tentativa de omitir
um campo cria um cabeçalho. Somados aos 4 anteriores, são 17 pedidos de teste
na base de homologação. Podem ser apagados quando quiser.

**26/07/2026** — só **2** pedidos novos, ambos do cliente 23639:

| NUNOTA | O que é |
|---|---|
| **3368396** | ✅ Enviado sem preço — provou o `INFORMARPRECO = 'False'` |
| **3368401** | ✅ Frete 9 + `AD_OFFLINE = 'S'`; mandamos `valor_unitario` 999,99 e o ERP ignorou |

As 4 tentativas que falharam (§3.5, §3.6, §3.7) consumiram os NUNOTA
**3368397–3368400**, mas fizeram rollback — **nenhuma existe na TGFCAB**.
Confirmado por consulta; é a evidência do §4.

Os NUNOTA 3368391–3368395 que aparecem na faixa **não são deste levantamento**.

Na verificação do fluxo de rascunho (§7.4) sobraram mais dois, ambos
confirmados: **3368404** e **3368406**. O **3368405** foi apagado pelo próprio
teste de re-sincronização — que é justamente a prova de que o descarte funciona.

Também foram criados 2 pedidos recusados para o cliente 190 e 868, ao comprovar
a trava da conta de cobrança — esses nem chegaram a gravar.
