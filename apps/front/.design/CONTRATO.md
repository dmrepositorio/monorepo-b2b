# Contrato do front B2B — o que a fundação exporta

Os agentes de tela programam contra este arquivo, não contra o código.
Assinaturas abaixo são as reais. Se faltar alguma, peça para a fundação —
não invente um componente paralelo.

Alias de import: `@/*` → `front/src/*`.

Rotas de loja vivem em `src/app/(loja)/` (grupo de rota). O URL é o de
sempre: `/`, `/busca`, `/produto/[codprod]`, `/carrinho`, `/pedidos`,
`/financeiro`, `/garantia`, `/campanhas`. Login fica fora do grupo, sem
header/footer: `/entrar`, `/entrar/verificar`, `/entrar/senha`.

Telas ainda são placeholders. Não reimplemente Header, Price, carrinho
nem o fetch.

---

## Configuração

| Arquivo | Papel |
|---|---|
| `front/.env.local.example` | `API_URL`, `API_KEY` (server-only), `NEXT_PUBLIC_SITE_URL` |
| `front/tailwind.config.ts` | tokens do DESIGN-SYSTEM.md |
| Breakpoint `loja` | `1150px` — desktop. Abaixo: o mesmo desenho empilhado |

Tokens Tailwind (use as classes, não hex solto):

`accent`, `accent-hover`, `accent-soft`, `accent-ink`, `bg`, `card`,
`line`, `line-strong`, `line-soft`, `ink`, `ink-2`, `muted`, `muted-2`,
`muted-3`, `disabled`, `dark`, `dark-2`, `dark-3`, `success`, `success-2`,
`danger`, `danger-soft`, `warn`, `warn-bg`, `warn-line`, `warm-1`…`warm-5`,
`plate-blue`, `whatsapp`.

Raios: `rounded-control` (10px), `rounded-control-lg` (12px),
`rounded-card` (16px), `rounded-card-lg` (20px), `rounded-pill`.

Sombras: `shadow-card`, `shadow-accent`, `shadow-accent-sm`, `shadow-fab`,
`shadow-float`.

Container: classe `.container-b2b` (`max-width:1240px; padding:0 24px`)
ou `max-w-container px-6 mx-auto`.

Fontes: `font-sans` = Archivo, `font-mono` = IBM Plex Mono.

Ícones: `@phosphor-icons/react`. SSR: `@phosphor-icons/react/dist/ssr`.

---

## `src/lib/cn.ts`

```ts
export function cn(...inputs: ClassValue[]): string
```

---

## `src/lib/api/types.ts`

