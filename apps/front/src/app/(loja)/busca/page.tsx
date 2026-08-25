import type { Metadata } from 'next';
import { getSession } from '@/features/auth/session';
import { apiServer } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import type { ListaCategorias, ListaProdutos, Produto } from '@/lib/api/types';
import { Filtros } from './filtros';
import { Resultados } from './resultados';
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
  const logado = Boolean(sessao);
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
    );
    produtos = placaRes.produtos;
    aviso = placaRes.aviso;
    erro = placaRes.erro;
    titulo = placaRes.titulo ?? titulo;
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
      <div className="grid gap-5 loja:grid-cols-[272px_1fr] loja:items-start">
        <Filtros
          key={`${filtros.q}|${filtros.marca}|${filtros.grupo}|${filtros.placa}`}
          atual={filtros}
          marcas={marcasRes.marcas}
          marcasOk={marcasRes.ok}
          segmentos={segmentosRes}
        />
        <Resultados
          key={`${filtros.q}|${filtros.marca}|${filtros.grupo}|${filtros.placa}|${logado}`}
          iniciais={produtos}
          proximoInicial={proximo}
          caminhoBase={caminhoBase}
          filtros={filtros}
          erro={erro}
          aviso={aviso}
          titulo={titulo}
        />
      </div>
    </main>
  );
}

/** ProductRow é client: `preco` no objeto vaza no RSC mesmo com <Price> nulo. */
function semPrecoPublico(p: Produto): Produto {
  const { preco, codtab, ...resto } = p;
  void preco;
  void codtab;
  return resto;
}

function tituloDaBusca(f: ReturnType<typeof parseFiltros>): string {
  if (f.q) return `Resultados para “${f.q}”`;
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
}): Promise<{ produtos: Produto[]; proximo: number | null; erro: string | null }> {
  try {
    const lista = await apiServer<ListaProdutos>(
      caminhoProdutos({ ...opts, limit: 40 }),
    );
    const produtos = opts.logado
      ? lista.produtos
      : lista.produtos.map(semPrecoPublico);
    return { produtos, proximo: lista.proximo, erro: null };
  } catch (e) {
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
    // A mensagem crua vem do fornecedor da consulta ("Fornecedor retornou erro
    // ao processar a consulta") e não diz nada a quem está comprando. Fica no
    // log, para diagnóstico, e a tela recebe algo acionável.
    const status = e instanceof ApiRequestError ? e.status : 0;
    console.error(
      `[placa] ${placa} falhou (${status}):`,
      e instanceof Error ? e.message : e,
    );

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
    const vistos = new Set<number>();
    const produtos: Produto[] = [];
    for (const peca of pecas) {
      for (const item of peca.produtos) {
        if (vistos.has(item.codprod)) continue;
        vistos.add(item.codprod);
        // catalog/parts não traz preço, foto nem agrupamento — não inventar.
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
    return {
      produtos,
      aviso: null,
      erro: null,
      titulo: titulo || `Placa ${veiculo.placa}`,
    };
  } catch (e) {
    return {
      produtos: [],
      aviso: null,
      erro:
        e instanceof ApiRequestError
          ? e.message
          : 'Catálogo de peças indisponível no momento.',
      titulo: titulo || `Placa ${veiculo.placa}`,
    };
  }
}

/**
 * Traduz a falha da consulta de placa para algo que o cliente possa agir.
 *
 * O 502 é o caso comum e não é culpa de quem digitou: a APIBrasil devolve 503
 * do fornecedor dela quando a base do Detran está fora, e isso é intermitente.
 * Por isso a mensagem aponta a saída que já está do lado, na mesma faixa.
 */
function mensagemDePlaca(status: number): string {
  if (status === 404) {
    return 'Não encontramos esse veículo. Confira os caracteres da placa.';
  }
  if (status === 412) {
    return 'A placa precisa ter 7 caracteres, sem hífen.';
  }
  return 'A consulta de placa está indisponível no momento. Busque pela montadora e pelo modelo, ao lado.';
}
