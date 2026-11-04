'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Storefront, X } from '@phosphor-icons/react';
import { atenderCliente, pararAtendimento } from '@/features/auth/actions';
import { useSession } from '@/features/auth/session-provider';
import { useCart } from '@/features/cart/cart-provider';
import { botaoPrimario, botaoSecundario } from './ui';
import { SituacaoCliente } from './situacao-cliente';

/**
 * Faixa "Atendendo": mostra o cliente da vez. Trocar de cliente reprecifica a
 * loja inteira (preço sai da tabela dele), igual ao app ao trocar o cliente
 * do rascunho.
 */
export function FaixaAtendimento() {
  const { sessao } = useSession();
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const cart = useCart();
  const pathname = usePathname();
  const cliente = sessao?.customer;

  // O PDV tem o próprio campo de cliente.
  if (pathname.startsWith('/vendedor/pdv')) return null;

  if (!cliente) {
    return (
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-control border border-warn-line bg-warn-bg px-4 py-3 text-[13.5px] text-ink-2">
        <span>
          <strong className="text-ink">Nenhum cliente em atendimento.</strong> Escolha um
          cliente para ver o preço dele e montar o pedido.
        </span>
        <Link href="/vendedor/pdv" className={botaoPrimario}>
          Escolher cliente
        </Link>
      </div>
    );
  }

  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-accent-soft px-4 py-3 text-[13.5px]">
      <div className="flex min-w-0 items-center gap-2 text-ink-2">
        <Storefront size={18} className="shrink-0 text-accent" />
        <div className="min-w-0">
          <span className="block truncate">
            Atendendo <strong className="text-ink">{cliente.nomeparc}</strong>{' '}
            <span className="font-mono text-muted">#{cliente.codparc}</span>
          </span>
          <SituacaoCliente situacao={cliente.situacao} />
        </div>
      </div>
      <span className="flex gap-2">
        <Link href="/vendedor/clientes" className={botaoSecundario}>
          Trocar
        </Link>
        <button
          type="button"
          disabled={pendente}
          className={botaoSecundario}
          onClick={() =>
            iniciar(async () => {
              if (!confirmarTroca(cart.count)) return;
              cart.clear();
              await pararAtendimento();
              router.refresh();
            })
          }
        >
          <X size={14} /> Encerrar
        </button>
      </span>
    </div>
  );
}

/** Botão "Atender": põe o cliente na sessão e segue para o destino. */
export function BotaoAtender({
  codparc,
  destino,
  children = 'Atender',
  className = botaoPrimario,
}: {
  codparc: number;
  destino?: string;
  children?: React.ReactNode;
  className?: string;
}) {
  const router = useRouter();
  const { sessao } = useSession();
  const cart = useCart();
  const [pendente, iniciar] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  const mesmoCliente = sessao?.customer?.codparc === codparc;

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={pendente}
        className={className}
        onClick={() =>
          iniciar(async () => {
            setErro(null);
            if (mesmoCliente) {
              if (destino) router.push(destino);
              return;
            }
            if (!confirmarTroca(cart.count)) return;
            const r = await atenderCliente(codparc);
            if (!r.ok) {
              setErro(r.motivo);
              return;
            }
            cart.clear();
            if (destino) router.push(destino);
            router.refresh();
          })
        }
      >
        {pendente ? 'Abrindo…' : children}
      </button>
      {erro ? <span className="text-[12px] font-semibold text-danger">{erro}</span> : null}
    </span>
  );
}

/**
 * O carrinho é de um cliente só: preço e rascunho no ERP (uuid) são dele.
 * Trocar de cliente esvazia, avisando antes quando há itens.
 */
function confirmarTroca(itens: number): boolean {
  if (itens === 0) return true;
  return confirm(
    `O carrinho tem ${itens} ${itens === 1 ? 'item' : 'itens'} do cliente atual e será esvaziado. Continuar?`,
  );
}