```ts
export type ApiSuccess<T> = { status: 'success'; data: T }
export type ApiErrorBody = {
  status: string
  trace_id?: string
  show?: boolean
  error: string | Record<string, string[]>
}
export type FieldErrors = Record<string, string[]>

export type Produto = {
  codprod: number
  descrprod: string | null
  referencia: string | null
  marca: string | null
  unidade: string | null
  disponivel?: number            // só com sessão; catálogo público não traz
  agrupamento_minimo: number | null
  imagem: string | null          // null é o caso comum (~66%)
  preco?: number | null          // só com sessão; catálogo público não traz
  codtab?: number | null
}

export type EstoqueLocal = {
  codemp: number
  empresa: string | null
  codlocal: number
  local: string | null
  estoque: number
  reservado: number
  disponivel: number
  atualizado_em: string | null
}

export type ProdutoGrupo = { codigo: number; descricao: string | null }

export type ProdutoDetalhe = Produto & {
  imagens: string[]
  estoque_por_local?: EstoqueLocal[] // só com sessão; catálogo público não traz
  grupo: ProdutoGrupo | null
  caracteristicas: string | null  // parsear com parseAplicacoes
  complemento?: string | null
  ncm?: string | null
}

export type ListaProdutos = {
  proximo: number | null
  produtos: Produto[]
  codtab?: number | null
}

export type Empresa = {
  codemp: number
  nome: string | null
  razao_social: string | null
  cnpj: string | null
}
export type ListaEmpresas = { empresas: Empresa[] }

export type Categoria = { nome: string; codigo: number; codigos: number[] }
export type ListaCategorias = { grau: number; categorias: Categoria[] }

export type PedidoItem = {
  sequencia: number
  codprod: number
  descrprod: string | null
  referencia: string | null
  quantidade: number
  valor_unitario: number
  valor_total: number
  unidade: string | null
}

export type Pedido = {
  nunota: number
  numnota: number | null
  dtneg: string | null
  codparc: number
  nomeparc: string | null
  valor: number
  status: string | null
  status_desc: string | null
  pendente: boolean
  rascunho: boolean
  codtipoper?: number | null
  codemp?: number
  codvend?: number
  itens?: PedidoItem[]
  duplicado?: boolean
  avisos?: string[]
  bloqueado?: boolean
}

export type Negociacao = {
  codtipvenda: number
  descricao: string
  do_vendedor: boolean
}

export type EnderecoSessao = {
  cep: string | null
  codcid: number | null
  codend: number | null
  codbai: number | null
  numend: string | null
  complemento: string | null
}

export type ClienteSessao = {
  codparc: number
  nomeparc: string | null
  razaosocial: string | null
  cgc_cpf: string | null
  email: string | null
  telefone: string | null
  tippessoa?: string | null
  identinscestad?: string | null
  ativo?: boolean
  cliente?: boolean
  fornecedor?: boolean
  codvend: number | null
  codtab: number | null
  codreg?: number | null
  endereco?: EnderecoSessao
}

export type EmpresaSessao = {
  codemp: number
  codtabcalc?: number
  cgc: string | null
  nomefantasia: string | null
  razaosocial: string | null
}

export type UsuarioSessao = {
  codusu?: number
  nomeusu: string | null
  nomeusucplt: string | null
  email: string | null
  codvend: number
  perfil?: { perfil_desc: string; perfil_valor: string }
  perfil_acesso?: string
  permissoes?: string[]
  empresa: EmpresaSessao
  customer: ClienteSessao | null
}

export type LoginSucesso = { autorizado: true; token: string; usuario: UsuarioSessao }
export type LoginRecusado = { autorizado: false; motivo: string }
export type LoginApiResponse = LoginSucesso | LoginRecusado
export type LoginResult =
  | { autorizado: true; usuario: UsuarioSessao }
  | { autorizado: false; motivo: string }

export type Aplicacao = {
  montadora: string | null
  veiculo: string | null
  motor: string | null
  modeloMotor: string | null
  valvulas: string | null
  combustivel: string | null
  turbo: boolean | null
  anoInicial: number | null
  anoFinal: number | null
}
```

`codparc` / `codtab` saem de `sessao.customer`. `codemp` sai de
`sessao.empresa.codemp`. `codvend` sai de `sessao.codvend`.
`/gateway/me` **não** traz o parceiro — por isso a sessão guarda o
`usuario` do login, não o payload do `/me`.

---

## `src/lib/api/unwrap.ts`

```ts
export class ApiRequestError extends Error {
  readonly status: number
  readonly traceId: string | undefined
  readonly fields: FieldErrors | null   // mapa { campo: [msgs] } ou null
  readonly show: boolean
}

export function normalizeError(status: number, body: unknown): ApiRequestError
export function unwrap<T>(body: unknown): T
```

412 com `error: string` → `fields === null`, `message` é a string.
412 com `error: { cgc_cpf: ['…'] }` → `fields` é o mapa, `message` junta
as msgs. Capture `ApiRequestError` no form e pinte o campo.

---

## `src/lib/api/server.ts` — **só servidor**

```ts
export async function apiServer<T>(
  path: string,
  init?: {
    method?: string
    body?: unknown
    headers?: HeadersInit
    signal?: AbortSignal
    token?: string | null   // undefined = cookie; null = sem Bearer
  },
): Promise<T>
```

`path` é relativo à Nest (`/products`, `/gateway/login?type=b2b`).
Já injeta `X-API-KEY` e o Bearer do cookie, desembrulha `data`,
`cache: 'no-store'` (preço é por cliente — cache misturaria tabela).

Não importe este arquivo em Client Component.

```ts
import { apiServer } from '@/lib/api/server'
const lista = await apiServer<ListaProdutos>(
  `/products?codemp=${codemp}&search=${q}`,
)
```

Catálogo **deslogado**: `GET /public/products` (sem preço e sem saldo).
Catálogo **logado**: `GET /products` (com `preco`, `codtab` e saldo).

---

## `src/lib/api/client.ts` — browser

