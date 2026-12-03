'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FileText, FileXls, MagicWand, MagnifyingGlass, X } from '@phosphor-icons/react';
import { apiClient } from '@/lib/api/client';
import { formatBRL } from '@/lib/api/money';
import type { Produto } from '@/lib/api/types';
import { useSession, useSessionDetalhe } from '@/features/auth/session-provider';
import { useCart } from '@/features/cart/cart-provider';
import { Price } from '@/components/ui/Price';
import { QtyStepper } from '@/components/ui/QtyStepper';
import { botaoPrimario, botaoSecundario, campo, Erro } from './ui';

type Situacao = 'encontrado' | 'duvida' | 'nao_encontrado';

type Item = {
  linha: number;
  codigo: string | null;
  descricao: string | null;
  marca?: string | null;
  quantidade: number;
  situacao: Situacao;
  produto: Produto | null;
  opcoes: Produto[];
  /** Outra marca, ou o código existe inativo no cadastro. */
  nota?: string | null;
};

type Trabalho = {
  id: string;
  nome?: string;
  codparc?: number | null;
  status: 'lendo' | 'buscando' | 'pronto' | 'erro';
  erro: string | null;
  total: number;
  feitos: number;
  itens: Item[];
};

/** Um orçamento na lista da tela inicial. */
type Resumo = {
  id: string;
  nome: string;
  codparc: number | null;
  status: 'lendo' | 'buscando' | 'pronto' | 'erro';
  criado_em: string;
  itens: number;
  encontrados: number;
};

const GRUPOS: { situacao: Situacao; titulo: string }[] = [
  { situacao: 'encontrado', titulo: 'Encontrados' },
  { situacao: 'duvida', titulo: 'Dúvidas — escolha o produto' },
  { situacao: 'nao_encontrado', titulo: 'Não encontrados' },
];

/**
 * Agente de orçamento: o vendedor cola o pedido do cliente (ou anexa a
 * planilha) e recebe cada peça com o preço do cliente em atendimento.
 *
 * Os orçamentos prontos ficam salvos e aparecem na tela inicial pelo nome do
 * arquivo. Aberto um, o vendedor marca os itens, acerta a quantidade e manda
 * os marcados para o carrinho. Item com mais de um produto possível fica como
 * dúvida até ele escolher a opção.
 */
