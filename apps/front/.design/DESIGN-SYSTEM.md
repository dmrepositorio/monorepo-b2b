# Design system — Social Distribuidora B2B

Extraído das 5 telas do Claude Design (projeto `38d5bb95-181c-4a45-aedd-f4b3d07ac661`).
Os valores abaixo são os do design, não aproximações. As 5 telas usam exatamente os
mesmos tokens; qualquer divergência entre elas está anotada.

## Cores

| Token | Hex | Uso |
|---|---|---|
| `accent` | `#EB5A0E` | laranja da marca; botões primários, links, destaques |
| `accent-hover` | `filter: brightness(.94)` | hover de botão preenchido |
| `accent-soft` | `#FDF0E7` | fundo de pílula/badge laranja |
| `accent-ink` | `#C24A08` | texto sobre `accent-soft` |
| `bg` | `#F2F1ED` | fundo da página |
| `card` | `#FFFFFF` | fundo de card, header, tabela |
| `line` | `#E7E4DD` | borda de card e header |
| `line-strong` | `#E0DDD4` | borda de input, botão secundário |
| `line-soft` | `#EFEDE7` | divisória entre linhas de tabela |
| `ink` | `#171A1E` | texto principal |
| `ink-2` | `#3A3F45` | texto secundário, ícone de controle |
| `muted` | `#8A8578` | label, texto de apoio |
| `muted-2` | `#98917F` | ícone dentro de input, código/meta |
| `muted-3` | `#948E82` | subtítulo do logo |
| `disabled` | `#C9C4BA` | ícone/paginação inativa |
| `dark` | `#1D2127` | barra de busca (faixa escura sob o header) |
| `dark-2` | `#14171C` / `#15181D` | fundo do login, footer |
| `success` | `#0F8A4D` | preço total, estoque, Pix |
| `success-2` | `#0FA45C` | bolinha de status, selo de segurança |
| `danger` | `#E0343C` | remover, favorito ativo |
| `danger-soft` | `#FDECEC` | hover do botão remover |
| `warn` | `#C28A08` / bg `#FDF6E7` / borda `#F0DCB0` | aviso (termos do cashback) |
| `warm-1` | `#F7F6F2` | cabeçalho de tabela, fundo de botão +/- |
| `warm-2` | `#F3F1EB` | hover de nav, fundo de avatar |
| `warm-3` | `#EDEBE4` | hover do botão +/- |
| `warm-4` | `#FBFAF7` | hover de linha de tabela |
| `warm-5` | `#FAF9F6` | fundo de slot de imagem |
| `plate-blue` | `#1D46C8` | faixa "BRASIL" da placa |
| `whatsapp` | `#25D366` | FAB |

Sombras: card em hover `0 14px 30px rgba(23,26,30,.08)`; botão laranja
`0 8px 18px rgba(235,90,14,.3)` (menor: `0 6px 14px rgba(235,90,14,.25)`);
FAB `0 12px 26px rgba(37,211,102,.4)`; card flutuante `0 10px 24px rgba(23,26,30,.12)`.

## Tipografia

- **Archivo** — 400/500/600/700/800/900 + itálico 700/800/900. Títulos de campanha são
  `font-weight:900; font-style:italic; text-transform:uppercase; letter-spacing:-.01em`.
- **IBM Plex Mono** — 500/600/700. Códigos de produto, referência, placa, número do
  pedido, e os eyebrows (`letter-spacing:.20em`, 11px, `color:accent`).
- Corpo 13,5–14px. Título de página 24–26px/800. H1 de banner 44px/900 itálico.
- Labels de tabela: 11px, 800, `letter-spacing:.08em`, `color:muted`.

## Forma

- Raio: 10–12px em controles (input, botão, select), 16px em cards de conteúdo,
  20px em cards grandes (PDP, banner), 999px em pílulas e avatares.
- Container: `max-width:1240px; padding:0 24px`.
- Header: altura 72px, `position:sticky; top:0; z-index:50`,
  `background:rgba(255,255,255,.94); backdrop-filter:blur(10px)`.
- Altura de controle: 46px (busca/select), 48px (botão de form), 40px (botão do header),
  38px (botão de linha), 34px (stepper de tabela).

