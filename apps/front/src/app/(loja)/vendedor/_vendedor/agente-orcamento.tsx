'use client';

import { useEffect, useRef, useState } from 'react';
import { MagicWand, X } from '@phosphor-icons/react';
import { apiClient } from '@/lib/api/client';
import { formatBRL } from '@/lib/api/money';
import type { Produto } from '@/lib/api/types';
import { useSession } from '@/features/auth/session-provider';
import { Price } from '@/components/ui/Price';
import { botaoPrimario, botaoSecundario, campo, Erro } from './ui';

type Situacao = 'encontrado' | 'duvida' | 'nao_encontrado';

type Item = {
  linha: number;
  codigo: string | null;
  descricao: string | null;
  quantidade: number;
  situacao: Situacao;
  produto: Produto | null;
  opcoes: Produto[];
};

type Trabalho = {
  id: string;
  status: 'lendo' | 'buscando' | 'pronto' | 'erro';
  erro: string | null;
  total: number;
  feitos: number;
  itens: Item[];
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
 * Só consulta — não mexe no carrinho. Item com mais de um produto possível
 * fica como dúvida; o vendedor escolhe a opção e ela entra na lista e no
 * total só aqui na tela.
 */
export function AgenteOrcamento() {
  const { sessao } = useSession();
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState('');
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [trabalho, setTrabalho] = useState<Trabalho | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [escolhas, setEscolhas] = useState<Record<number, Produto>>({});
  const [copiado, setCopiado] = useState(false);
  const arquivoRef = useRef<HTMLInputElement>(null);

  const cliente = sessao?.customer ?? null;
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

  if (!sessao) return null;

  async function processar() {
    setErro(null);
    setEscolhas({});
    setCopiado(false);
    try {
      let body: FormData | Record<string, unknown>;
      if (arquivo) {
        body = new FormData();
        body.append('arquivo', arquivo);
        body.append('codemp', String(sessao!.empresa.codemp || 1));
        if (cliente) body.append('codparc', String(cliente.codparc));
      } else {
        body = {
          texto,
          codemp: sessao!.empresa.codemp || 1,
          ...(cliente ? { codparc: cliente.codparc } : {}),
        };
      }
      const { id } = await apiClient<{ id: string }>('/orcamento-agente', {
        method: 'POST',
        body,
      });
      setTrabalho({ id, status: 'lendo', erro: null, total: 0, feitos: 0, itens: [] });
    } catch (e) {
      setErro(mensagem(e));
    }
  }

  function novo() {
    setTrabalho(null);
    setTexto('');
    setArquivo(null);
    setEscolhas({});
    if (arquivoRef.current) arquivoRef.current.value = '';
  }

  const itens = trabalho?.itens ?? [];
  const produtoDe = (i: Item) => escolhas[i.linha] ?? i.produto;
  const total = itens.reduce((soma, i) => {
    const p = produtoDe(i);
    return soma + (p?.preco ?? 0) * i.quantidade;
  }, 0);

  async function copiar() {
    const linhas = [
      ['Pedido', 'Código', 'Produto', 'Referência', 'Marca', 'Qtd', 'Preço', 'Subtotal'].join('\t'),
      ...itens.map((i) => {
        const p = produtoDe(i);
        return [
          i.codigo ?? i.descricao ?? '',
          p?.codprod ?? '',
          p?.descrprod ?? (i.situacao === 'duvida' ? 'DÚVIDA' : 'NÃO ENCONTRADO'),
          p?.referencia ?? '',
          p?.marca ?? '',
          i.quantidade,
          p?.preco != null ? formatBRL(p.preco) : '',
          p?.preco != null ? formatBRL(p.preco * i.quantidade) : '',
        ].join('\t');
      }),
      `\t\t\t\t\t\tTotal\t${formatBRL(total)}`,
    ];
    await navigator.clipboard.writeText(linhas.join('\n'));
    setCopiado(true);
  }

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
            <header className="flex items-center justify-between border-b border-line px-5 py-4">
              <div>
                <p className="font-mono text-[11px] font-semibold tracking-[.22em] text-accent">
                  AGENTE DE ORÇAMENTO
                </p>
                <p className="mt-1 text-[13px] text-ink-2">
                  {cliente ? (
                    <>
                      Preços de <strong className="text-ink">{cliente.nomeparc}</strong>{' '}
                      <span className="font-mono text-muted">#{cliente.codparc}</span>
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
                className="rounded-control p-2 text-ink-2 hover:bg-warm-2"
              >
                <X size={20} />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto px-5 py-4">
              {!trabalho ? (
                <div className="grid gap-3">
                  <label className="grid gap-1.5 text-[13px] font-bold text-ink-2">
                    Cole o pedido do cliente
                    <textarea
                      value={texto}
                      onChange={(e) => setTexto(e.target.value)}
                      disabled={!!arquivo}
                      rows={12}
                      placeholder={'2 pastilha freio gol g5\nF000ZS0210 - 1 un\n...'}
                      className={`${campo} h-auto py-2 font-mono text-[13px]`}
                    />
                  </label>
                  <label className="grid gap-1.5 text-[13px] font-bold text-ink-2">
                    ou anexe a planilha (.xlsx ou .csv)
                    <input
                      ref={arquivoRef}
                      type="file"
                      accept=".xlsx,.csv"
                      onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
                      className="text-[13px] font-normal"
                    />
                  </label>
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
              ) : (
                <Resultado
                  trabalho={trabalho}
                  escolhas={escolhas}
                  onEscolher={(linha, p) => setEscolhas((e) => ({ ...e, [linha]: p }))}
                />
              )}
            </div>

            {trabalho ? (
              <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4">
                <span className="text-[14px] text-ink-2">
                  Total <strong className="text-[18px] text-ink">{formatBRL(total)}</strong>
                </span>
                <div className="flex gap-2">
                  <button type="button" className={botaoSecundario} onClick={novo}>
                    Novo pedido
                  </button>
                  <button
                    type="button"
                    className={botaoPrimario}
                    disabled={trabalho.status !== 'pronto'}
                    onClick={copiar}
                  >
                    {copiado ? 'Copiado' : 'Copiar lista'}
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

function Resultado({
  trabalho,
  escolhas,
  onEscolher,
}: {
  trabalho: Trabalho;
  escolhas: Record<number, Produto>;
  onEscolher: (linha: number, produto: Produto) => void;
}) {
  if (trabalho.status === 'erro') {
    return <Erro>{trabalho.erro ?? 'O agente falhou.'}</Erro>;
  }

  return (
    <div className="grid gap-5">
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
        </div>
      ) : null}

      {GRUPOS.map(({ situacao, titulo }) => {
        const doGrupo = trabalho.itens.filter((i) => i.situacao === situacao);
        if (doGrupo.length === 0) return null;
        return (
          <section key={situacao} className="grid gap-2">
            <h3 className="text-[14px] font-extrabold text-ink">
              {titulo} <span className="font-mono text-muted">({doGrupo.length})</span>
            </h3>
            <ul className="grid divide-y divide-line rounded-control border border-line">
              {doGrupo.map((i) => (
                <LinhaItem
                  key={i.linha}
                  item={i}
                  escolhido={escolhas[i.linha] ?? null}
                  onEscolher={(p) => onEscolher(i.linha, p)}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function LinhaItem({
  item,
  escolhido,
  onEscolher,
}: {
  item: Item;
  escolhido: Produto | null;
  onEscolher: (p: Produto) => void;
}) {
  const produto = escolhido ?? item.produto;
  const pedido = [item.codigo, item.descricao].filter(Boolean).join(' · ');

  return (
    <li className="grid gap-2 px-3 py-2.5 text-[13px]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[11.5px] text-muted">
            L{item.linha} · {item.quantidade}× {pedido}
          </p>
          {produto ? <ResumoProduto produto={produto} /> : null}
        </div>
        {produto?.preco != null ? (
          <div className="shrink-0 text-right">
            <Price value={produto.preco} original={produto.preco_original} />
            <p className="text-[11.5px] text-muted">{formatBRL(produto.preco * item.quantidade)}</p>
          </div>
        ) : null}
      </div>

      {item.situacao === 'duvida' ? (
        <div className="grid gap-1">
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
                <span className="shrink-0 font-bold text-ink">{formatBRL(o.preco)}</span>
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
        {produto.disponivel}
      </span>
    </span>
  );
}

function mensagem(e: unknown): string {
  return e instanceof Error ? e.message : 'Não foi possível falar com o agente.';
}
