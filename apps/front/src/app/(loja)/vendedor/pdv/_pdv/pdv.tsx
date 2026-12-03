'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DownloadSimple, FilePdf, ShareNetwork } from '@phosphor-icons/react';
import { pararAtendimento } from '@/features/auth/actions';
import { useSession, useSessionDetalhe } from '@/features/auth/session-provider';
import { useCart } from '@/features/cart/cart-provider';
import { formatBRL } from '@/lib/api/money';
import type { OrcamentoDetalhe } from '@/lib/api/types';
import { compartilharOuBaixarOrcamento } from '@/lib/orcamento-pdf';
import { ConfirmacaoPedido } from '@/app/(loja)/carrinho/_carrinho/confirmacao';
import { Erro, botaoSecundario } from '../../_vendedor/ui';
import { ClientePdv } from './cliente';
import { ProdutosPdv } from './produtos';
import { PedidoPdv, type Enviado } from './pedido';

/**
 * PDV do vendedor: uma tela só. Cliente e produtos à esquerda, o pedido à
 * direita (itens, entrega, pagamento, finalizar). Nada de abrir produto ou
 * passar pelo carrinho.
 */
export function Pdv() {
  const { sessao, invalidarSessaoDetalhe } = useSession();
  const { detalhe, carregando, erro: erroSessao, recarregar } = useSessionDetalhe(Boolean(sessao));
  const cart = useCart();
  const router = useRouter();
  const [enviado, setEnviado] = useState<Enviado | null>(null);
  const [orcamento, setOrcamento] = useState<OrcamentoDetalhe | null>(null);
  const [baixandoPdf, setBaixandoPdf] = useState(false);
  const [trocandoCliente, setTrocandoCliente] = useState(false);
  const [encerrandoAtendimento, setEncerrandoAtendimento] = useState(false);
  const [erroOutroCliente, setErroOutroCliente] = useState<string | null>(null);
  const [, iniciar] = useTransition();

  if (!sessao) return null;
  if (!detalhe) {
    if (erroSessao) {
      return (
        <div className="grid gap-3 rounded-card border border-line bg-card p-5">
          <Erro>{erroSessao}</Erro>
          <div>
            <button type="button" onClick={recarregar} className={botaoSecundario}>
              Tentar novamente
            </button>
          </div>
        </div>
      );
    }
    return (
      <section className="rounded-card border border-line bg-card p-6 text-[13.5px] text-muted">
        Carregando dados do atendimento…
      </section>
    );
  }
  const cliente = detalhe.customer;
  const atualizandoSessao = carregando || trocandoCliente || encerrandoAtendimento;

  async function acaoPdf(apenasDownload: boolean) {
    if (!orcamento) return;
    setBaixandoPdf(true);
    try {
      await compartilharOuBaixarOrcamento(
        orcamento.id,
        orcamento.cliente_nome,
        apenasDownload,
      );
    } finally {
      setBaixandoPdf(false);
    }
  }

  return (
    <>
      {atualizandoSessao ? (
        <p
          role="status"
          aria-live="polite"
          className="mb-3 text-[12px] font-medium text-muted"
        >
          Atualizando dados do atendimento…
        </p>
      ) : null}
      <div className="grid items-start gap-4 loja:grid-cols-[minmax(0,1fr)_400px]">
        <div className="grid gap-4">
          <ClientePdv
            codvend={detalhe.codvend}
            codemp={detalhe.empresa.codemp}
            cliente={cliente}
            onTrocandoChange={setTrocandoCliente}
          />
          <ProdutosPdv codemp={detalhe.empresa.codemp} codparc={cliente?.codparc ?? null} />
        </div>
        <div className="loja:sticky loja:top-[96px]">
          <PedidoPdv
            sessao={detalhe}
            cliente={cliente}
            carregando={atualizandoSessao}
            onEnviado={setEnviado}
            onOrcamento={setOrcamento}
          />
        </div>
      </div>

      {orcamento ? (
        <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-ink/40 px-4 py-10">
          <div className="w-full max-w-[520px] rounded-card border border-line bg-card p-6 shadow-xl">
            <div className="flex items-start gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
                <FilePdf size={24} weight="bold" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-[18px] font-extrabold text-ink">
                  Orçamento #{orcamento.id} salvo
                </h2>
                <p className="mt-0.5 text-[13.5px] text-muted">
                  {orcamento.cliente_nome ?? `Cliente #${orcamento.codparc}`} ·{' '}
                  {orcamento.total_itens}{' '}
                  {orcamento.total_itens === 1 ? 'item' : 'itens'} ·{' '}
                  <strong className="text-ink">
                    {formatBRL(orcamento.valor_total)}
                  </strong>
                </p>
              </div>
            </div>

            <p className="mt-4 rounded-control bg-warm-1 px-3.5 py-2.5 text-[12.5px] text-ink-2">
              O orçamento ficou salvo e pode ser consultado ou baixado novamente a
              qualquer momento na aba <strong>Orçamentos</strong>. Os itens continuam
              montados caso queira enviar o pedido agora.
            </p>

            <div className="mt-5 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={baixandoPdf}
                onClick={() => void acaoPdf(false)}
                className="inline-flex h-control items-center gap-1.5 rounded-control bg-accent px-4 text-[13.5px] font-extrabold text-white shadow-accent-sm transition hover:brightness-95 disabled:opacity-60"
              >
                <ShareNetwork size={16} weight="bold" />
                {baixandoPdf ? 'Gerando…' : 'Compartilhar'}
              </button>
              <button
                type="button"
                disabled={baixandoPdf}
                onClick={() => void acaoPdf(true)}
                className="inline-flex h-control items-center gap-1.5 rounded-control border border-line px-4 text-[13.5px] font-bold text-ink-2 transition hover:bg-warm-2 disabled:opacity-60"
              >
                <DownloadSimple size={16} weight="bold" />
                Baixar PDF
              </button>
              <Link
                href="/vendedor/orcamentos"
                className="inline-flex h-control items-center rounded-control border border-line px-4 text-[13.5px] font-bold text-accent transition hover:bg-accent-soft"
              >
                Ver orçamentos
              </Link>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
              <button
                type="button"
                onClick={() => {
                  cart.clear();
                  setOrcamento(null);
                }}
                className="text-[13px] font-bold text-muted hover:text-danger"
              >
                Limpar carrinho
              </button>
              <button
                type="button"
                onClick={() => setOrcamento(null)}
                className="inline-flex h-control items-center rounded-control bg-warm-2 px-4 text-[13.5px] font-bold text-ink hover:bg-warm-3"
              >
                Continuar no pedido
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {enviado ? (
        <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-ink/40 px-4 py-10">
          <div className="w-full max-w-[560px]">
            {erroOutroCliente ? (
              <div className="mb-3">
                <Erro>{erroOutroCliente}</Erro>
              </div>
            ) : null}
            <ConfirmacaoPedido
              pedido={enviado.pedido}
              pix={enviado.pix}
              acoes={
                <>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => {
                      setErroOutroCliente(null);
                      setEnviado(null);
                    }}
                    className="inline-flex h-control items-center rounded-control bg-accent px-5 text-[14px] font-extrabold text-white shadow-accent-sm hover:bg-accent-hover"
                  >
                    Novo pedido p/ este cliente
                  </button>
                  <button
                    type="button"
                    disabled={encerrandoAtendimento}
                    onClick={() => {
                      if (encerrandoAtendimento) return;
                      setErroOutroCliente(null);
                      setEncerrandoAtendimento(true);
                      iniciar(async () => {
                        try {
                          await pararAtendimento();
                          invalidarSessaoDetalhe();
                          setEnviado(null);
                          router.refresh();
                        } catch (err) {
                          setErroOutroCliente(
                            err instanceof Error && err.message
                              ? err.message
                              : 'Não foi possível encerrar o atendimento.',
                          );
                        } finally {
                          setEncerrandoAtendimento(false);
                        }
                      });
                    }}
                    className="inline-flex h-control items-center rounded-control border border-line px-5 text-[14px] font-bold text-ink-2 hover:bg-warm-2 disabled:opacity-60"
                  >
                    {encerrandoAtendimento ? 'Trocando…' : 'Outro cliente'}
                  </button>
                  <Link
                    href={`/pedidos/${enviado.pedido.nunota}`}
                    className="inline-flex h-control items-center px-3 text-[14px] font-bold text-accent"
                  >
                    Ver pedido
                  </Link>
                </>
              }
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