```ts
export async function apiClient<T>(
  path: string,
  init?: {
    method?: string
    body?: unknown
    headers?: HeadersInit
    signal?: AbortSignal
  },
): Promise<T>
```

Chama `/api/*` **deste** Next. A API key nunca sai do servidor.
O proxy em `src/app/api/[...path]/route.ts` repassa método, query, body
e o Bearer do cookie; no login, grava o cookie httpOnly e **remove o
token do JSON**.

```ts
import { apiClient } from '@/lib/api/client'
const grupos = await apiClient<ListaCategorias>('/product-groups')
```

Não chame a Nest direto do browser.

---

## `src/lib/api/money.ts`

```ts
export function formatBRL(valor: number): string
// 1234.5 → "R$ 1.234,50"
```

Na tela, prefira `<Price>` — ele some quando deslogado.

---

## `src/lib/api/qty.ts`

```ts
export function passo(agrupamentoMinimo: number | null | undefined): number
export function minimo(agrupamentoMinimo: number | null | undefined): number
export function quantidadeValida(qty: number, agrupamentoMinimo: number | null | undefined): boolean
export function proximoValidoAcima(qty: number, agrupamentoMinimo: number | null | undefined): number
export function proximoValidoAbaixo(qty: number, agrupamentoMinimo: number | null | undefined): number
export function normalizar(qty: number, agrupamentoMinimo: number | null | undefined): number
```

Nulo ou ≤1 → passo 1, mínimo 1. `normalizar` arredonda **para cima**.
O stepper já usa isso; `add`/`setQty` do carrinho também.

---

## `src/lib/api/aplicacoes.ts`

```ts
export function parseAplicacoes(caracteristicas: string | null | undefined): Aplicacao[]
export function parseLinha(linha: string): Aplicacao
```

Registros separados por `\r` (também aceita `\n`). Campos ausentes viram
`null`; a linha **não** é descartada.

```ts
const linhas = parseAplicacoes(produto.caracteristicas)
// linhas[i].montadora, .veiculo, .motor, .modeloMotor, .valvulas,
// .combustivel, .turbo, .anoInicial, .anoFinal
```

---

## `src/lib/api/session-cookie.ts`

```ts
export const COOKIE_SESSAO = 'b2b_session'   // httpOnly, 30 dias
export const COOKIE_MAX_AGE = 60 * 60 * 24 * 30
export type SessionCookie = { token: string; usuario: UsuarioSessao }
export function cookieOptions(): { httpOnly: true; secure: boolean; sameSite: 'lax'; path: '/'; maxAge: number }
export function serializeSession(sessao: SessionCookie): string
export function parseSessionCookie(raw: string | undefined | null): SessionCookie | null
```

Não leia este cookie no client — o JS não vê.

---

## Auth — `src/features/auth/`

**Não misture os três arquivos num barrel.** Server-only (`cookies`)
no mesmo módulo que `useSession` quebra o bundle do client.

### `src/features/auth/actions.ts` — Server Actions

```ts
export async function login(cgcCpf: string, password: string): Promise<LoginResult>
export async function logout(): Promise<void>
```

`login` chama `POST /api/gateway/login?type=b2b` com `{ cgc_cpf, password }`.
Grava cookie httpOnly. **Não devolve o token.**

- `{ autorizado: true, usuario }` — `router.refresh()` e redirecione
- `{ autorizado: false, motivo }` — 200, conta não verificada etc.
- throw `ApiRequestError` — senha errada é **400**, não 401

```ts
'use client'
import { login } from '@/features/auth/actions'
const r = await login(cnpj, senha)
if (r.autorizado) { router.refresh(); router.push('/') }
```

### `src/features/auth/session.ts` — **só servidor**

```ts
export async function getSession(): Promise<UsuarioSessao | null>
export async function getToken(): Promise<string | null>
export async function requireSession(): Promise<UsuarioSessao>
```

`requireSession()` redireciona para `/entrar` se não houver cookie.

```ts
import { getSession, requireSession } from '@/features/auth/session'

// em Server Component / page.tsx
const sessao = await getSession()
const produtos = sessao
  ? await apiServer<ListaProdutos>(`/products?codemp=${sessao.empresa.codemp}`)
  : await apiServer<ListaProdutos>('/public/products')
```

É o SSR quem decide se preço entra no HTML. Página deslogada **não**
pode chamar `/products`.

