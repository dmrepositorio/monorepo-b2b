/** Query string da Pesquisa. Filtros vivem na URL para a página continuar SSR. */

export type FiltrosBusca = {
  q: string;
  marca: string;
  grupo: string;
  placa: string;
};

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
  };
}

export function hrefBusca(f: FiltrosBusca): string {
  const p = new URLSearchParams();
  if (f.q) p.set('q', f.q);
  if (f.marca) p.set('marca', f.marca);
  if (f.grupo) p.set('grupo', f.grupo);
  if (f.placa) p.set('placa', f.placa);
  const qs = p.toString();
  return qs ? `/busca?${qs}` : '/busca';
}

export function filtrosAtivos(f: FiltrosBusca): boolean {
  return Boolean(f.q || f.marca || f.grupo || f.placa);
}

/**
 * A API só tem um `search` (código, referência, descrição ou prefixo de
 * MARCA). Sem termo de texto, a marca selecionada entra como busca —
 * é o único jeito de filtrar facet sem um param `marca` em /products.
 */
export function termoDaApi(f: FiltrosBusca): string | undefined {
  const t = f.q || f.marca;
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