> O design é **desktop-only** (`min-width:1150px` no body). Construir os breakpoints
> mobile a partir destes mesmos tokens — o catálogo público sem mobile perde a maior
> parte do tráfego. Não é licença para redesenhar: é o mesmo desenho, empilhado.

## Ícones

Phosphor (`@phosphor-icons/react`). Os usados: `flag-checkered` (fill, logo),
`caret-down/left/right/up`, `caret-double-left/right`, `magnifying-glass`, `rows`,
`shopping-cart-simple`, `cart-plus`, `bell`, `user`, `eye` / `eye-slash`, `plus`,
`minus`, `trash`, `heart` (regular e fill), `truck`, `credit-card`, `storefront`,
`arrows-clockwise`, `arrow-right`, `arrow-left`, `pix-logo`, `coins`, `info`,
`warning-circle` (fill), `check`, `check-circle` (fill), `shield-check` (fill),
`lock-key`, `buildings`, `identification-card`, `envelope-simple`, `whatsapp-logo`,
`map-pin`, `phone` (fill), `clock`, `barcode`, `car-profile` (fill), `engine`,
`wrench`, `steering-wheel`, `lightning`, `gear`, `wind`, `headlights`, `disc`,
`plugs`, `lightbulb`, `package`, `scales`, `barbell`, `stack-simple`,
`arrows-vertical`, `arrows-horizontal`, `facebook-logo`, `instagram-logo`,
`linkedin-logo`, `youtube-logo`.

## Componentes compartilhados (aparecem em várias telas — construir uma vez)

### Header (Home, Pesquisa, Produto, Carrinho)
Logo (quadrado 42px `accent` com `flag-checkered` branco + "SOCIAL" 900 itálico 20px e
"DISTRIBUIDORA · PEÇAS & ACESSÓRIOS" 9,5px/700 `letter-spacing:.15em` `muted-3`) ·
nav central de 5 itens (Categorias com caret, Pedidos, Financeiro, Garantia, Campanhas;
pílula com hover `warm-2`) · à direita: botão **olho** (alterna `blur(7px)` nos preços),
sino com badge laranja, botão **Carrinho** laranja com contador em pílula translúcida,
avatar redondo.

> **Marca por instância.** O logo é o enviado no painel. Sem ele, a Social usa o desenho
> acima; outra empresa usa o mesmo desenho com a **inicial do nome** no lugar da
> `flag-checkered` (`components/layout/LogoMarca.tsx`), nunca o logo da Social. Pelo mesmo
> motivo, fora da Social: o banner de campanha troca a foto de peças pelo gradiente
> `#23272F → #14171C` com as duas faixas `accent` em `skewX(-14deg)` do login; o banner de
> revisão (fotos e pílulas automotivas) não aparece; e categoria sem ícone de linha mostra
> a inicial em `accent` no círculo, em vez do ícone de oficina.

O botão do olho e o badge do carrinho só fazem sentido logado. Deslogado o header mostra
**Entrar** no lugar do carrinho e não mostra o olho.

### Barra de busca escura (Home, Pesquisa, Produto, Carrinho)
Faixa `dark` sob o header. Input branco 46px com botão laranja de lupa (50px) · botão
fantasma "Busca massiva" · divisória · **placa BR** (bloco branco 132px com faixa azul
`plate-blue` "BRASIL" 7,5px/800 `letter-spacing:.3em` e input mono 15px centralizado,
uppercase) · select Montadora · select Veículo · botão laranja de lupa 46px.

Na Home essa faixa é maior e dividida em duas colunas com títulos ("Buscar produtos" /
"Pesquise pela placa"), separadas por uma linha vertical translúcida.

**A placa e os dois selects só aparecem logado.** Deslogado a faixa fica só com a busca
textual e a busca massiva.

### Stepper de quantidade `[- n +]`
Borda `line-strong`, raio 10px, botões `warm-1` com hover `warm-3`. Três tamanhos:
28×38 (card da Home), 30×34 (linha de tabela), 34×46 (PDP).
**Precisa respeitar `agrupamento_minimo`**: quando não for nulo, o passo é N e o mínimo é N.

