'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { pararAtendimento } from '@/features/auth/actions';
import { useSession } from '@/features/auth/session-provider';
import { ConfirmacaoPedido } from '@/app/(loja)/carrinho/_carrinho/confirmacao';
import { ClientePdv } from './cliente';
import { ProdutosPdv } from './produtos';
import { PedidoPdv, type Enviado } from './pedido';

/**
 * PDV do vendedor: uma tela só. Cliente e produtos à esquerda, o pedido à
 * direita (itens, entrega, pagamento, finalizar). Nada de abrir produto ou
 * passar pelo carrinho.
 */
export function Pdv() {
  const { sessao } = useSession();
  const router = useRouter();
  const [enviado, setEnviado] = useState<Enviado | null>(null);
  const [, iniciar] = useTransition();

  if (!sessao) return null;
  const cliente = sessao.customer;

  return (
    <>
      <div className="grid items-start gap-4 loja:grid-cols-[minmax(0,1fr)_400px]">
        <div className="grid gap-4">
          <ClientePdv codvend={sessao.codvend} codemp={sessao.empresa.codemp} cliente={cliente} />
          <ProdutosPdv codemp={sessao.empresa.codemp} codparc={cliente?.codparc ?? null} />
        </div>
        <div className="loja:sticky loja:top-[96px]">
          <PedidoPdv sessao={sessao} cliente={cliente} onEnviado={setEnviado} />
        </div>
      </div>

      {enviado ? (
        <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-ink/40 px-4 py-10">
          <div className="w-full max-w-[560px]">
            <ConfirmacaoPedido
              pedido={enviado.pedido}
              pix={enviado.pix}
              acoes={
                <>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setEnviado(null)}
                    className="inline-flex h-control items-center rounded-control bg-accent px-5 text-[14px] font-extrabold text-white shadow-accent-sm hover:bg-accent-hover"
                  >
                    Novo pedido p/ este cliente
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      iniciar(async () => {
                        await pararAtendimento();
                        setEnviado(null);
                        router.refresh();
                      })
                    }
                    className="inline-flex h-control items-center rounded-control border border-line px-5 text-[14px] font-bold text-ink-2 hover:bg-warm-2"
                  >
                    Outro cliente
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