### `src/features/auth/session-provider.tsx` — client

```ts
export function SessionProvider(props: {
  initialSessao: UsuarioSessao | null
  children: React.ReactNode
}): JSX.Element

export function useSession(): {
  sessao: UsuarioSessao | null
  logado: boolean
  ocultarPrecos: boolean
  setOcultarPrecos: (valor: boolean) => void
  toggleOcultarPrecos: () => void
}
```

Já está no `src/app/layout.tsx`. `ocultarPrecos` é o olho do header;
`<Price>` já aplica `blur(7px)`.

---

## Carrinho — `src/features/cart/cart-provider.tsx`

Carrinho é **local** (localStorage `b2b-carrinho`). Não existe no servidor
até o `POST /api/orders`. Já está no root layout.

```ts
export type CartItem = {
  codprod: number
  descrprod: string | null
  referencia: string | null
  marca: string | null
  unidade: string | null
  imagem: string | null
  preco: number | null
  agrupamento_minimo: number | null
  quantidade: number
}

export type CartSnapshot = {
  uuid: string      // v4, nasce com o carrinho, vai no POST /orders
  revisao: number   // incrementa a cada add/remove/setQty
  itens: CartItem[]
}

export function CartProvider(props: { children: React.ReactNode }): JSX.Element

export function useCart(): CartSnapshot & {
  hydrated: boolean
  add: (produto: Produto, quantidade?: number) => void
  remove: (codprod: number) => void
  setQty: (codprod: number, quantidade: number) => void
  clear: () => void
  subtotal: number   // soma preco * quantidade; 0 se preco nulo
  count: number      // número de linhas (badge do header)
}
```

`add`/`setQty` já respeitam `agrupamento_minimo`. Quantidade omitida em
`add` = o mínimo. Mesmo `codprod` soma.

No envio do pedido:

```ts
const { uuid, revisao, itens, sessao } = ...
await apiClient('/orders', {
  method: 'POST',
  body: {
    uuid,
    revisao,
    origem: 'empresa',
    codparc: sessao.customer.codparc,
    codvend: sessao.codvend,
    codemp: sessao.empresa.codemp,
    codtipvenda,            // OBRIGATÓRIO — GET /negotiations
    tipfrete: 'S' | 'N',
    itens: itens.map((i) => ({ codprod: i.codprod, quantidade: i.quantidade })),
  },
})
```

Não mande `valor_unitario`. Não existe desconto, cashback nem Pix na API
— o resumo do carrinho mostra Frete e Total, só.

`hydrated` fica `false` até ler o localStorage (evita flash no badge).

---

## Layout — `src/components/layout/`

Já montados em `src/app/(loja)/layout.tsx`. Login **não** usa esse layout.

### `Header.tsx` `'use client'`

```ts
export function Header(): JSX.Element
```

72px, sticky. Logado: olho, sino (sem badge — não há endpoint), carrinho
com contador, avatar. Deslogado: botão **Entrar**. Sem props.

### `SearchBar.tsx` `'use client'`

```ts
export type SearchBarProps = {
  variant?: 'default' | 'home'
  defaultQuery?: string
  onSearch?: (query: string) => void
  onPlateSearch?: (placa: string) => void
}
export function SearchBar(props: SearchBarProps): JSX.Element
```

Sem `variant`, infere `'home'` em `/` e `'default'` no resto.
Placa e os dois selects **só renderizam logado**.

Sem callbacks: texto → `/busca?q=`, placa → `/busca?placa=`.
Busca massiva **não é renderizada** (não há endpoint).

`useSearchParams` — quem importar fora do layout precisa de `<Suspense>`.

### `PlateSearch.tsx` `'use client'`

```ts
export type PlateSearchProps = {
  value: string
  onChange: (placa: string) => void
  onSubmit?: (placa: string) => void
  className?: string
  disabled?: boolean
}
export function PlateSearch(props: PlateSearchProps): JSX.Element
```

Só o bloco visual. Consulta paga: `GET /api/plate/:placa`.

### `Footer.tsx`

```ts
export type FooterProps = { variant?: 'full' | 'short'; className?: string }
export function Footer(props?: FooterProps): JSX.Element
```

`short` = só a barra inferior (login). WhatsApp/0800/redes **não vêm da
API** — não complete com número inventado.

