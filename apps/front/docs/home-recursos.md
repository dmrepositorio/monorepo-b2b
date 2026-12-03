# Home B2B — recursos atuais

Inventário da home (`/`) da loja Next (`apps/front`) **antes** do rebrand no layout TechNova. Não inventa tela que ainda não existe.

Fonte: `src/app/(loja)/page.tsx` + layout da loja + blocos em `_home/`.

## Chrome (em toda página da loja, não só a home)

| Recurso | Onde | Fonte de dados | Estado |
|---------|------|----------------|--------|
| Logo / marca desenhada | Header | `GET /settings` (`logo`) | Fallback SOCIAL + bandeira se sem arquivo |
| Nav: Categorias (caret), Pedidos, Financeiro, Garantia, Campanhas | Header | Links estáticos | Pedidos e Financeiro exigem login (`next=`) |
| Ocultar preços (olho) | Header | Sessão local | Sem API |
| Sino de notificações | Header | — | Visual só. Sem endpoint. Sem badge |
| Carrinho + contador | Header | Cart client | Deslogado manda para `/entrar` |
| Conta / Entrar | Header | Sessão | Logado → `/pedidos` |
| Busca texto + sugestões | SearchBar (home: 2 colunas) | `/public/products` nas sugestões | Vai para `/busca?q=` |
| Busca massiva | SearchBar | — | Só abre `/busca` |
| Busca por placa | SearchBar | `/catalog/parts` via busca | **Só logado** (custo por chamada) |
| Montadora / veículo | SearchBar | Lista fixa de montadoras; veículo vazio | Sem endpoint de modelos |
| Logo rodapé | Footer | `GET /settings` (`logo_rodape_efetivo`) | Fallback marca desenhada |
| Coluna Ajuda (3 links) | Footer | Copy fixo | Todos apontam `/` (páginas não existem) |
| Atendimento (horários + 0800) | Footer | Copy fixo | Telefone hardcoded |
| Selos segurança | Footer | Copy | Google Safe Browsing + Let's Encrypt |
| Formas de pagamento | Footer | Copy | Visa, Mastercard, Elo, Hipercard, Amex, Pix, Boleto |
| Redes sociais | Footer | Ícones | Links `/` |
| FAB WhatsApp “Preciso de ajuda” | HelpFab | — | `href="#"` — número não vem da API |

## Blocos só da home (`page.tsx`)

Ordem de cima para baixo:

### 1. Banner de campanha (`BannerCampanha`)

- Carrossel de **2 slides** (copy da marca, sem preço).
- CTAs: Ver catálogo / Criar conta PJ; Buscar produtos / Entrar.
- Arte: ícone bandeira, sem foto de produto.
- **Sem endpoint** de campanha.

### 2. Categorias (`CarrosselCategorias`)

- `GET /product-groups` (timeout SSR 5s).
- Carrossel horizontal + setas.
- Ícone por regex no nome (não vem do TGFGRU).
- Clique → `/busca?grupo={codigo}`.
- Vazio: empty state.

### 3. Produtos mais procurados

- Logado + `codemp > 0`: `GET /products?codemp&limit=5` (+ `codparc` se houver).
- Senão: `GET /public/products?limit=5` — **sem preço e sem saldo no HTML**.
- Grid até **5** `ProductCard`: foto, código, referência, nome, preço (só se veio), qty + Comprar / Entrar para comprar.
- Link “Ver catálogo” → `/busca`.
- Falha API: empty state.

### 4. Banner revisão (`BannerRevisao`)

- Título editorial + **8 pills** (óleo, filtros, palheta, pastilha, vela, correia, fluido).
- Clique → `/busca?q=…`.
- **Sem campanha na API.**

### 5. Marcas parceiras (`CarrosselMarcas`)

- Lista **estática** (SKF, NGK, Bosch, Monroe, Cofap, Nakata, Dayco, Contitech, Hipper, Sabó).
- **Não é Sankhya.** Clique → `/busca?marca=`.

### 6. Newsletter (`Newsletter`)

- E-mail + “Quero receber”.
- **Sem POST.** Aviso: “Ainda não coletamos e-mail por aqui.”
- API `POST /newsletter` existe no Nest; front da home **não chama**.

## Rotas ligadas à home (não são blocos)

| Destino | Uso |
|---------|-----|
| `/busca` | Catálogo, facets marca/grupo, placa |
| `/produto/[codprod]` | PDP |
| `/entrar` | Login / cadastro PJ |
| `/carrinho` | Checkout |
| `/pedidos`, `/financeiro`, `/garantia`, `/campanhas` | Nav |

## O que o mock TechNova tem e a home **não** tem hoje

- Faixa utilitária no topo (frete / devolução / track)
- Wishlist
- Mega-menu “All Categories” + nav de departamentos no header
- Hero com fotos de produto + trust strip no hero
- Duas vitrines (Trending + Recommended)
- Split promo (flash + new arrivals) com countdown
- Faixa de benefícios (frete / suporte / originalidade) no meio
- App stores no rodapé
- Newsletter com API ligada

## Cores atuais (tokens)

Accent laranja Social (`accent` / `#EB5A0E`), header branco, search bar `bg-dark`, newsletter laranja, rodapé `dark-3`. Rebrand visual = mapear o mock branco/azul para esses tokens, sem trocar as regras de negócio acima.
