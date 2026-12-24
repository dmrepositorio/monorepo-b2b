import type { Metadata } from 'next';
import { getSession } from '@/features/auth/session';
import { exigirCatalogo } from '@/features/auth/exigir-catalogo';
import { apiServer } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import type { ListaCategorias, ListaProdutos, Produto } from '@/lib/api/types';
import { produtoVitrineOk } from '@/lib/api/produto-vitrine';
import { Catalogo } from './catalogo';
import {
  caminhoProdutos,
  parseFiltros,
  termoDaApi,
  umParam,
  type MarcaFacet,
} from './query';

export const dynamic = 'force-dynamic';

type Search = Record<string, string | string[] | undefined>;

type Props = {
  searchParams: Promise<Search>;
};

type ListaMarcas = { marcas: MarcaFacet[] };

type VeiculoPlaca = {
  placa: string;
  marca: string | null;
  modelo: string | null;
  ano: string | null;
};

type PecaCatalogo = {
  produtos: Array<{
    codprod: number;
    descrprod: string | null;
    referencia: string | null;
    unidade: string | null;
    disponivel: number;
  }>;
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const q = umParam((await searchParams).q).trim();
  return { title: q ? `Busca: ${q}` : 'Pesquisa' };
}

export default async function BuscaPage({ searchParams }: Props) {
  const filtros = parseFiltros(await searchParams);
  const sessao = await getSession();
  await exigirCatalogo(sessao, '/busca');
  let logado = Boolean(sessao);
  const grupo = filtros.grupo ? Number(filtros.grupo) : NaN;
  const codgrupoprod = Number.isFinite(grupo) && grupo > 0 ? grupo : undefined;
  const termo = termoDaApi(filtros);

  const buscaCurta = Boolean(filtros.q && filtros.q.length < 2 && !filtros.marca);

  const [marcasRes, segmentosRes] = await Promise.all([
    carregarMarcas(),
    carregarSegmentos(),
  ]);

  let produtos: Produto[] = [];
  let proximo: number | null = null;
  let erro: string | null = null;
  let aviso: string | null = null;
  let modoPlaca = false;
  let titulo = tituloDaBusca(filtros);

  if (buscaCurta) {
    erro = null;
    titulo = 'Pesquisa';
  } else if (filtros.placa && logado && sessao) {
    modoPlaca = true;
    const placaRes = await carregarPorPlaca(
      filtros.placa,
      sessao.empresa.codemp,
      sessao.customer?.codparc,
    );
    produtos = placaRes.produtos;
    aviso = placaRes.aviso;
    erro = placaRes.erro;
    titulo = placaRes.titulo ?? titulo;
  } else if (filtros.montadora && filtros.veiculo && logado && sessao) {
    modoPlaca = true;
    const veiculoRes = await carregarPorVeiculo(
      filtros.montadora,
      filtros.veiculo,
      sessao.empresa.codemp,
      sessao.customer?.codparc,
    );
    produtos = veiculoRes.produtos;
    aviso = veiculoRes.aviso;
    erro = veiculoRes.erro;
    titulo = veiculoRes.titulo ?? titulo;
  } else if (filtros.placa && !logado) {
    aviso = 'Busca por placa só está disponível para cliente logado.';
    const lista = await carregarLista({
      logado: false,
      search: termo,
      codgrupoprod,
    });
    produtos = lista.produtos;
    proximo = lista.proximo;
    erro = lista.erro;
  } else {
    const lista = await carregarLista({
      logado,
      codemp: sessao?.empresa.codemp,
      codparc: sessao?.customer?.codparc,
      search: termo,
      codgrupoprod,
    });
    produtos = lista.produtos;
    proximo = lista.proximo;
    erro = lista.erro;
    if (lista.sessaoCaiu) logado = false;
  }

  const caminhoBase =
    modoPlaca || buscaCurta
      ? null
      : caminhoProdutos({
          logado,
          codemp: sessao?.empresa.codemp,
          codparc: sessao?.customer?.codparc,
          search: termo,
          codgrupoprod,
        });

  return (
    <main className="container-b2b py-6 loja:py-8">
      <Catalogo
        filtros={filtros}
        marcas={marcasRes.marcas}
        marcasOk={marcasRes.ok}
        segmentos={segmentosRes}
        iniciais={produtos}
        proximoInicial={proximo}
        caminhoBase={caminhoBase}
        erro={erro}
        aviso={aviso}
        titulo={titulo}
        logado={logado}
      />
    </main>
  );
}