### `HelpFab.tsx` `'use client'`

```ts
export function HelpFab(): JSX.Element
```

Número do WhatsApp não existe na API; o botão aparece, o href não aponta
para um wa.me inventado.

---

## UI — `src/components/ui/`

### `QtyStepper.tsx` `'use client'`

```ts
export type QtyStepperSize = 'card' | 'row' | 'pdp'
export type QtyStepperProps = {
  value: number
  onChange: (qty: number) => void
  agrupamentoMinimo?: number | null
  size?: QtyStepperSize          // card 28×38 · row 30×34 · pdp 34×46
  disabled?: boolean
  className?: string
}
export function QtyStepper(props: QtyStepperProps): JSX.Element
```

### `Price.tsx` `'use client'`

```ts
export type PriceProps = {
  value: number | null | undefined
  suffix?: string                // ex. "/un"
  className?: string
}
export function Price(props: PriceProps): JSX.Element | null
```

Deslogado → `null` (nada no HTML). Logado + olho ativo → `blur(7px)`.
**Não passe `value` se a página for pública** — a prop vazaria no RSC
mesmo com o componente retornando null. Busque `/public/products`.

### `EmptyState.tsx`

```ts
export type EmptyStateProps = {
  title: string
  description?: string
  icon?: ReactNode
  action?: ReactNode
  className?: string
}
export function EmptyState(props: EmptyStateProps): JSX.Element
```

### `Toggle.tsx` `'use client'`

```ts
export type ToggleProps = {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: string
  disabled?: boolean
  className?: string
}
export function Toggle(props: ToggleProps): JSX.Element
```

### `Checkbox.tsx` `'use client'`

```ts
export type CheckboxProps = {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: string
  disabled?: boolean
  className?: string
}
export function Checkbox(props: CheckboxProps): JSX.Element
```

### `Pill.tsx`

```ts
export type PillVariant = 'default' | 'accent' | 'soft' | 'muted' | 'success'
export type PillProps = {
  children: ReactNode
  variant?: PillVariant
  active?: boolean               // força laranja, abas
  className?: string
  onClick?: () => void
}
export function Pill(props: PillProps): JSX.Element
```

---

## Produto — `src/components/product/`

### `ProductImage.tsx`

```ts
export type ProductImageProps = {
  src: string | null | undefined
  alt: string
  size?: 'card' | 'row' | 'thumb' | 'pdp' | 'cart'
  className?: string
}
export function ProductImage(props: ProductImageProps): JSX.Element
```

`src` nulo → placeholder `warm-5`. Não é erro.

### `ProductCard.tsx` `'use client'` — grid da home

```ts
export type ProductCardProps = { produto: Produto; className?: string }
export function ProductCard(props: ProductCardProps): JSX.Element
```

Já liga no carrinho (stepper + Comprar). Link para `/produto/{codprod}`.

### `ProductRow.tsx` `'use client'` — linha da busca

```ts
export type ProductRowProps = { produto: Produto; className?: string }
export function ProductRow(props: ProductRowProps): JSX.Element
```

Já liga no carrinho. Favorito **não existe** na API — a coluna não é
renderizada. Não invente coração.

---

## O que **não** existe na API (não mockar)

Cashback · desconto Pix · “total sem desconto” · badge PROMO · favoritos ·
facets de marca com contagem · ordenação por preço/estoque · total de
resultados (paginação é `depois_de` / `proximo`) · banners/campanhas ·
newsletter · notificações · busca massiva · dimensões do produto ·
produtos similares · códigos externos · número de WhatsApp.

Onde o design mostra um desses: omita e deixe um comentário curto.

POST devolve **200**. Validação é **412**. Envelope `{ status, data }`.
`forbidNonWhitelisted`: não mande campo a mais.

---

## Como buscar produtos (obrigatório)

```ts
// server component
const sessao = await getSession()

if (sessao) {
  // com preço
  await apiServer<ListaProdutos>(
    `/products?codemp=${sessao.empresa.codemp}&codparc=${sessao.customer?.codparc}&search=&limit=40`,
  )
} else {
  // sem preço e sem saldo — é o que impede esses valores de existir no HTML
  await apiServer<ListaProdutos>('/public/products?limit=40')
}
```

No client, a mesma regra via `apiClient`, depois de `useSession().logado`.