export function AgenteOrcamento({
  podeCriarPedido,
}: {
  podeCriarPedido: boolean;
}) {
  const { sessao, carregarSessaoDetalhe } = useSession();
  const cart = useCart();
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const {
    detalhe,
    erro: erroSessao,
    recarregar: recarregarSessao,
  } = useSessionDetalhe(aberto);
  const [texto, setTexto] = useState('');
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [trabalho, setTrabalho] = useState<Trabalho | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [lista, setLista] = useState<Resumo[] | null>(null);
  const [escolhas, setEscolhas] = useState<Record<number, Produto>>({});
  const [marcados, setMarcados] = useState<Record<number, boolean>>({});
  const [quantidades, setQuantidades] = useState<Record<number, number>>({});
  const [busca, setBusca] = useState('');
  const [copiado, setCopiado] = useState(false);
  const arquivoRef = useRef<HTMLInputElement>(null);

  const clienteNome = sessao?.customer?.nomeparc ?? detalhe?.customer?.nomeparc ?? null;
  const clienteCodparc = detalhe?.customer?.codparc ?? null;
  const rodando = trabalho?.status === 'lendo' || trabalho?.status === 'buscando';

  // Consulta o progresso até terminar. 500 itens levam uns minutos.
  useEffect(() => {
    if (!trabalho || !rodando) return;
    const t = setTimeout(async () => {
      try {
        setTrabalho(await apiClient<Trabalho>(`/orcamento-agente/${trabalho.id}`));
      } catch (e) {
        setErro(mensagem(e));
        setTrabalho(null);
      }
    }, 2000);
    return () => clearTimeout(t);
  }, [trabalho, rodando]);

  // A lista da tela inicial: recarrega toda vez que o vendedor volta a ela.
  useEffect(() => {
    if (!aberto || trabalho) return;
    apiClient<Resumo[]>('/orcamento-agente')
      .then(setLista)
      .catch((e) => setErro(mensagem(e)));
  }, [aberto, trabalho]);

  // Com orçamento rodando em segundo plano, a lista se atualiza até ele ficar pronto.
  const listaRodando = lista?.some((o) => o.status === 'lendo' || o.status === 'buscando');
  useEffect(() => {
    if (!aberto || trabalho || !listaRodando) return;
    const t = setTimeout(() => {
      apiClient<Resumo[]>('/orcamento-agente')
        .then(setLista)
        .catch(() => undefined);
    }, 5000);
    return () => clearTimeout(t);
  }, [aberto, trabalho, listaRodando, lista]);

  const itens = useMemo(() => trabalho?.itens ?? [], [trabalho]);
  const produtoDe = (i: Item) => escolhas[i.linha] ?? i.produto;
  // Encontrado vem marcado; dúvida, só depois de escolher a opção.
  const marcado = (i: Item) => !!produtoDe(i) && (marcados[i.linha] ?? i.situacao === 'encontrado');
  const quantidadeDe = (i: Item) => quantidades[i.linha] ?? i.quantidade;

  const escolhidos = itens.filter(marcado);
  const total = escolhidos.reduce(
    (soma, i) => soma + (produtoDe(i)?.preco ?? 0) * quantidadeDe(i),
    0,
  );

  if (!sessao) return null;

  function limparEscolhas() {
    setEscolhas({});
    setMarcados({});
    setQuantidades({});
    setBusca('');
    setCopiado(false);
  }

  async function processar() {
    setErro(null);
    limparEscolhas();
    try {
      const sessaoAtual = detalhe ?? (await carregarSessaoDetalhe());
      const codemp = sessaoAtual.empresa.codemp || 1;
      const codparcAtual = sessaoAtual.customer?.codparc ?? null;
      let body: FormData | Record<string, unknown>;
      if (arquivo) {
        body = new FormData();
        body.append('arquivo', arquivo);
        body.append('codemp', String(codemp));
        if (codparcAtual != null) body.append('codparc', String(codparcAtual));
      } else {
        body = {
          texto,
          codemp,
          ...(codparcAtual != null ? { codparc: codparcAtual } : {}),
        };
      }
      const { id } = await apiClient<{ id: string }>('/orcamento-agente', {
        method: 'POST',
        body,
      });
      setTrabalho({
        id,
        nome: arquivo?.name,
        codparc: codparcAtual,
        status: 'lendo',
        erro: null,
        total: 0,
        feitos: 0,
        itens: [],
      });
    } catch (e) {
      setErro(mensagem(e));
    }
  }

  async function abrir(id: string) {
    setErro(null);
    limparEscolhas();
    try {
      setTrabalho(await apiClient<Trabalho>(`/orcamento-agente/${id}`));
    } catch (e) {
      setErro(mensagem(e));
    }
  }

  function voltar() {
    setTrabalho(null);
    setTexto('');
    setArquivo(null);
    limparEscolhas();
    if (arquivoRef.current) arquivoRef.current.value = '';
  }

  /** Os itens marcados, como estão na tela. */
  async function exportarExcel() {
    if (!trabalho) return;
    const blob = await planilhaDoOrcamento(escolhidos.map((i) => produtoDe(i)!));
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Orçamento - ${(trabalho.nome ?? 'pedido colado').replace(/\.(xlsx|csv|docx)$/i, '')}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  }

  /** Os marcados vão para o carrinho; o vendedor fecha o pedido de lá. */
  async function criarPedido() {
    const ok = await cart.adicionarLoteComAviso(
      escolhidos.map((i) => ({ produto: produtoDe(i)!, quantidade: quantidadeDe(i) })),
    );
    if (!ok) return;
    setAberto(false);
    router.push(podeCriarPedido ? '/vendedor/pdv' : '/carrinho');
  }

  async function copiar() {
    const linhas = [
      ['Pedido', 'Código', 'Produto', 'Referência', 'Marca', 'Qtd', 'Unitário', 'Subtotal'].join('\t'),
      ...escolhidos.map((i) => {
        const p = produtoDe(i)!;
        return [
          i.codigo ?? i.descricao ?? '',
          p.codprod,
          p.descrprod ?? '',
          p.referencia ?? '',
          p.marca ?? '',
          quantidadeDe(i),
          p.preco != null ? formatBRL(p.preco) : '',
          p.preco != null ? formatBRL(p.preco * quantidadeDe(i)) : '',
        ].join('\t');
      }),
      `\t\t\t\t\t\tTotal\t${formatBRL(total)}`,
    ];
    await navigator.clipboard.writeText(linhas.join('\n'));
    setCopiado(true);
  }

  // Preço é o do cliente do orçamento; avisa quando o atendimento é outro.
  const outroCliente =
    detalhe != null &&
    trabalho?.codparc !== undefined &&
    (trabalho.codparc ?? null) !== clienteCodparc;

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        aria-label="Agente de orçamento"
        // Acima do botão de ajuda, que ocupa o canto.
        className="fixed bottom-[96px] right-6 z-40 flex items-center gap-3 transition hover:scale-[1.06]"
      >
        <span className="hidden rounded-pill bg-white px-4 py-2 text-[13px] font-bold text-ink shadow-float loja:inline">
          Agente de orçamento
        </span>
        <span className="flex size-[54px] items-center justify-center rounded-pill bg-accent text-white shadow-fab">
          <MagicWand size={26} weight="fill" />
        </span>
      </button>

      {aberto ? (
        <div className="fixed inset-0 z-[60] flex justify-end bg-ink/40" onClick={() => setAberto(false)}>
          <aside
            className="flex h-full w-full max-w-[760px] flex-col bg-white shadow-float"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
              <div className="min-w-0">
                <p className="font-mono text-[11px] font-semibold tracking-[.22em] text-accent">
                  AGENTE DE ORÇAMENTO
                </p>
                {trabalho?.nome ? (
                  <p className="mt-1 break-words text-[14px] font-bold text-ink">{trabalho.nome}</p>
                ) : null}
                <p className="mt-1 text-[13px] text-ink-2">
                  {sessao.customer ? (
                    <>
                      Preços de <strong className="text-ink">{clienteNome}</strong>
                      {clienteCodparc != null ? (
                        <>
                          {' '}
                          <span className="font-mono text-muted">#{clienteCodparc}</span>
                        </>
                      ) : null}
                    </>
                  ) : (
                    'Sem cliente em atendimento: preço da tabela base.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAberto(false)}
                aria-label="Fechar"
                className="shrink-0 rounded-control p-2 text-ink-2 hover:bg-warm-2"
              >
                <X size={20} />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto px-5 py-4">
              {!trabalho ? (
                <div className="grid gap-6">
                  <div className="grid gap-3">
                    <label className="grid gap-1.5 text-[13px] font-bold text-ink-2">
                      Cole o pedido do cliente
                      <textarea
                        value={texto}
                        onChange={(e) => setTexto(e.target.value)}
                        disabled={!!arquivo}
                        rows={8}
                        placeholder={'2 pastilha freio gol g5\nF000ZS0210 - 1 un\n...'}
                        className={`${campo} h-auto py-2 font-mono text-[13px]`}
                      />
                    </label>
                    <label className="grid gap-1.5 text-[13px] font-bold text-ink-2">
                      ou anexe a planilha (.xlsx ou .csv) ou o Word (.docx)
                      <input
                        ref={arquivoRef}
                        type="file"
                        accept=".xlsx,.csv,.docx"
                        onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
                        className="text-[13px] font-normal"
                      />
                    </label>
                    {erroSessao ? (
                      <div className="grid gap-2">
                        <Erro>{erroSessao}</Erro>
                        <div>
                          <button type="button" className={botaoSecundario} onClick={recarregarSessao}>
                            Tentar novamente
                          </button>
                        </div>
                      </div>
                    ) : null}
                    {erro ? <Erro>{erro}</Erro> : null}
                    <div>
                      <button
                        type="button"
                        className={botaoPrimario}
                        disabled={!arquivo && texto.trim().length === 0}
                        onClick={processar}
                      >
                        Montar orçamento
                      </button>
                    </div>
                  </div>

                  <ListaOrcamentos lista={lista} onAbrir={abrir} />
                </div>
              ) : (
                <Resultado
                  trabalho={trabalho}
                  outroCliente={outroCliente}
                  busca={busca}
                  onBusca={setBusca}
                  escolhas={escolhas}
                  marcado={marcado}
                  quantidadeDe={quantidadeDe}
                  onEscolher={(linha, p) => {
                    setEscolhas((e) => ({ ...e, [linha]: p }));
                    setMarcados((m) => ({ ...m, [linha]: true }));
                  }}
                  onMarcar={(linha, v) => setMarcados((m) => ({ ...m, [linha]: v }))}
                  onQuantidade={(linha, q) => setQuantidades((s) => ({ ...s, [linha]: q }))}
                />
              )}
            </div>

            {trabalho ? (
              <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4">
                <span className="text-[14px] text-ink-2">
                  {escolhidos.length} {escolhidos.length === 1 ? 'item' : 'itens'} · Total{' '}
                  <strong className="text-[18px] text-ink">{formatBRL(total)}</strong>
                </span>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={botaoSecundario} onClick={voltar}>
                    Voltar
                  </button>
                  <button
                    type="button"
                    className={botaoSecundario}
                    disabled={trabalho.status !== 'pronto' || escolhidos.length === 0}
                    onClick={copiar}
                  >
                    {copiado ? 'Copiado' : 'Copiar lista'}
                  </button>
                  <button
                    type="button"
                    className={botaoSecundario}
                    disabled={trabalho.status !== 'pronto' || escolhidos.length === 0}
                    onClick={exportarExcel}
                  >
                    <FileXls size={16} />
                    Exportar Excel
                  </button>
                  <button
                    type="button"
                    className={botaoPrimario}
                    disabled={trabalho.status !== 'pronto' || escolhidos.length === 0}
                    onClick={criarPedido}
                  >
                    Criar pedido
                  </button>
                </div>
              </footer>
            ) : null}
          </aside>
        </div>
      ) : null}
    </>
  );
}

function ListaOrcamentos({
  lista,
  onAbrir,
}: {
  lista: Resumo[] | null;
  onAbrir: (id: string) => void;
}) {
  if (!lista || lista.length === 0) return null;

  return (
    <section className="grid gap-2">
      <h3 className="text-[14px] font-extrabold text-ink">Orçamentos</h3>
      <ul className="grid divide-y divide-line rounded-control border border-line">
        {lista.map((o) => (
          <li key={o.id}>
            <button
              type="button"
              onClick={() => onAbrir(o.id)}
              className="flex w-full items-start gap-3 px-3 py-2.5 text-left hover:bg-warm-2"
            >
              <FileText size={20} className="mt-0.5 shrink-0 text-ink-2" />
              <span className="min-w-0 flex-1">
                <span className="block break-words text-[13.5px] font-bold text-ink">{o.nome}</span>
                <span className="block font-mono text-[11.5px] text-muted">
                  {new Date(o.criado_em).toLocaleString('pt-BR', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                  {o.codparc ? ` · cliente #${o.codparc}` : ' · tabela base'}
                  {o.status === 'pronto'
                    ? ` · ${o.itens} itens · ${o.encontrados} encontrados`
                    : o.status === 'erro'
                      ? ' · falhou'
                      : ' · processando…'}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Resultado({
  trabalho,
  outroCliente,
  busca,
  onBusca,
  escolhas,
  marcado,
  quantidadeDe,
  onEscolher,
  onMarcar,
  onQuantidade,
}: {
  trabalho: Trabalho;
  outroCliente: boolean;
  busca: string;
  onBusca: (v: string) => void;
  escolhas: Record<number, Produto>;
  marcado: (i: Item) => boolean;
  quantidadeDe: (i: Item) => number;
  onEscolher: (linha: number, produto: Produto) => void;
  onMarcar: (linha: number, v: boolean) => void;
  onQuantidade: (linha: number, q: number) => void;
}) {
  if (trabalho.status === 'erro') {
    return <Erro>{trabalho.erro ?? 'O agente falhou.'}</Erro>;
  }

  const termo = normalizar(busca);
  const itens = termo
    ? trabalho.itens.filter((i) => textoDoItem(i).includes(termo))
    : trabalho.itens;

  // grid-cols-1 (minmax(0,1fr)): sem ele a descrição longa estica a coluna
  // para fora do painel.
  return (
    <div className="grid grid-cols-1 gap-5">
      {trabalho.status !== 'pronto' ? (
        <div className="grid gap-2">
          <p className="text-[13px] text-ink-2">
            {trabalho.status === 'lendo'
              ? 'Lendo o pedido…'
              : `Buscando ${trabalho.feitos} de ${trabalho.total} itens…`}
          </p>
          <div className="h-2 overflow-hidden rounded-pill bg-warm-2">
            <div
              className="h-full bg-accent transition-[width]"
              style={{
                width: `${trabalho.total ? (trabalho.feitos / trabalho.total) * 100 : 5}%`,
              }}
            />
          </div>
          <p className="text-[12px] text-muted">
            Pode sair desta tela: o orçamento continua e aparece na lista quando ficar pronto.
          </p>
        </div>
      ) : null}

      {outroCliente ? (
        <p className="rounded-control bg-warm-2 px-3 py-2 text-[12.5px] text-ink-2">
          Orçado com o preço {trabalho.codparc ? `do cliente #${trabalho.codparc}` : 'da tabela base'},
          não o do cliente em atendimento.
        </p>
      ) : null}

      {trabalho.itens.length > 0 ? (
        <label className="relative block">
          <MagnifyingGlass
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            type="search"
            value={busca}
            onChange={(e) => onBusca(e.target.value)}
            placeholder="Procurar no pedido: código, peça, marca…"
            className={`${campo} pl-9`}
          />
        </label>
      ) : null}

      {GRUPOS.map(({ situacao, titulo }) => {
        const doGrupo = itens.filter((i) => i.situacao === situacao);
        if (doGrupo.length === 0) return null;
        return (
          <section key={situacao} className="grid grid-cols-1 gap-2">
            <h3 className="text-[14px] font-extrabold text-ink">
              {titulo} <span className="font-mono text-muted">({doGrupo.length})</span>
            </h3>
            <ul className="grid grid-cols-1 divide-y divide-line rounded-control border border-line">
              {doGrupo.map((i) => (
                <LinhaItem
                  key={i.linha}
                  item={i}
                  escolhido={escolhas[i.linha] ?? null}
                  marcado={marcado(i)}
                  quantidade={quantidadeDe(i)}
                  onEscolher={(p) => onEscolher(i.linha, p)}
                  onMarcar={(v) => onMarcar(i.linha, v)}
                  onQuantidade={(q) => onQuantidade(i.linha, q)}
                />
              ))}
            </ul>
          </section>
        );
      })}

      {termo && itens.length === 0 ? (
        <p className="text-[13px] text-muted">Nenhum item do pedido bate com “{busca}”.</p>
      ) : null}
    </div>
  );
}

function LinhaItem({
  item,
  escolhido,
  marcado,
  quantidade,
  onEscolher,
  onMarcar,
  onQuantidade,
}: {
  item: Item;
  escolhido: Produto | null;
  marcado: boolean;
  quantidade: number;
  onEscolher: (p: Produto) => void;
  onMarcar: (v: boolean) => void;
  onQuantidade: (q: number) => void;
}) {
  const produto = escolhido ?? item.produto;
  const pedido = [item.codigo, item.descricao].filter(Boolean).join(' · ');

  return (
    <li className={`grid gap-2 px-3 py-2.5 text-[13px] ${produto && !marcado ? 'opacity-60' : ''}`}>
      <div className="flex items-start gap-3">
        {produto ? (
          <input
            type="checkbox"
            checked={marcado}
            onChange={(e) => onMarcar(e.target.checked)}
            aria-label="Levar este item para o pedido"
            className="mt-1 size-4 shrink-0 accent-accent"
          />
        ) : (
          <span className="size-4 shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[11.5px] text-muted">
            L{item.linha} · {item.quantidade}× {pedido}
          </p>
          {item.nota ? <p className="text-[12px] font-semibold text-accent">{item.nota}</p> : null}
          {produto ? <ResumoProduto produto={produto} /> : null}
        </div>
        {produto ? (
          <div className="grid shrink-0 justify-items-end gap-1">
            <QtyStepper
              value={quantidade}
              onChange={onQuantidade}
              agrupamentoMinimo={produto.agrupamento_minimo}
              size="row"
              editavel
            />
            {produto.preco != null ? (
              <span className="text-right text-[11.5px] text-muted">
                Unit. <Price value={produto.preco} original={produto.preco_original} className="text-[13px]" />
                <br />
                Subtotal <strong className="text-ink">{formatBRL(produto.preco * quantidade)}</strong>
              </span>
            ) : (
              <span className="text-[11.5px] text-muted">Sem preço</span>
            )}
          </div>
        ) : null}
      </div>

      {item.situacao === 'duvida' ? (
        <div className="grid gap-1 pl-7">
          {item.opcoes.map((o) => (
            <button
              key={o.codprod}
              type="button"
              onClick={() => onEscolher(o)}
              className={`flex items-center justify-between gap-3 rounded-control border px-2.5 py-1.5 text-left ${
                escolhido?.codprod === o.codprod ? 'border-accent bg-accent-soft' : 'border-line hover:bg-warm-2'
              }`}
            >
              <ResumoProduto produto={o} />
              {o.preco != null ? (
                <span className="shrink-0 text-right">
                  <Price value={o.preco} original={o.preco_original} />
                  <span className="block text-[11px] text-muted">unitário</span>
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </li>
  );
}

function ResumoProduto({ produto }: { produto: Produto }) {
  return (
    <span className="block min-w-0">
      <span className="block truncate font-bold text-ink">{produto.descrprod}</span>
      <span className="block font-mono text-[11.5px] text-muted">
        #{produto.codprod} · {produto.referencia ?? '—'} · {produto.marca ?? '—'} · estoque{' '}
        {typeof produto.disponivel === 'number' && Number.isFinite(produto.disponivel)
          ? produto.disponivel
          : 'sob consulta'}
      </span>
    </span>
  );
}

/** Minúsculas e sem acento, para "valvula" achar "VÁLVULA". */
function normalizar(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** Tudo o que a busca do pedido olha: o que o cliente pediu e os produtos. */
function textoDoItem(i: Item): string {
  const produtos = [i.produto, ...i.opcoes].filter((p): p is Produto => !!p);
  return normalizar(
    [
      i.codigo,
      i.descricao,
      ...produtos.flatMap((p) => [String(p.codprod), p.descrprod, p.referencia, p.marca]),
    ]
      .filter(Boolean)
      .join(' '),
  );
}

/**
 * O orçamento em .xlsx: só os itens marcados, com o produto escolhido.
 * Dúvida sem opção escolhida não entra — não está marcada. O exceljs só
 * carrega no clique: são centenas de KB que a área do vendedor não precisa
 * no resto do tempo.
 *
 * Com o "Cabeçalho do orçamento" cadastrado no admin, a imagem ocupa a
 * primeira linha, na largura da tabela.
 */
async function planilhaDoOrcamento(produtos: Produto[]): Promise<Blob> {
  const { default: ExcelJS } = await import('exceljs');
  const livro = new ExcelJS.Workbook();
  const aba = livro.addWorksheet('Orçamento');

  aba.columns = [
    { key: 'codigo', width: 12 },
    { key: 'descricao', width: 60 },
    { key: 'marca', width: 22 },
    { key: 'preco', width: 14, style: { numFmt: '"R$" #,##0.00' } },
  ];

  const cabecalho = await imagemDoCabecalho();
  if (cabecalho) {
    // Largura das 4 colunas em px (~7 px por unidade de largura do Excel).
    const largura = (12 + 60 + 22 + 14) * 7;
    const altura = Math.round((largura * cabecalho.altura) / cabecalho.largura);
    const id = livro.addImage({ buffer: cabecalho.bytes, extension: cabecalho.extensao });
    aba.addRow([]).height = altura * 0.75; // altura de linha é em pontos
    aba.addImage(id, { tl: { col: 0, row: 0 }, ext: { width: largura, height: altura } });
    aba.addRow([]);
  }

  const titulo = aba.addRow(['Código', 'Descrição', 'Marca', 'Preço']);
  titulo.font = { bold: true };
  aba.views = [{ state: 'frozen', ySplit: titulo.number }];
  // Impresso: as 4 colunas numa página de largura, e a imagem com os títulos
  // repetidos no topo de cada folha.
  aba.pageSetup = {
    paperSize: 9, // A4
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow: `1:${titulo.number}`,
  };

  for (const p of produtos) {
    aba.addRow({
      codigo: p.codprod,
      descricao: p.descrprod ?? '',
      marca: p.marca ?? '',
      preco: p.preco ?? null,
    });
  }

  const buffer = await livro.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/**
 * A imagem do admin, pelo proxy do site: ele segue o redirecionamento para o
 * bucket no servidor, então não esbarra em CORS. Nulo sem imagem cadastrada
 * ou num formato que o Excel não aceita (o exceljs só embute PNG e JPEG).
 */
async function imagemDoCabecalho(): Promise<{
  bytes: ArrayBuffer;
  extensao: 'png' | 'jpeg';
  largura: number;
  altura: number;
} | null> {
  try {
    const r = await fetch('/api/settings/cabecalho-orcamento', { cache: 'no-store' });
    const tipo = r.headers.get('content-type') ?? '';
    const extensao = tipo.includes('png') ? 'png' : tipo.includes('jpeg') ? 'jpeg' : null;
    if (!r.ok || !extensao) return null;
    const blob = await r.blob();
    const { width, height } = await createImageBitmap(blob);
    return { bytes: await blob.arrayBuffer(), extensao, largura: width, altura: height };
  } catch {
    return null;
  }
}

function mensagem(e: unknown): string {
  return e instanceof Error ? e.message : 'Não foi possível falar com o agente.';
}
