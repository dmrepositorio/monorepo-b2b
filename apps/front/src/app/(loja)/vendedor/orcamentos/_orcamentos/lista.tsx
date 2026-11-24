'use client';

import { useState } from 'react';
import {
  CaretDown,
  CaretUp,
  DownloadSimple,
  ShareNetwork,
  Trash,
} from '@phosphor-icons/react';
import { apiClient } from '@/lib/api/client';
import { formatBRL } from '@/lib/api/money';
import type { OrcamentoDetalhe, OrcamentoResumo } from '@/lib/api/types';
import { compartilharOuBaixarOrcamento } from '@/lib/orcamento-pdf';

export function ListaOrcamentos({ inicial }: { inicial: OrcamentoResumo[] }) {
  const [lista, setLista] = useState(inicial);
  const [abertoId, setAbertoId] = useState<number | null>(null);
  const [detalhes, setDetalhes] = useState<Record<number, OrcamentoDetalhe>>({});
  const [carregandoDetalhe, setCarregandoDetalhe] = useState<number | null>(null);
  const [baixandoId, setBaixandoId] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  async function alternarDetalhe(id: number) {
    if (abertoId === id) {
      setAbertoId(null);
      return;
    }
    setAbertoId(id);
    if (detalhes[id]) return;

    setCarregandoDetalhe(id);
    setErro(null);
    try {
      const det = await apiClient<OrcamentoDetalhe>(`/orcamentos/${id}`);
      setDetalhes((prev) => ({ ...prev, [id]: det }));
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Não foi possível abrir o orçamento.',
      );
    } finally {
      setCarregandoDetalhe(null);
    }
  }

  async function acaoPdf(
    o: OrcamentoResumo,
    apenasDownload: boolean,
  ) {
    setBaixandoId(o.id);
    setErro(null);
    try {
      await compartilharOuBaixarOrcamento(
        o.id,
        o.cliente_nome ?? o.cliente_razao_social,
        apenasDownload,
      );
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Não foi possível gerar o PDF.',
      );
    } finally {
      setBaixandoId(null);
    }
  }

  async function excluir(id: number) {
    if (!confirm(`Excluir o orçamento #${id}?`)) return;
    setErro(null);
    try {
      await apiClient(`/orcamentos/${id}`, { method: 'DELETE' });
      setLista((prev) => prev.filter((item) => item.id !== id));
      if (abertoId === id) setAbertoId(null);
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Não foi possível excluir.',
      );
    }
  }

  return (
    <div className="space-y-3">
      {erro ? (
        <p className="rounded-control bg-danger-soft px-4 py-3 text-[13px] font-semibold text-danger">
          {erro}
        </p>
      ) : null}

      {lista.map((o) => {
        const aberto = abertoId === o.id;
        const det = detalhes[o.id];
        const baixando = baixandoId === o.id;

        return (
          <article
            key={o.id}
            className="rounded-card border border-line bg-card shadow-card"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-pill bg-accent-soft px-2.5 py-0.5 font-mono text-[12px] font-extrabold text-accent">
                    #{o.id}
                  </span>
                  <h3 className="truncate text-[15px] font-extrabold text-ink">
                    {o.cliente_nome || o.cliente_razao_social || `Cliente #${o.codparc}`}
                  </h3>
                </div>
                <p className="mt-1 text-[12.5px] text-muted">
                  {formatarDataHora(o.created_at)} · {o.total_itens}{' '}
                  {o.total_itens === 1 ? 'item' : 'itens'} ({o.total_pecas} pç)
                  {o.prazo_venda ? ` · ${o.prazo_venda}` : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <strong className="mr-1 text-[16px] font-extrabold text-ink">
                  {formatBRL(o.valor_total)}
                </strong>

                <button
                  type="button"
                  disabled={baixando}
                  onClick={() => void acaoPdf(o, false)}
                  className="inline-flex h-control-row items-center gap-1.5 rounded-control bg-accent px-3 text-[12.5px] font-extrabold text-white transition hover:brightness-95 disabled:opacity-60"
                >
                  <ShareNetwork size={15} weight="bold" />
                  {baixando ? 'Gerando…' : 'Compartilhar'}
                </button>

                <button
                  type="button"
                  disabled={baixando}
                  onClick={() => void acaoPdf(o, true)}
                  className="inline-flex h-control-row items-center gap-1.5 rounded-control border border-line px-3 text-[12.5px] font-bold text-ink-2 transition hover:bg-warm-2 disabled:opacity-60"
                >
                  <DownloadSimple size={15} weight="bold" />
                  PDF
                </button>

                <button
                  type="button"
                  onClick={() => void alternarDetalhe(o.id)}
                  aria-label="Ver detalhes do orçamento"
                  className="inline-flex h-control-row items-center gap-1 rounded-control border border-line px-2.5 text-[12.5px] font-bold text-ink-2 transition hover:bg-warm-2"
                >
                  Itens
                  {aberto ? <CaretUp size={14} /> : <CaretDown size={14} />}
                </button>

                <button
                  type="button"
                  onClick={() => void excluir(o.id)}
                  aria-label="Excluir orçamento"
                  className="inline-flex size-9 items-center justify-center rounded-control border border-line text-muted transition hover:border-danger hover:text-danger"
                >
                  <Trash size={15} />
                </button>
              </div>
            </div>

            {aberto ? (
              <div className="border-t border-line bg-warm-1/50 px-4 py-3.5">
                {carregandoDetalhe === o.id || !det ? (
                  <p className="text-[13px] text-muted">Carregando itens…</p>
                ) : (
                  <div className="space-y-3">
                    <div className="grid gap-2 text-[12.5px] text-ink-2 sm:grid-cols-2 loja:grid-cols-4">
                      <div>
                        <span className="text-muted">Razão social:</span>{' '}
                        <strong className="text-ink">
                          {det.cliente_razao_social || '—'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-muted">Entrega:</span>{' '}
                        <strong className="text-ink">
                          {det.cidade_entrega || '—'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-muted">Transportadora:</span>{' '}
                        <strong className="text-ink">
                          {det.transportadora || '—'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-muted">Frete:</span>{' '}
                        <strong className="text-ink">
                          {det.tipo_frete || '—'}
                          {det.valor_frete > 0
                            ? ` (${formatBRL(det.valor_frete)})`
                            : ''}
                        </strong>
                      </div>
                    </div>

                    {det.observacao ? (
                      <p className="rounded-control border border-line bg-card px-3 py-2 text-[12.5px] text-ink-2">
                        <strong className="text-ink">Obs.:</strong> {det.observacao}
                      </p>
                    ) : null}

                    <div className="overflow-x-auto rounded-control border border-line bg-card">
                      <table className="w-full text-left text-[12.5px]">
                        <thead className="border-b border-line bg-warm-1 text-[11.5px] font-extrabold text-muted">
                          <tr>
                            <th className="px-3 py-2">Cód.</th>
                            <th className="px-3 py-2">Marca</th>
                            <th className="px-3 py-2">Catálogo</th>
                            <th className="px-3 py-2">Descrição</th>
                            <th className="px-3 py-2 text-right">Qtd.</th>
                            <th className="px-3 py-2 text-right">Unit.</th>
                            <th className="px-3 py-2 text-right">Desc.</th>
                            <th className="px-3 py-2 text-right">Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line-soft">
                          {det.itens.map((it) => (
                            <tr key={`${det.id}-${it.seq}`}>
                              <td className="px-3 py-2 font-mono font-bold text-accent">
                                {it.codprod}
                              </td>
                              <td className="px-3 py-2 text-ink-2">
                                {it.marca || '—'}
                              </td>
                              <td className="px-3 py-2 font-mono text-ink-2">
                                {it.codigo_catalogo || '—'}
                              </td>
                              <td className="px-3 py-2">
                                <span className="font-semibold text-ink">
                                  {it.descricao_resumida}
                                </span>
                                {it.descricao_complementar ? (
                                  <span className="block text-[11px] text-muted">
                                    {it.descricao_complementar}
                                  </span>
                                ) : null}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold">
                                {it.quantidade} {it.unidade}
                              </td>
                              <td className="px-3 py-2 text-right text-muted">
                                {formatBRL(it.valor_unitario)}
                              </td>
                              <td className="px-3 py-2 text-right text-success">
                                {it.valor_desconto > 0
                                  ? formatBRL(it.valor_desconto)
                                  : '—'}
                              </td>
                              <td className="px-3 py-2 text-right font-extrabold text-ink">
                                {formatBRL(it.valor_total)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex flex-wrap justify-end gap-4 text-[12.5px] text-muted">
                      <span>
                        Produtos:{' '}
                        <strong className="text-ink">
                          {formatBRL(det.valor_produtos)}
                        </strong>
                      </span>
                      {det.valor_desconto > 0 ? (
                        <span>
                          Desconto:{' '}
                          <strong className="text-success">
                            -{formatBRL(det.valor_desconto)}
                          </strong>
                        </span>
                      ) : null}
                      {det.valor_frete > 0 ? (
                        <span>
                          Frete:{' '}
                          <strong className="text-ink">
                            {formatBRL(det.valor_frete)}
                          </strong>
                        </span>
                      ) : null}
                      <span>
                        Total:{' '}
                        <strong className="text-[14px] text-ink">
                          {formatBRL(det.valor_total)}
                        </strong>
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}

function formatarDataHora(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'short',
  });
}