### FAB WhatsApp (Home, Pesquisa, Produto, Carrinho)
`position:fixed; bottom:24px; right:24px`. Pílula branca "Preciso de ajuda" + círculo
54px `whatsapp` com `whatsapp-logo` branco 28px; hover `transform:scale(1.06)`.

### Footer (Home; versão curta no Login)
`dark-2`, 5 colunas: marca+descrição · Ajuda · Atendimento (horário + 0800) · Segurança
(selos) · Formas de pagamento (pílulas). Barra inferior com © e 4 redes sociais.

### Estado vazio
Ícone 34–36px `disabled`, título 15px/700 `ink-2`, apoio 13px `muted`, e quando couber um
botão de saída (ex.: "Limpar filtros").

### Preço
Componente único, porque a regra é a mesma em todo lugar:
- deslogado → não renderiza nada (nem no HTML)
- logado → valor + `filter: blur(7px)` quando o olho está ativo, com `transition:.25s`

## Telas

### 1. Login e Cadastro PJ (`entrar/`)
Fundo escuro com foto e duas faixas laranja em `skewX(-14deg)`. Grid `1fr 440px`:
à esquerda o texto de marca (eyebrow "ÁREA DO CLIENTE PJ", h1 42px/900 itálico
"Peça hoje,<br>receba amanhã", parágrafo); à direita o card branco raio 20px.
O h1 e o parágrafo são a chamada da marca (painel → Marca; ver `lib/api/textos-loja.ts`):
o texto acima é o da Social, e o h1 quebra a linha depois da primeira vírgula.

Card com **abas** Entrar / Criar conta (pílula `warm-2`, aba ativa branca com sombra).

- **Entrar**: CNPJ (input mono, ícone `buildings`), Senha (ícone `lock-key` + botão
  olho), checkbox "Sou vendedor(a)", link "Esqueci a senha", botão laranja 48px.
  → `POST /api/gateway/login?type=b2b` com `{ cgc_cpf, password }`.
- **Criar conta**: badge "EXCLUSIVO PESSOA JURÍDICA"; CNPJ, Razão social, E-mail +
  WhatsApp (lado a lado), Senha, divisória "ENDEREÇO DA EMPRESA", CEP + Endereço,
  Nº + Bairro + Cidade + UF, checkbox de termos, botão "Criar conta PJ".
  → `POST /api/user` com `{ cgc_cpf, password, cadastro: CreateCustomerDto }`.
  **CEP preenche endereço/bairro/cidade/UF** via `GET /api/customers/cep/:cep` — esses
  campos ficam somente-leitura depois de preenchidos.

**Não existe no design e o fluxo exige** (derivar do mesmo card):
- `entrar/verificar` — código de 6 dígitos → `PUT /api/user/verify`
- `entrar/senha` — 2 passos → `POST /api/user/password/redefine/:cnpj` e
  `PUT /api/user/password/change/:id`

### 2. Home (`/`)
Faixa de busca dupla · **banner de campanha** (grid `1.05fr .95fr`, min-height 330px,
gradiente `#23272F → #14171C`, eyebrow mono, h1 44px/900 itálico, dois botões, dots) ·
**Categorias** (carrossel horizontal de círculos 86px com ícone; setas circulares no
cabeçalho) · **Produtos mais procurados** (grid de 5 cards) · **banner de revisão**
(título com `background:accent` em `box-decoration-break:clone` + pílulas de itens) ·
**Marcas parceiras** (carrossel de cards 150×76) · **newsletter** (bloco laranja) ·
footer.

Card de produto: imagem 150px, código mono 10,5px, nome 14,5px/700 (min-height 37px),
preço 20px/800 com `/un`, e rodapé com stepper + botão "Comprar" laranja.

Dados: categorias → `GET /api/product-groups`; produtos → `GET /api/public/products`
(deslogado, sem preço e sem saldo) ou `GET /api/products` (logado). Banner, marcas e newsletter **não têm
endpoint** — deixar como conteúdo estático nesta fase e marcar com um comentário.
Os **textos** do banner, da faixa de compromissos, da newsletter e da barra do topo vêm da
marca (`lib/api/textos-loja.ts`): sem nome no painel, a copy da Social; com nome próprio,
os campos do painel ou um padrão neutro que não promete prazo, linha, público nem horário.