/** ProductRow é client: `preco` e `disponivel` no objeto vazam no RSC mesmo com <Price> nulo. */
function semPrecoPublico(p: Produto): Produto {
  const { preco, preco_original, codtab, disponivel, ...resto } = p;
  void preco;
  void preco_original;
  void codtab;
  void disponivel;
  return {
    ...resto,
    unidades: resto.unidades?.map((u) => {
      const {
        preco: precoU,
        preco_original: precoOriginalU,
        disponivel: disponivelU,
        ...restoU
      } = u;
      void precoU;
      void precoOriginalU;
      void disponivelU;
      return restoU;
    }),
  };
}

function tituloDaBusca(f: ReturnType<typeof parseFiltros>): string {
  if (f.q) return `Resultados para “${f.q}”`;
  if (f.montadora || f.veiculo) {
    return [f.montadora, f.veiculo].filter(Boolean).join(' ');
  }
  if (f.marca) return `Marca ${f.marca}`;
  if (f.placa) return `Placa ${f.placa}`;
  return 'Pesquisa de produtos';
}

async function carregarLista(opts: {
  logado: boolean;
  codemp?: number;
  codparc?: number | null;
  search?: string;
  codgrupoprod?: number;
}): Promise<{
  produtos: Produto[];
  proximo: number | null;
  erro: string | null;
  sessaoCaiu?: boolean;
}> {
  try {
    const lista = await apiServer<ListaProdutos>(
      caminhoProdutos({ ...opts, limit: 40 }),
    );
    const produtos = (opts.logado
      ? lista.produtos
      : lista.produtos.map(semPrecoPublico)
    ).filter(produtoVitrineOk);
    return { produtos, proximo: lista.proximo, erro: null };
  } catch (e) {
    if (opts.logado && e instanceof ApiRequestError && e.status === 401) {
      const retry = await carregarLista({ ...opts, logado: false });
      return { ...retry, sessaoCaiu: true };
    }
    return {
      produtos: [],
      proximo: null,
      erro:
        e instanceof ApiRequestError
          ? e.message
          : 'Não foi possível buscar produtos.',
    };
  }
}

async function carregarMarcas(): Promise<{ marcas: MarcaFacet[]; ok: boolean }> {
  try {
    const data = await apiServer<ListaMarcas>('/brands');
    return { marcas: data.marcas ?? [], ok: true };
  } catch {
    // Rota nova: se o BrandModule ainda não estiver no AppModule, o card
    // permanece e a lista fica vazia — sem inventar contagem.
    return { marcas: [], ok: false };
  }
}

async function carregarSegmentos() {
  try {
    const data = await apiServer<ListaCategorias>('/product-groups');
    return data.categorias ?? [];
  } catch {
    return [];
  }
}

