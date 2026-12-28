# 60 — Páginas no rodapé da loja

Primeira parte da etapa 7 (issue #60): a área **Páginas**. As páginas
institucionais editadas no painel passam a poder aparecer no rodapé da loja,
em ordem definida pela pessoa responsável, com prévia antes de publicar. As
outras áreas da etapa 7 (mailing e fichas de visita) ficam para PRs próprios.

## Contexto

Hoje o painel cria e publica páginas em `/endereço`, mas o rodapé da loja só
lista links fixos no código. Esta entrega liga as duas pontas: o painel marca
quais páginas vão ao rodapé e em que ordem, e a loja lê essa lista por um
endpoint público. A edição ganha prévia do conteúdo e os controles tocados
migram para o design system (`@/components/ui`).

A migração de banco é aditiva (duas colunas com `DEFAULT`), então nada quebra
para quem já tem páginas. O filtro por marca não entra aqui (é de outra área).

## Pilares de UX aplicados

- **UX-003 / UX-016 (consistência):** botões, campos e interruptores da edição
  no design system, como as demais telas do painel.
- **UX-006 (feedback):** situação e presença no rodapé como `Badge` na lista.
- **UX-013 (prevenção de erro):** prévia do conteúdo antes de publicar.
- **UX-021 a UX-023 (sempre):** sem dados pessoais na tela; apagar mantém a
  confirmação; rótulos associados e teclado conferidos.

## Critérios

### CA-01: migração aditiva e schema

A migração `059` adiciona `no_rodape` e `ordem` à tabela `paginas` de forma
aditiva (`ADD COLUMN IF NOT EXISTS`, com `DEFAULT`), e o schema do Prisma
declara os dois campos.

**Prova:** `cd apps/api && grep -qE 'ADD COLUMN IF NOT EXISTS no_rodape' prisma/migrations/manual/059_paginas_rodape.sql && grep -qE 'ADD COLUMN IF NOT EXISTS ordem' prisma/migrations/manual/059_paginas_rodape.sql && grep -q no_rodape prisma/schema.prisma && grep -q ordem prisma/schema.prisma`
sai 0 só quando a migração traz as duas colunas de forma aditiva e o schema tem os campos.

### CA-02: o painel grava e lista, e nega sem permissão

Quem tem a permissão de gerenciar páginas grava `no_rodape` e `ordem` e os
recebe de volta na listagem; quem não tem é bloqueado com 403 e nada é criado.

**Prova:** `cd apps/api && ../../node_modules/.bin/jest src/modules/paginas/paginas.spec.ts -t "grava e lista|bloqueia"`
→ grava com os campos e lista de volta; sem permissão, responde 403 e não chama o `create`.

### CA-03: endpoint público do rodapé filtra e ordena

`GET /paginas/rodape` devolve só páginas publicadas e marcadas, na ordem
(`ordem` e depois título), sem o conteúdo — rascunho e página não marcada ficam
de fora.

**Prova:** `cd apps/api && ../../node_modules/.bin/jest src/modules/paginas/paginas.spec.ts -t "rodapé pública"`
→ a resposta traz só as duas publicadas e marcadas, na ordem, e exclui a não publicada e a não marcada.

### CA-04: a loja mostra as páginas marcadas no rodapé

O rodapé da loja lista as páginas marcadas (link para `/slug`), depois dos
links fixos e sem repetir um endereço que já seja fixo; sem páginas, mostra só
os fixos.

**Prova:** `cd apps/front && ../../node_modules/.bin/vitest run src/components/layout/Footer.spec.tsx`
→ a página marcada vira link `/slug`, um endereço já fixo não duplica, e sem páginas o rodapé segue com os fixos.

### CA-05: a edição tem rodapé, ordem e prévia

Na edição da página há o interruptor "Mostrar no rodapé da loja"; ligado, revela
o campo "Ordem no rodapé"; e a prévia mostra o conteúdo antes de publicar. O
salvar envia `no_rodape` e `ordem`.

**Prova:** `cd apps/web && ../../node_modules/.bin/vitest run src/pages/paginas/PaginaEditorPage.spec.tsx`
→ o interruptor revela a ordem, a prévia mostra o conteúdo e o salvar leva `no_rodape` e `ordem`.

### CA-06: tipos e regras

Os tipos das três apps compilam e os arquivos seguem dentro do limite de
tamanho (inclusive a `api.ts` do painel, que teve a fatia de Páginas extraída
para `lib/paginas.api.ts` para não crescer).

**Prova:** `cd apps/web && ../../node_modules/.bin/tsc --noEmit -p tsconfig.app.json && node ../../scripts/ci/regras.mjs`
sai 0 e as regras dizem "ok".

## Limites aceitos

- **Filtro por marca não entra aqui.** É de outra área da etapa 7; na SV a marca
  vem vazia no Sankhya, então segue previsto e fora desta entrega.
- **Rádios/checkbox nativos.** Não há componente de rádio no `@/components/ui`;
  os interruptores de sim/não usam o `Switch` do design system, com `Label`
  associado.

## Conferência no navegador

A regra pede abrir a tela no navegador em computador e celular, nos temas claro
e escuro, e conferir acessibilidade. É conferência visual, não um critério com
comando. Conferido em Chromium (Playwright) contra uma pilha descartável local
(Postgres em container com a migração 059, API e painel em dev, loja Next),
logado como admin:

- **Edição da página (390px, claro e escuro):** título, endereço, os
  interruptores "Publicada" e "Mostrar no rodapé da loja", o campo "Ordem no
  rodapé" (revelado quando ligado) e a prévia renderizam com os componentes do
  design system; no escuro o contraste se mantém.
- **Prévia (390px):** o botão "Pré-visualizar" abre o cartão com título e
  conteúdo da página antes de publicar.
- **Lista de páginas (1440 e 390px):** colunas Situação e Rodapé como `Badge`
  (`No rodapé · N` ou `—`) e "Editar" por linha. No celular a tabela rola na
  horizontal — padrão de todas as listas do painel (`.table-wrap`), não uma
  regressão desta entrega.
- **Rodapé da loja (390px):** as páginas marcadas entram na coluna "Ajuda"
  ("Quem somos") depois dos links fixos, e um endereço já fixo (`/privacidade`)
  não duplica.

Rótulos e teclado também estão cobertos pelos testes (`getByLabelText`, foco nos
controles). A conferência num aparelho físico fica a cargo da pessoa
responsável antes do merge.
