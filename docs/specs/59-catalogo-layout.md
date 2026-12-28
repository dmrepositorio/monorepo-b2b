# 59 — Catálogo do ERP: layout no design system

Parte visual da etapa 6 (issue #59). A parte "função" (carga por grupo e
produto) entrou no PR #82. Aqui a tela **Catálogo do ERP** passa a usar os
componentes do design system do painel (`@/components/ui`), sem mudar
comportamento.

## Contexto

A tela estava em HTML/CSS cru (`<button className="btn">`, `<input>` solto e
muito `style` inline), destoando das demais telas do painel, que já usam
`Button`, `Input`, `Label`, `NativeSelect`, `Badge`, `Switch`. A issue #62 diz
que o visual do painel segue a #34 (design system). Esta entrega alinha a tela
a essa convenção e aplica os pilares de UX do Guia Seguro.

Fica de fora (não muda o escopo da função já entregue): lista de produtos
carregados com busca, seletor de local por nome, UI da marca e gestão dos
grupos liberados. A marca segue prevista e inativa no painel.

## Pilares de UX aplicados

- **UX-003 / UX-016 (consistência):** mesmos componentes e aparência das outras
  telas do painel.
- **UX-007 (ação principal):** hierarquia por variante de botão (`default` para
  a ação principal, `outline` para as secundárias), não por cor avulsa.
- **UX-006 / UX-020 (feedback e progresso):** estado da carga como etiqueta
  (`Badge`) ao lado do texto.
- **UX-019 (carga cognitiva):** números em blocos legíveis, sem `style` inline.
- **UX-021 a UX-023 (sempre):** sem dados pessoais na tela; a ação irreversível
  ("Carga completa") mantém a confirmação; foco e teclado conferidos.

## Critérios

### CA-01: botões, campos e seleção no design system

Os botões, campos de texto e seletores usam `@/components/ui` (`Button`,
`Input`, `Label`, `NativeSelect`, `Badge`) e não resta `className="btn"`. Os
grupos de opção (radio) seguem nativos dentro de `<label>` — ver "Limites
aceitos".

**Prova:** `cd apps/web/src/pages/catalogo-erp && grep -q components/ui CatalogoErpPage.tsx && grep -q components/ui CargaEscopoCard.tsx && ! grep -E 'className="btn|<select|<button' CatalogoErpPage.tsx CargaEscopoCard.tsx && [ "$(grep -hE '<input' CatalogoErpPage.tsx CargaEscopoCard.tsx | wc -l)" = "$(grep -hE 'type="radio"' CatalogoErpPage.tsx CargaEscopoCard.tsx | wc -l)" ]`
sai 0 só quando as duas telas usam `@/components/ui`, não há `className="btn"`,
`<button>` nem `<select>` cru, e todo `<input>` cru é rádio (nº de `<input>` = nº
de `type="radio"`). Trocar `Button`, `NativeSelect` ou `Input` por nativo quebra
a prova.

### CA-02: comportamento inalterado

As ações (atualizar, carga completa com confirmação, reler saldo, salvar
locais, carga por grupo/produto) seguem iguais; nenhuma chamada de API muda.

**Prova:** `cd apps/web && ../../node_modules/.bin/vitest run src/pages/catalogo-erp`
→ todos os casos passam.

### CA-03: estado da carga como etiqueta

O estado da última carga aparece como `Badge` (`Atualizado`, `Carregando`,
`Falhou`) junto do texto, para leitura rápida.

**Prova:** `cd apps/web && ../../node_modules/.bin/vitest run src/pages/catalogo-erp/CatalogoErpPage.spec.tsx -t "Carregando|saldo"`
cobre os três estados (`Atualizado`, `Falhou`, `Carregando`) e confere que cada
um é um `Badge` (classe base `rounded-md` + variante), não texto solto. Trocar o
`Badge` por um `<span>` ou tirar um estado quebra o teste.

### CA-04: acessibilidade

Todo campo tem rótulo associado — explícito (`Label htmlFor` + `id`) nos campos
de texto e seleção, ou implícito (`<input>` dentro de `<label>`) nos grupos de
opção — e os controles são alcançáveis e operáveis por teclado.

**Prova:** `cd apps/web && ../../node_modules/.bin/vitest run src/pages/catalogo-erp`
resolve os campos pelo rótulo: `getByLabelText('Grupo')`,
`getByLabelText(/Código do produto/)`, `getByLabelText(/Códigos dos locais/)`,
`getByLabelText('Todos os locais')` e `getByLabelText('Por produto')`. Foco e
teclado ficam na conferência no navegador (seção abaixo).

### CA-05: tipos e regras

Tipos do painel compilam e o arquivo segue dentro do limite de tamanho.

**Prova:** `cd apps/web && ../../node_modules/.bin/tsc --noEmit -p tsconfig.app.json`
sai 0; `node scripts/ci/regras.mjs` diz "ok".

## Limites aceitos

- **Grupos de opção (radio) nativos.** "Por grupo / Por produto" e "Todos os
  locais / Só estes locais" seguem como `<input type="radio">` dentro de
  `<label>`. Não há componente de rádio no `@/components/ui`, e o aninhamento no
  `<label>` dá associação de rótulo acessível (os testes os alcançam por
  `getByLabelText`). Migrar para um primitivo novo fica para quando o design
  system ganhar um rádio.

## Conferência no navegador

A regra do projeto pede abrir a tela no navegador em computador e celular, nos
temas claro e escuro, e conferir acessibilidade. É uma conferência visual, não
um critério com comando; fica registrada aqui. Conferido no painel real (via
túnel para o ambiente do coringa), logado como admin:

- **Computador, claro e escuro:** a tela renderiza com os componentes do design
  system — etiqueta verde `Atualizado`, variantes de botão, `NativeSelect`, e o
  `Input` de "Códigos dos locais" que só aparece ao marcar "Só estes locais".
- **Teclado:** foco visível ao tabular até "Salvar"; os controles respondem.
- **Celular e tablet (390 / 768 / 1440, claro e escuro):** conferido em Chromium
  headless — a 390px o menu vira ☰, os blocos de número e a linha de botões
  quebram em várias linhas e os cartões empilham, igual nos dois temas.

A conferência visual do celular num aparelho físico fica a cargo da pessoa
responsável antes do merge. Um trilho E2E reutilizável (login pelo formulário,
stack isolada, Visual/Funcional/Rede/Persistência, nos moldes do Aponta) está
proposto na issue #84.
