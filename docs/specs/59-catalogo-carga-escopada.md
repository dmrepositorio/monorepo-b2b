# SPEC: carga do catálogo por código, grupo e marca

Issue #59 (etapa 6), parte "função". Hoje o único disparo de carga é completa ou alterações, e a carga completa apaga tudo que não veio (`sincronizado_em < inicio`). A etapa pede carregar **um escopo** — um produto, um grupo ou uma marca — sem mexer no resto do espelho.

Esta entrega estende o `CargaProdutosService` (criado em #80) com a carga por escopo e liga o painel a ela. O **layout novo e a auditoria da Impeccable ficam para o PR seguinte** (PR C). A gestão de quais grupos são liberados também fica fora: aqui a carga só respeita a lista.

## Carga por escopo
Um escopo é **um** entre: `codprod`, `codgrupoprod` ou `marca`. A carga:
1. Lê do ERP só os produtos do escopo (CODPROD, CODGRUPOPROD na subárvore do grupo, ou MARCA), filtrados por ativo de revenda e grupos liberados (`entra`), e grava com `gravarPagina`.
2. Remove **só dentro do escopo** o que não veio nesta rodada: `DELETE ... WHERE origem = ? AND <coluna do escopo> AND sincronizado_em < inicio`. Nunca a limpeza global.
3. Não mexe nos marcos da carga completa/alterações (`marco`, `completa`, `parcial`): o escopo é avulso.
4. Roda sob o mesmo mutex (uma carga por vez) e reporta `lidos`, `gravados`, `removidos`, `erro`, com `tipo: 'escopo'`.

Marca entra **prevista, porém inativa**: o caminho de carga por marca funciona no back, mas o painel não oferece o filtro de marca enquanto a marca estiver vazia no ERP da SV.

### CA-01: recarregar um grupo não altera nem remove os demais
Com o espelho tendo produtos do grupo liberado G e de outro grupo H, uma carga de escopo `{ codgrupoprod: G }` em que o ERP devolve os de G com um a menos: os de G são gravados, o que saiu de G é removido, e nenhum produto de H é gravado ou removido. A remoção usa a condição de escopo e `sincronizado_em < inicio`, não a limpeza global.

**Prova:** `cd apps/api && ../../node_modules/.bin/jest carga-escopo --maxWorkers=2`

### CA-02: recarregar um produto só mexe nele
Carga de escopo `{ codprod: P }`: só P é lido, gravado ou removido; a remoção é restrita a `codprod = P`.

**Prova:** `cd apps/api && ../../node_modules/.bin/jest carga-escopo --maxWorkers=2`

### CA-03: a carga escopada respeita os grupos liberados
Escopo de grupo fora dos liberados é negado (nada é lido nem removido). Produto ou marca de grupo não liberado não é gravado (filtro `entra`).

**Prova:** `cd apps/api && ../../node_modules/.bin/jest carga-escopo --maxWorkers=2`

### CA-04: o andamento reporta lidos, gravados, removidos e erros do escopo
O `ver()` e o `StatusEspelho` da carga escopada trazem os quatro contadores e `tipo: 'escopo'`, como nas outras cargas.

**Prova:** `cd apps/api && ../../node_modules/.bin/jest carga-escopo --maxWorkers=2`

### CA-05: o endpoint aceita o escopo e nega escopo inválido
`POST /erp/catalogo/espelho` aceita um entre `codprod`, `codgrupoprod` e `marca`; mais de um escopo, ou escopo junto de `completa`/`estoque`, é recusado com 400.

**Prova:** `cd apps/api && ../../node_modules/.bin/jest catalogo-erp.controller --maxWorkers=2`

### CA-06: o painel dispara a carga por escopo
Na página do catálogo, o usuário escolhe o grupo **pelo nome** (entre os liberados) ou informa o código do produto, dispara a carga do escopo e vê o andamento (lidos/gravados/removidos), com o botão bloqueado enquanto uma carga roda.

**Prova:** `cd apps/web && ../../node_modules/.bin/vitest run src/pages/catalogo-erp --maxWorkers=2`

### CA-07: tipos e regras passam
Tipos da API e do painel compilam; nenhum arquivo novo passa de 500 linhas nem faz o `CargaProdutosService` passar do limite.

**Prova:** `node scripts/ci/regras.mjs && cd apps/api && ../../node_modules/.bin/tsc --noEmit -p tsconfig.json`

## Fora desta entrega
O layout novo da tela e a auditoria da Impeccable (PR C). A lista dos produtos carregados com busca, o seletor de local por nome e o filtro por marca no painel (PR C). A tela para gerenciar quais grupos são liberados. Carga por "alterações de um grupo" (o escopo aqui é sempre uma releitura do escopo inteiro).