async function carregarPorPlaca(
  placa: string,
  codemp: number,
  codparc: number | null | undefined,
): Promise<{
  produtos: Produto[];
  aviso: string | null;
  erro: string | null;
  titulo: string | null;
}> {
  let veiculo: VeiculoPlaca;
  try {
    veiculo = await apiServer<VeiculoPlaca>(
      `/plate/${encodeURIComponent(placa)}`,
    );
  } catch (e) {
    // Mensagem crua do fornecedor não serve na tela. O 503/502 já fica no
    // log da API; console.error aqui vira overlay do Next no meio da busca.
    const status = e instanceof ApiRequestError ? e.status : 0;

    return {
      produtos: [],
      aviso: null,
      erro: mensagemDePlaca(status),
      titulo: null,
    };
  }

  const titulo = [veiculo.marca, veiculo.modelo, veiculo.ano]
    .filter(Boolean)
    .join(' ');

  if (!veiculo.marca || !veiculo.modelo) {
    return {
      produtos: [],
      aviso: 'Placa encontrada, mas sem marca/modelo para cruzar o catálogo.',
      erro: null,
      titulo: titulo || `Placa ${veiculo.placa}`,
    };
  }

  try {
    const p = new URLSearchParams({
      marca: veiculo.marca,
      modelo: veiculo.modelo,
      codemp: String(codemp),
    });
    if (veiculo.ano) p.set('ano', veiculo.ano);
    const pecas = await apiServer<PecaCatalogo[]>(`/catalog/parts?${p.toString()}`);
    const produtos = pecasParaProdutos(pecas);
    return {
      produtos,
      aviso: null,
      erro: null,
      titulo: titulo || `Placa ${veiculo.placa}`,
    };
  } catch {
    return estoquePeloModelo(
      veiculo.modelo,
      codemp,
      codparc,
      titulo || `Placa ${veiculo.placa}`,
    );
  }
}

/**
 * Traduz a falha da consulta de placa para algo que o cliente possa agir.
 *
 * O 502 é o caso comum e não é culpa de quem digitou: a APIBrasil devolve 503
 * do fornecedor dela quando a base do Detran está fora, e isso é intermitente.
 * Por isso a mensagem aponta a saída que já está do lado, na mesma faixa.
 */
async function carregarPorVeiculo(
  marca: string,
  modelo: string,
  codemp: number,
  codparc: number | null | undefined,
): Promise<{
  produtos: Produto[];
  aviso: string | null;
  erro: string | null;
  titulo: string | null;
}> {
  try {
    const p = new URLSearchParams({
      marca,
      modelo,
      codemp: String(codemp),
    });
    const pecas = await apiServer<PecaCatalogo[]>(`/catalog/parts?${p.toString()}`);
    return {
      produtos: pecasParaProdutos(pecas),
      aviso: null,
      erro: null,
      titulo: `${marca} ${modelo}`,
    };
  } catch {
    return estoquePeloModelo(modelo, codemp, codparc, `${marca} ${modelo}`);
  }
}

async function estoquePeloModelo(
  modelo: string,
  codemp: number,
  codparc: number | null | undefined,
  titulo: string,
): Promise<{
  produtos: Produto[];
  aviso: string | null;
  erro: string | null;
  titulo: string;
}> {
  const lista = await carregarLista({
    logado: true,
    codemp,
    codparc,
    search: modelo,
  });
  if (lista.produtos.length > 0) {
    return {
      produtos: lista.produtos,
      aviso:
        'Catálogo de aplicação fora. Lista o que tem o modelo no nome, no estoque.',
      erro: null,
      titulo,
    };
  }
  return {
    produtos: [],
    aviso: null,
    erro: lista.erro ?? 'Catálogo de peças indisponível no momento.',
    titulo,
  };
}

function pecasParaProdutos(pecas: PecaCatalogo[]): Produto[] {
  const vistos = new Set<number>();
  const produtos: Produto[] = [];
  for (const peca of pecas) {
    for (const item of peca.produtos) {
      if (vistos.has(item.codprod)) continue;
      vistos.add(item.codprod);
      produtos.push({
        codprod: item.codprod,
        descrprod: item.descrprod,
        referencia: item.referencia,
        marca: null,
        unidade: item.unidade,
        disponivel: item.disponivel,
        agrupamento_minimo: null,
        imagem: null,
      });
    }
  }
  return produtos;
}

function mensagemDePlaca(status: number): string {
  if (status === 404) {
    return 'Não encontramos esse veículo. Confira os caracteres da placa.';
  }
  if (status === 412) {
    return 'A placa precisa ter 7 caracteres, sem hífen.';
  }
  return 'A consulta de placa está indisponível no momento. Busque pela montadora e pelo modelo, ao lado.';
}