### 3. Pesquisa de Produtos (`busca/`)
Grid `272px 1fr`. **Aside**: card Filtros (busca por palavra-chave, select de ordenação,
toggle PROMOÇÃO), card MARCAS (lista rolável de checkboxes com contagem), card SEGMENTOS.
**Tabela**: colunas `40px 60px 1.7fr .8fr .6fr 1.15fr 128px 48px` =
favorito · imagem 52px · produto+marca · referência (mono) · estoque (verde/800) ·
preço + linha "no Pix ou boleto à vista" · stepper · botão `cart-plus` laranja.
Rodapé com contagem e 4 botões de paginação.

Realidade da API: paginação é **por cursor** (`depois_de`/`proximo`), sem total — trocar
os 4 botões por "Carregar mais". Ordenação e facets de marca com contagem **ainda não
existem**; renderizar só o que a API entregar e não inventar contagem.

### 4. Produto (`produto/[codprod]/`)
Breadcrumb · grid `1.02fr .98fr`: galeria (3 thumbs 66px + imagem principal `contain`,
min-height 440px, badge de marca no canto) e coluna direita com card de compra
(h1 25px/800, botão favorito, pílulas de código/referência/marca/similares, linha de
estoque da filial, preço 31px/800 + linha Pix, stepper 34×46 + botão "Adicionar") e card
**Dimensões** (pílulas com ícone).

Abas **APLICAÇÕES / FICHA TÉCNICA / CÓDIGOS EXTERNOS** (pílulas 38px; ativa laranja) +
campo de busca de aplicação. Tabela de aplicações:
`MONTADORA · VEÍCULO · MODELO · MOTOR · CONFIG. MOTOR · INÍCIO · FIM`.

Seção **Estoque do produto** — disponibilidade por filial com barra de proporção.
Vem pronta de `GET /api/products/:codprod` → `estoque_por_local[]`.

**Aplicações vêm de `caracteristicas`**, texto do ERP com um registro por linha separado
por `\r`, no formato:
`MONTADORA / VEÍCULO / MOTOR: x / MODELO DO MOTOR: y / N VALVULAS / COMBUSTÍVEL: z / [TURBO /] ANO A ANO  *`
Cobertura medida: 88,2% dos produtos ativos. Parsear e preencher as colunas da tabela.

Dimensões e "produtos similares" **não têm campo na API** — omitir, não inventar.

### 5. Carrinho (`carrinho/`)
Título "Pedido {nunota} (n)" com botão de atualizar · **stepper de 3 etapas**
(ITENS · TRANSPORTE · PAGAMENTO) · grid `1fr 360px`.

Esquerda: card "Itens do pedido" com "Filial de faturamento" à direita, cabeçalho
`76px 1.8fr .8fr 132px .8fr 44px` (IMAGEM · PRODUTO · PREÇO UNIT. · QUANTIDADE · TOTAL · ✕),
linhas com imagem 60px, nome + meta mono, preço, stepper, total em verde/800, lixeira.
Estado vazio + link "Buscar produtos".

Direita: **Resumo do pedido** (Frete, Total sem desconto, Desconto total, Total 22px,
linha Pix) e botão "Avançar"; card **Cashback** com toggle e três estados
(desligado / precisa aceitar termos / ativo).

Realidade da API — não contornar em silêncio:
- carrinho é **local** até o envio; `POST /api/orders` cria o rascunho e devolve `nunota`
- `codtipvenda` (condição de pagamento) é **obrigatório** → `GET /api/negotiations`
- **não existe desconto, observação nem cashback** na API; "Total sem desconto" e
  "Desconto total" não têm de onde sair
- o desconto do Pix (o design chumbou `subtotal × 0.957`) **não tem regra definida**

→ Renderizar só Frete e Total. Cashback, desconto e linha do Pix ficam de fora até haver
regra, com um comentário dizendo por quê. Não mostrar número inventado que vira preço na
frente do cliente.

**Etapas 2 e 3 não existem no design** — derivar do mesmo desenho:
Transporte (`tipfrete` S/N) e Pagamento (`codtipvenda` de `/api/negotiations`),
mais uma tela de confirmação após `POST /api/orders/:nunota/confirmar`.
