/**
 * O que a vitrine deixa configurar pelo painel.
 *
 * Fica no código, como o catálogo de permissões e os slots de banner: uma
 * chave só significa alguma coisa se houver tela lendo ela. Chave inventada no
 * painel viraria linha órfã que ninguém confere.
 */

/* ── Arquivos ─────────────────────────────────────────────────────────── */

export const ARQUIVOS = [
  {
    slug: 'logo',
    chave: 'logo',
    nome: 'Logo do cabeçalho',
    fundo: 'claro',
  },
  {
    /**
     * Separado do de cima porque o rodapé é `#15181D`: logo escuro some ali, e
     * quem tem versão clara da marca precisa poder subir as duas. Vazio, o
     * rodapé cai no logo do cabeçalho.
     */
    slug: 'logo-rodape',
    chave: 'logo_rodape',
    nome: 'Logo do rodapé',
    fundo: 'escuro',
  },
  {
    /** Faixa no topo do Excel que o agente de orçamento exporta. */
    slug: 'cabecalho-orcamento',
    chave: 'cabecalho_orcamento',
    nome: 'Cabeçalho do orçamento',
    fundo: 'claro',
  },
  {
    /** Ícone da aba do navegador no painel. */
    slug: 'favicon',
    chave: 'favicon',
    nome: 'Favicon',
    fundo: 'claro',
  },
] as const;

export type SlugDeArquivo = (typeof ARQUIVOS)[number]['slug'];
export const SLUGS: SlugDeArquivo[] = ARQUIVOS.map((a) => a.slug);
export const CHAVES_DE_ARQUIVO: string[] = ARQUIVOS.map((a) => a.chave);

export function chaveDoSlug(slug: string): string | null {
  return ARQUIVOS.find((a) => a.slug === slug)?.chave ?? null;
}

/* ── Contato ──────────────────────────────────────────────────────────── */

/**
 * Dados que aparecem no rodapé e no botão de ajuda.
 *
 * `tipo` é só para o painel escolher o `<input type>` e a máscara; a validação
 * de verdade é o `maxLength` — telefone de cliente vem em formato imprevisível
 * e recusar por regex daria mais suporte do que resolve.
 */
export const CONTATO = [
  { chave: 'telefone', nome: 'Telefone', tipo: 'tel', max: 40 },
  {
    chave: 'whatsapp',
    nome: 'WhatsApp',
    tipo: 'tel',
    max: 40,
    ajuda: 'Só números com DDI e DDD (ex.: 5562999998888). Alimenta o botão flutuante.',
  },
  { chave: 'email', nome: 'E-mail', tipo: 'email', max: 120 },
  { chave: 'cnpj', nome: 'CNPJ', tipo: 'text', max: 20 },
  { chave: 'endereco', nome: 'Endereço', tipo: 'text', max: 200 },
] as const;

export type ChaveDeContato = (typeof CONTATO)[number]['chave'];

/* ── Redes sociais ────────────────────────────────────────────────────── */

/**
 * Cada rede tem sua chave. Só as preenchidas aparecem no rodapé — rede sem
 * link viraria ícone que não leva a lugar nenhum.
 */
export const SOCIAIS = [
  { chave: 'social_instagram', id: 'instagram', nome: 'Instagram' },
  { chave: 'social_facebook', id: 'facebook', nome: 'Facebook' },
  { chave: 'social_linkedin', id: 'linkedin', nome: 'LinkedIn' },
  { chave: 'social_youtube', id: 'youtube', nome: 'YouTube' },
  { chave: 'social_tiktok', id: 'tiktok', nome: 'TikTok' },
  { chave: 'social_x', id: 'x', nome: 'X / Twitter' },
] as const;

export type ChaveSocial = (typeof SOCIAIS)[number]['chave'];

/* ── Tudo que é texto ─────────────────────────────────────────────────── */

export const CHAVES_DE_TEXTO: string[] = [
  ...CONTATO.map((c) => c.chave),
  ...SOCIAIS.map((s) => s.chave),
];

export function textoExiste(chave: string): boolean {
  return CHAVES_DE_TEXTO.includes(chave);
}

/* ── Mercado Pago (fora de CHAVES_DE_TEXTO de propósito) ──────────────── */

/**
 * Chaves do Mercado Pago na tabela `settings`.
 *
 * Mantidas fora de `CHAVES_DE_TEXTO` para que `publicas()` e `textos()` nunca
 * exponham credenciais nem segredos. Os `CODTIPVENDA` não possuem valor padrão
 * no código: vazios = meio de pagamento desligado.
 */
export const MERCADOPAGO_CHAVES = {
  ativo: 'mercadopago_ativo',
  modo: 'mercadopago_modo',
  cnpj_teste: 'mercadopago_cnpj_teste',
  teste_access_token: 'mercadopago_teste_access_token',
  teste_public_key: 'mercadopago_teste_public_key',
  teste_webhook_secret: 'mercadopago_teste_webhook_secret',
  access_token: 'mercadopago_access_token',
  public_key: 'mercadopago_public_key',
  webhook_secret: 'mercadopago_webhook_secret',
  codtipvenda_cartao: 'mercadopago_codtipvenda_cartao',
  codtipvenda_pix: 'mercadopago_codtipvenda_pix',
  codtipvenda_boleto: 'mercadopago_codtipvenda_boleto',
} as const;

export type MeioPagamentoMercadoPago = 'cartao' | 'pix' | 'boleto';
export type ModoMercadoPago = 'teste' | 'producao';
