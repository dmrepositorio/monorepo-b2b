'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Storefront, X } from '@phosphor-icons/react';
import { atenderCliente, pararAtendimento } from '@/features/auth/actions';
import { useSession, useSessionDetalhe } from '@/features/auth/session-provider';
import { useCart } from '@/features/cart/cart-provider';
import { levarCarrinhoPara } from '@/features/cart/trocar-cliente';
import { botaoPrimario, botaoSecundario } from './ui';
import { SituacaoCliente } from './situacao-cliente';

/**
 * Faixa "Atendendo": mostra o cliente da vez. Trocar de cliente reprecifica a
 * loja inteira e o carrinho (preço sai da tabela dele), igual ao app ao
 * trocar o cliente do rascunho.
 */
export function FaixaAtendimento() {
  const { sessao, invalidarSessaoDetalhe } = useSession();
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const cart = useCart();
  const pathname = usePathname();
  const cliente = sessao?.customer ?? null;
  const visivel = !pathname.startsWith('/vendedor/pdv');
  const { detalhe, erro: erroDetalhe, recarregar } = useSessionDetalhe(visivel && Boolean(cliente));

  // O PDV tem o próprio campo de cliente.
  if (!visivel) return null;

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

  const clienteDetalhe = detalhe?.customer ?? null;

  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-accent-soft px-4 py-3 text-[13.5px]">
      <div className="flex min-w-0 items-center gap-2 text-ink-2">
        <Storefront size={18} className="shrink-0 text-accent" />
        <div className="min-w-0">
          <span className="block truncate">
            Atendendo <strong className="text-ink">{cliente.nomeparc}</strong>
            {clienteDetalhe?.codparc != null ? (
              <>
                {' '}
                <span className="font-mono text-muted">#{clienteDetalhe.codparc}</span>
              </>
            ) : null}
          </span>
          {erroDetalhe ? (
            <p className="mt-1 text-[12px] font-semibold text-danger">
              {erroDetalhe}{' '}
              <button type="button" onClick={recarregar} className="underline">
                Tentar novamente
              </button>
            </p>
          ) : (
            <SituacaoCliente situacao={clienteDetalhe?.situacao} />
          )}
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
              if (
                cart.count > 0 &&
                !confirm(
                  `O carrinho tem ${cart.count} ${cart.count === 1 ? 'item' : 'itens'} e será esvaziado ao encerrar o atendimento. Continuar?`,
                )
              ) {
                return;
              }
              cart.clear();
              await pararAtendimento();
              invalidarSessaoDetalhe();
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
  const { sessao, carregarSessaoDetalhe, invalidarSessaoDetalhe } = useSession();
  const cart = useCart();
  const [pendente, iniciar] = useTransition();
  const [erro, setErro] = useState<string | null>(null);

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={pendente}
        className={className}
        onClick={() =>
          iniciar(async () => {
            setErro(null);
            let detalhe = null;
            if (sessao) {
              try {
                detalhe = await carregarSessaoDetalhe();
              } catch (err) {
                setErro(
                  err instanceof Error && err.message
                    ? err.message
                    : 'Não foi possível carregar os dados da sessão.',
                );
                return;
              }
            }
            if (detalhe?.customer?.codparc === codparc) {
              if (destino) router.push(destino);
              return;
            }
            const r = await atenderCliente(codparc);
            if (!r.ok) {
              setErro(r.motivo);
              return;
            }
            invalidarSessaoDetalhe();
            // Os itens seguem para o novo cliente, com o preço dele.
            if (detalhe) await levarCarrinhoPara(cart, codparc, detalhe.empresa.codemp);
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
