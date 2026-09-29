/** Query string da Pesquisa. Filtros vivem na URL para a página continuar SSR. */

export const ORDENS_BUSCA = [
  'relevancia',
  'nome_asc',
  'nome_desc',
  'preco_asc',
  'preco_desc',
  'estoque_desc',
] as const;

export type OrdemBusca = (typeof ORDENS_BUSCA)[number];

export type FiltrosBusca = {
  q: string;
  marca: string;
  grupo: string;
  placa: string;
  ordem: OrdemBusca;
  montadora: string;
  veiculo: string;
  soEstoque: boolean;
  precoMin: string;
  precoMax: string;
};

export function parseOrdem(value: string): OrdemBusca {
  return ORDENS_BUSCA.includes(value as OrdemBusca)
    ? (value as OrdemBusca)
    : 'relevancia';
}

export type MarcaFacet = {
  nome: string;
  produtos: number;
};

export function umParam(
  value: string | string[] | undefined,
): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export function parseFiltros(
  sp: Record<string, string | string[] | undefined>,
): FiltrosBusca {
  return {
    q: umParam(sp.q).trim(),
    marca: umParam(sp.marca).trim(),
    // Home manda `grupo`; a PDP manda `codgrupoprod`. Os dois são o mesmo filtro.
    grupo: (umParam(sp.grupo) || umParam(sp.codgrupoprod)).trim(),
    placa: umParam(sp.placa).trim().toUpperCase(),
    ordem: parseOrdem(umParam(sp.ordem)),
    montadora: umParam(sp.montadora).trim(),
    veiculo: umParam(sp.veiculo).trim(),
    soEstoque: umParam(sp.so_estoque) === '1',
    precoMin: umParam(sp.preco_min).trim(),
    precoMax: umParam(sp.preco_max).trim(),
  };
}

export function hrefBusca(f: FiltrosBusca): string {
  const p = new URLSearchParams();
  if (f.q) p.set('q', f.q);
  if (f.marca) p.set('marca', f.marca);
  if (f.grupo) p.set('grupo', f.grupo);
  if (f.placa) p.set('placa', f.placa);
  if (f.ordem && f.ordem !== 'relevancia') p.set('ordem', f.ordem);
  if (f.montadora) p.set('montadora', f.montadora);
  if (f.veiculo) p.set('veiculo', f.veiculo);
  if (f.soEstoque) p.set('so_estoque', '1');
  if (f.precoMin) p.set('preco_min', f.precoMin);
  if (f.precoMax) p.set('preco_max', f.precoMax);
  const qs = p.toString();
  return qs ? `/busca?${qs}` : '/busca';
}

export function filtrosAtivos(f: FiltrosBusca): boolean {
  return Boolean(
    f.q ||
      f.marca ||
      f.grupo ||
      f.placa ||
      f.montadora ||
      f.veiculo ||
      f.soEstoque ||
      f.precoMin ||
      f.precoMax,
  );
}

/**
 * A API só tem um `search` (código, referência, descrição ou prefixo de
 * MARCA). Sem termo de texto, a marca selecionada entra como busca —
 * é o único jeito de filtrar facet sem um param `marca` em /products.
 */
export function termoDaApi(f: FiltrosBusca): string | undefined {
  const t = f.q || f.marca || [f.veiculo, f.montadora].filter(Boolean).join(' ');
  return t.length >= 2 ? t : undefined;
}

export function caminhoProdutos(opts: {
  logado: boolean;
  codemp?: number;
  codparc?: number | null;
  search?: string;
  codgrupoprod?: number;
  depoisDe?: number;
  limit?: number;
}): string {
  const p = new URLSearchParams();
  if (opts.logado && opts.codemp) p.set('codemp', String(opts.codemp));
  if (opts.logado && opts.codparc) p.set('codparc', String(opts.codparc));
  if (opts.search) p.set('search', opts.search);
  if (opts.codgrupoprod) p.set('codgrupoprod', String(opts.codgrupoprod));
  if (opts.depoisDe) p.set('depois_de', String(opts.depoisDe));
  p.set('limit', String(opts.limit ?? 40));
  // Mesma guarda da home: `/products` exige codemp >= 1, e sem ele a busca
  // devolvia 412. Sem empresa definida, o catálogo público ao menos lista.
  const temEmpresa = Number(opts.codemp) > 0;
  const base = opts.logado && temEmpresa ? '/products' : '/public/products';
  return `${base}?${p.toString()}`;
}
