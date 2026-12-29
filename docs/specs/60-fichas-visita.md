# 60 — Fichas de visita

Segunda parte da etapa 7 (issue #60): a área **Fichas de visita**. As fichas são
o cadastro de cliente que o vendedor levanta em campo pelo aplicativo (o antigo
Google Forms "VISITAS CLIENTES SOCIAL DISTRIBUIDORA"); ficam só no Postgres, não
viram parceiro no ERP. O painel passa a filtrar as fichas, abrir o detalhe com as
fotos e explicar de onde elas vêm. As outras áreas da etapa 7 (mailing) ficam
para PR próprio.

## Contexto

O endpoint do painel já existe (`GET /admin/visit-registrations` e
`/admin/visit-registrations/:id`), mas a tela `FichasPage` só mostra uma tabela
crua: sem filtros, sem detalhe e sem fotos. Além disso o tipo do painel
(`seller_name`/`seller_code`) não bate com o que a API devolve hoje
(`vendedor: { codvend, nome }`), então a coluna de vendedor sai vazia.

Esta entrega:

- **Enxuga a lista no servidor:** a listagem parava de montar as URLs das fotos
  de todas as fichas (uma ida ao storage por foto, por linha). Passa a devolver
  só os campos da linha mais a **contagem** de fotos; as fotos ficam só no
  detalhe.
- **Alinha e refaz a tela:** vendedor correto, filtros (período, vendedor,
  CNPJ), um texto explicando a origem das fichas e o detalhe num **modal
  centralizado** com os dados e as fotos, tudo no design system.

Fichas têm dado pessoal (CNPJ, telefone, e-mail, responsável), então o acesso
exige a permissão `admin.fichas.ver` e a tela não expõe nada além do necessário.

## Pilares de UX aplicados

- **UX-003 / UX-016 (consistência):** botões, campos e tabela no design system.
- **UX-006 (feedback):** contagem de fotos e situação como `Badge`; estados de
  carregando/vazio/erro explícitos.
- **UX-009 (origem clara):** texto curto explicando que as fichas vêm do app.
- **UX-021 a UX-023 (sempre):** só o dado necessário na tela; rótulos
  associados aos filtros; detalhe navegável por teclado (foco no diálogo).

## Critérios

### CA-01: a lista é enxuta e o detalhe traz as fotos

`fichas()` devolve as linhas **sem** o array `fotos` e **com** `fotos_count`
(contagem); `ficha(id)` devolve a ficha **com** as fotos (cada uma com `url` e
`mime`). Antes, a lista montava as fotos de todas as fichas.

**Prova:** `cd apps/api && ../../node_modules/.bin/jest src/modules/admin/admin-fichas.spec.ts -t "enxuta|detalhe traz"`
→ a lista traz `fotos_count` numérico e nenhuma `fotos`; o detalhe traz o array `fotos` com `url`/`mime`.

### CA-02: sem a permissão, nega

Sem a permissão `admin.fichas.ver`, a lista e o detalhe respondem **403** e o
serviço não é chamado; com a permissão, respondem 200.

**Prova:** `cd apps/api && ../../node_modules/.bin/jest src/modules/admin/admin-fichas.spec.ts -t "nega sem permissão"`
→ lista e detalhe sem a permissão dão 403; com a permissão, 200.

### CA-03: a lista filtra por período, vendedor e CNPJ

A listagem monta o `where` com `seller_code`, `cnpj` (só dígitos, por prefixo) e
o período (`de`/`ate`, com `ate` inclusive), combináveis.

**Prova:** `cd apps/api && ../../node_modules/.bin/jest src/modules/admin/admin-fichas.spec.ts -t "filtra por"`
→ com um mock que aplica o `where` recebido sobre um conjunto misto, a resposta traz só a ficha que casa os três filtros, e o `where` tem o CNPJ só com dígitos e o período inclusivo.

### CA-04: o painel lista com vendedor, filtros e o texto de origem

`FichasPage` lista as fichas com o **vendedor correto** (nome e código) e a
contagem de fotos, tem os filtros (período, vendedor, CNPJ) e mostra o texto
explicando que as fichas vêm do aplicativo. Controles no design system.

**Prova:** `cd apps/web && ../../node_modules/.bin/vitest run src/pages/fichas/FichasPage.spec.tsx -t "lista|filtro|origem"`
→ a linha mostra o nome do vendedor e a contagem de fotos, há os campos de filtro rotulados, o texto de origem aparece e aplicar o filtro de CNPJ chama a API com o valor.

### CA-05: o painel abre o detalhe em modal com os dados e as fotos

Clicar numa ficha abre um modal centralizado (diálogo) que busca o detalhe e
mostra os dados (no bloco de duas colunas, com as Observações em linha inteira)
e as fotos numa faixa de miniaturas clicáveis. Clicar numa foto a amplia num
**segundo diálogo**, sem fechar o detalhe. Fechar volta à lista.

O jsdom não calcula layout, então o teste prova a **estrutura** (bloco de duas
colunas, Observações amplas, a faixa com várias fotos, a ampliação num segundo
diálogo distinto, o fechar). O visual — modal em paisagem, as colunas e a
rolagem horizontal da faixa — é conferido no navegador (ver "Conferência", com o
Impeccable como evidência).

**Prova:** `cd apps/web && ../../node_modules/.bin/vitest run src/pages/fichas/FichasPage.spec.tsx -t "detalhe"`
→ o detalhe abre com o bloco `ficha-dados` (duas colunas) e a Observação ampla, e com as três fotos como miniaturas na faixa `ficha-fotos`; ao fechar volta à lista. E clicar numa miniatura abre o diálogo "Foto da ficha" com a foto ampliada, enquanto o detalhe segue montado atrás (segundo diálogo, não a imagem embutida).

### CA-06: tipos e regras

Os tipos das três apps compilam e os arquivos seguem dentro do limite de
tamanho (a fatia de Fichas sai da `api.ts` para `lib/fichas.api.ts`, para não
crescer o arquivo antigo).

**Prova:** `cd apps/api && ../../node_modules/.bin/tsc --noEmit -p tsconfig.json && cd ../web && ../../node_modules/.bin/tsc --noEmit -p tsconfig.app.json && cd ../front && ../../node_modules/.bin/tsc --noEmit -p tsconfig.json && cd ../.. && node scripts/ci/regras.mjs`
compila as três apps (como o CI) e as regras dizem "ok".

## Limites aceitos

- **Envio pelo app não entra como teste de CI.** O aplicativo está em repo
  separado (`app-b2b`); o caminho app→API→painel é conferido no ambiente de dev
  (ver "Conferência"), não num teste automatizado daqui.
- **Fotos servidas pela API.** O detalhe usa as `url` que a API devolve
  (bucket de fichas); a tela só as exibe.

## Conferência no navegador e de ponta a ponta

A regra pede abrir a tela no navegador em computador e celular, nos temas claro
e escuro, e conferir acessibilidade; e a issue pede conferir o envio pelo
aplicativo de ponta a ponta. É conferência, não critério com comando.

- **Envio (dev):** a confirmar — exercer o `POST /visit-registrations`
  (multipart, com foto), como o app faz, e ver a ficha na lista e no detalhe.
- **Lista e filtros (computador e celular, claro e escuro):** a confirmar.
- **Detalhe em modal (claro e escuro):** a confirmar.
- **Impeccable no modal (desktop 1280 e celular 390):** sem achados. Rodado com
  `impeccable detect --cdp` sobre o modal aberto (detalhe, faixa de fotos e foto
  ampliada). Cobre o que o teste jsdom não alcança: o modal em paisagem, as duas
  colunas e a rolagem da faixa. (Um achado inicial de `line-length` no texto de
  origem foi corrigido com `max-width: 68ch`.)

A conferência num aparelho físico e pelo aplicativo real fica a cargo da pessoa
responsável antes do merge.
