'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowClockwise } from '@phosphor-icons/react';
import { apiClient } from '@/lib/api/client';
import { ApiRequestError } from '@/lib/api/unwrap';
import { quantidadeValida } from '@/lib/api/qty';
import type {
  CobrancaPix,
  Negociacao,
  Pedido,
  OpcaoEntrega,
  UsuarioSessao,
} from '@/lib/api/types';
import { useCart } from '@/features/cart/cart-provider';
import { ehVendedor } from '@/features/auth/vendedor';
import { StepperCheckout, type EtapaCheckout } from './stepper';
import { EtapaItens } from './itens';
import { EtapaTransporte } from './transporte';
import { EtapaPagamento } from './pagamento';
import { ResumoPedido } from './resumo';
import { ConfirmacaoPedido } from './confirmacao';

export function Checkout({ sessao }: { sessao: UsuarioSessao }) {
  const cart = useCart();
  const [etapa, setEtapa] = useState<EtapaCheckout>('itens');
  const [entrega, setEntrega] = useState<OpcaoEntrega | null>(null);
  const [transpEnviada, setTranspEnviada] = useState<number | null>(null);
  const [codtipvenda, setCodtipvenda] = useState<number | null>(null);
  const [negociacoes, setNegociacoes] = useState<Negociacao[]>([]);
  const [erroNegociacoes, setErroNegociacoes] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [nunota, setNunota] = useState<number | null>(null);
  const [revisaoEnviada, setRevisaoEnviada] = useState<number | null>(null);
  const [codtipvendaEnviado, setCodtipvendaEnviado] = useState<number | null>(
    null,
  );
  const [seqPorProd, setSeqPorProd] = useState<Record<number, number>>({});
  const [confirmado, setConfirmado] = useState<Pedido | null>(null);
  const [pix, setPix] = useState<CobrancaPix | null>(null);

  const filial =
    sessao.empresa.nomefantasia ?? sessao.empresa.razaosocial ?? null;
  const codparc = sessao.customer?.codparc ?? null;
  // Vendedor envia pelo cliente em atendimento, com a TOP de vendedor.
  const vendedor = ehVendedor(sessao);

  const carregarNegociacoes = useCallback(async () => {
    setErroNegociacoes(null);
    try {
      const lista = await apiClient<Negociacao[]>(
        `/negotiations?seller_id=${sessao.codvend}`,
      );
      setNegociacoes(lista);
      setCodtipvenda((atual) => atual ?? lista[0]?.codtipvenda ?? null);
    } catch (err) {
      setErroNegociacoes(mensagemDe(err));
    }
  }, [sessao.codvend]);

  useEffect(() => {
    void carregarNegociacoes();
  }, [carregarNegociacoes]);

  async function atualizar() {
    setErro(null);
    await carregarNegociacoes();
    if (nunota) {
      try {
        const pedido = await apiClient<Pedido>(`/orders/${nunota}`);
        if (pedido.avisos?.length) setAvisos(pedido.avisos);
      } catch (err) {
        setErro(mensagemDe(err));
      }
    }
  }

  function lembrarRascunho(
    pedido: Pedido,
    revisao: number,
    pagamento: number,
    transp: number | null,
  ) {
    setNunota(pedido.nunota);
    setRevisaoEnviada(revisao);
    setCodtipvendaEnviado(pagamento);
    setTranspEnviada(transp);
    const map: Record<number, number> = {};
    for (const it of pedido.itens ?? []) map[it.codprod] = it.sequencia;
    setSeqPorProd(map);
    if (pedido.avisos?.length) setAvisos(pedido.avisos);
  }

  async function onQty(codprod: number, quantidade: number) {
    cart.setQty(codprod, quantidade);
    const seq = seqPorProd[codprod];
    if (!nunota || seq == null) return;
    try {
      await apiClient(`/orders/${nunota}/itens`, {
        method: 'PATCH',
        body: { sequencia: seq, quantidade },
      });
      setRevisaoEnviada(cart.revisao + 1);
    } catch {
      // Falhou o PATCH: o POST com revisão maior no envio refaz o rascunho.
    }
  }

  async function onRemove(codprod: number) {
    const seq = seqPorProd[codprod];
    cart.remove(codprod);
    if (!nunota || seq == null) return;
    try {
      await apiClient(`/orders/${nunota}/itens/${seq}`, { method: 'DELETE' });
      setRevisaoEnviada(cart.revisao + 1);
      setSeqPorProd((prev) => {
        const next = { ...prev };
        delete next[codprod];
        return next;
      });
    } catch {
      // Mesma saída do PATCH: o reenvio com revisão maior reconstrói.
    }
  }

  function avancar() {
    setErro(null);
    if (etapa === 'itens') {
      if (cart.itens.length === 0) {
        setErro('Inclua ao menos um item para avançar.');
        return;
      }
      setEtapa('transporte');
      return;
    }
    if (etapa === 'transporte') {
      setEtapa('pagamento');
      return;
    }
    void enviar();
  }

  async function enviar() {
    if (!codparc) {
      setErro(
        vendedor
          ? 'Escolha o cliente antes de enviar o pedido.'
          : 'Sua sessão não tem cliente vinculado. Entre de novo.',
      );
      return;
    }
    if (!codtipvenda) {
      setErro('Escolha a condição de pagamento.');
      return;
    }
    const invalido = cart.itens.find(
      (it) => !quantidadeValida(it.quantidade, it.agrupamento_minimo),
    );
    if (invalido) {
      setErro(
        `A quantidade de ${invalido.descrprod ?? invalido.codprod} precisa ser múltiplo de ${invalido.agrupamento_minimo}. Fora disso o ERP recusa o pedido inteiro.`,
      );
      return;
    }

    setEnviando(true);
    setErro(null);
    setAvisos([]);

    try {
      let pedido: Pedido;

      // Mesma revisão + mesmo frete/pagamento = reenvio de rede
      // (duplicado:true) ou só falta confirmar. Revisão maior refaz o
      // rascunho. Cabeçalho (tipfrete/codtipvenda) não tem PATCH — se
      // mudou depois do rascunho, mandamos revisão > da última, porque o
      // provider só incrementa revisão em add/remove/setQty.
      const codparctransp = entrega?.codparc ?? null;
      const headerMudou =
        codtipvenda !== codtipvendaEnviado ||
        codparctransp !== transpEnviada;
      const precisaGravar =
        nunota == null || revisaoEnviada !== cart.revisao || headerMudou;

      if (precisaGravar) {
        let revisao = cart.revisao;
        if (revisaoEnviada != null && revisao <= revisaoEnviada) {
          revisao = revisaoEnviada + 1;
        }
        pedido = await apiClient<Pedido>('/orders', {
          method: 'POST',
          body: {
            uuid: cart.uuid,
            revisao,
            origem: vendedor ? 'vendedor' : 'empresa',
            codparc,
            codvend: sessao.codvend,
            codemp: sessao.empresa.codemp,
            codtipvenda,
            // O ERP decide CIF/FOB pela transportadora e o total; o valor
            // vai só como estimativa — a API grava o frete calculado.
            tipfrete: 'S',
            codparctransp: codparctransp ?? undefined,
            vlrfrete: entrega?.vlrfrete || undefined,
            itens: cart.itens.map((i) => ({
              codprod: i.codprod,
              quantidade: i.quantidade,
            })),
          },
        });
        lembrarRascunho(pedido, revisao, codtipvenda, codparctransp);
      } else {
        pedido = await apiClient<Pedido>(`/orders/${nunota}`);
      }

      // Negociação Pix: o ERP só confirma pedido que já tem cobrança gerada.
      const ehPix = negociacoes.find((n) => n.codtipvenda === codtipvenda)?.pix;
      const cobranca = ehPix
        ? await apiClient<CobrancaPix>(`/orders/${pedido.nunota}/pix`, {
            method: 'POST',
          })
        : null;

      const enviado = await apiClient<Pedido>(
        `/orders/${pedido.nunota}/confirmar`,
        { method: 'POST' },
      );
      const final: Pedido = {
        ...enviado,
        avisos: enviado.avisos ?? pedido.avisos,
        duplicado: pedido.duplicado,
        bloqueado: enviado.bloqueado ?? pedido.bloqueado,
      };
      cart.clear();
      setPix(enviado.pix ?? cobranca);
      setConfirmado(final);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409) {
        setErro(
          'Este pedido já está sendo enviado. Aguarde uns segundos e tente de novo.',
        );
      } else {
        setErro(mensagemDe(err));
      }
    } finally {
      setEnviando(false);
    }
  }

  if (confirmado) {
    return (
      <main className="container-b2b py-10">
        <ConfirmacaoPedido pedido={confirmado} pix={pix} />
      </main>
    );
  }

  const titulo = nunota
    ? `Pedido ${nunota} (${cart.count})`
    : `Pedido (${cart.hydrated ? cart.count : 0})`;

  const labelAvancar =
    etapa === 'pagamento' ? 'Enviar pedido' : 'Avançar';

  const bloquearEnvio =
    !codparc || (etapa === 'pagamento' && !codtipvenda);

  return (
    <main className="container-b2b py-8 loja:py-10">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[24px] font-extrabold text-ink">{titulo}</h1>
        <button
          type="button"
          onClick={() => void atualizar()}
          aria-label="Atualizar"
          className="flex size-10 items-center justify-center rounded-control border border-line bg-card text-ink-2 transition hover:bg-warm-2"
        >
          <ArrowClockwise size={18} weight="bold" />
        </button>
      </header>

      {vendedor ? (
        <p className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-accent-soft px-4 py-3 text-[13.5px] text-ink-2">
          {sessao.customer ? (
            <span>
              Pedido para <strong className="text-ink">{sessao.customer.nomeparc}</strong>{' '}
              <span className="font-mono text-muted">#{sessao.customer.codparc}</span>
            </span>
          ) : (
            <strong className="text-ink">Nenhum cliente em atendimento.</strong>
          )}
          <Link href="/vendedor/clientes" className="font-bold text-accent">
            {sessao.customer ? 'Trocar cliente' : 'Escolher cliente'}
          </Link>
        </p>
      ) : null}

      <div className="mb-6">
        <StepperCheckout
          etapa={etapa}
          onIr={(prox) => {
            if (cart.itens.length === 0 && prox !== 'itens') {
              setErro('Inclua ao menos um item para avançar.');
              return;
            }
            setErro(null);
            setEtapa(prox);
          }}
        />
      </div>

      {erro ? (
        <p className="mb-4 rounded-control bg-danger-soft px-4 py-3 text-[13.5px] font-semibold text-danger">
          {erro}
        </p>
      ) : null}

      {avisos.length > 0 ? (
        <ul className="mb-4 space-y-1 rounded-control border border-warn-line bg-warn-bg px-4 py-3 text-[13.5px] text-ink-2">
          {/* Recados do ERP (crédito retido etc.) — não são erro de envio. */}
          {avisos.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      ) : null}

      <div className="grid items-start gap-6 loja:grid-cols-[1fr_360px]">
        <div>
          {etapa === 'itens' ? (
            <EtapaItens
              itens={cart.itens}
              filial={filial}
              onQty={(codprod, qty) => void onQty(codprod, qty)}
              onRemove={(codprod) => void onRemove(codprod)}
            />
          ) : null}
          {etapa === 'transporte' ? (
            <EtapaTransporte
              codparc={codparc}
              total={cart.subtotal}
              valor={entrega}
              onChange={setEntrega}
            />
          ) : null}
          {etapa === 'pagamento' ? (
            <EtapaPagamento
              negociacoes={negociacoes}
              valor={codtipvenda}
              onChange={setCodtipvenda}
              erro={erroNegociacoes}
            />
          ) : null}
        </div>

        <ResumoPedido
          subtotal={cart.subtotal}
          entrega={entrega}
          disabled={bloquearEnvio}
          loading={enviando}
          label={labelAvancar}
          onAvancar={avancar}
        />
      </div>
    </main>
  );
}

function mensagemDe(err: unknown): string {
  if (err instanceof ApiRequestError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Não foi possível concluir. Tente de novo.';
}
