'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { apiClient } from '@/lib/api/client';
import { ApiRequestError } from '@/lib/api/unwrap';
import type { ClienteSessao } from '@/lib/api/types';
import { atenderCliente, pararAtendimento } from '@/features/auth/actions';
import { useSession } from '@/features/auth/session-provider';
import { useCart } from '@/features/cart/cart-provider';
import { levarCarrinhoPara } from '@/features/cart/trocar-cliente';
import { documentoFormatado } from '../../_vendedor/ui';
import { Combo } from './combo';
import { SituacaoCliente } from '../../_vendedor/situacao-cliente';

/**
 * Cliente do pedido. Vazio, lista a carteira; digitando, busca na base toda
 * por código, nome fantasia, razão social, CNPJ/CPF ou cidade. Escolher grava o
 * cliente na sessão: é dele a tabela de preço dos produtos.
 */
export function ClientePdv({
  codvend,
  codemp,
  cliente,
}: {
  codvend: number;
  codemp: number;
  cliente: ClienteSessao | null;
}) {
  const router = useRouter();
  const { invalidarSessaoDetalhe } = useSession();
  const cart = useCart();
  const [lista, setLista] = useState<ClienteSessao[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [trocando, iniciar] = useTransition();
  const busca = useRef<ReturnType<typeof setTimeout> | null>(null);
  const carteira = useRef<ClienteSessao[] | null>(null);

  useEffect(() => () => {
    if (busca.current) clearTimeout(busca.current);
  }, []);

  function buscar(termo: string) {
    if (busca.current) clearTimeout(busca.current);
    const t = termo.trim();
    busca.current = setTimeout(async () => {
      setCarregando(true);
      setErro(null);
      try {
        if (t.length < 2) {
          carteira.current ??= await apiClient<ClienteSessao[]>(`/customers/seller/${codvend}`);
          setLista(carteira.current);
        } else {
          // CNPJ colado com pontuação: a API busca documento por dígitos.
          const q = /^[\d.\-/\s]+$/.test(t) ? t.replace(/\D/g, '') : t;
          setLista(
            await apiClient<ClienteSessao[]>(
              `/customers?search=${encodeURIComponent(q)}&limit=100`,
            ),
          );
        }
      } catch (err) {
        // 404 = nenhum cliente com esse termo.
        if (err instanceof ApiRequestError && err.status === 404) {
          setLista([]);
        } else {
          setLista([]);
          setErro(err instanceof Error ? err.message : 'Não foi possível buscar clientes.');
        }
      } finally {
        setCarregando(false);
      }
    }, 300);
  }

  function escolher(c: ClienteSessao) {
    if (c.codparc === cliente?.codparc) return;
    iniciar(async () => {
      setErro(null);
      const r = await atenderCliente(c.codparc);
      if (!r.ok) {
        setErro(r.motivo);
        return;
      }
      invalidarSessaoDetalhe();
      // Os itens seguem para o novo cliente, com o preço da tabela dele.
      await levarCarrinhoPara(cart, c.codparc, codemp);
      router.refresh();
    });
  }

  function limpar() {
    if (cart.count > 0 && !confirm('Tirar o cliente esvazia o pedido. Continuar?')) return;
    iniciar(async () => {
      cart.clear();
      await pararAtendimento();
      invalidarSessaoDetalhe();
      router.refresh();
    });
  }

  return (
    <section className="rounded-card border border-line bg-card p-4">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-[13px] font-extrabold tracking-[.06em] text-muted">CLIENTE</h2>
        {cliente ? (
          <span className="truncate text-[12px] text-muted">
            <span className="font-mono">#{cliente.codparc}</span> · {documentoFormatado(cliente.cgc_cpf)}
          </span>
        ) : null}
      </div>
      <Combo
        itens={lista}
        chave={(c) => c.codparc}
        texto={(c) => `${c.codparc} ${c.nomeparc ?? ''} ${c.razaosocial ?? ''} ${c.cgc_cpf ?? ''}`}
        filtrarLocal={false}
        onBusca={buscar}
        carregando={carregando || trocando}
        selecionado={cliente ? cliente.nomeparc ?? cliente.razaosocial : null}
        onEscolher={escolher}
        onLimpar={limpar}
        autoFocus={!cliente}
        placeholder="Cliente: código, nome, CNPJ/CPF ou cidade"
        vazio={erro ?? 'Nenhum cliente com esse termo.'}
        render={(c) => (
          <>
            <span className="block truncate text-[14px] font-bold text-ink">
              {c.nomeparc ?? c.razaosocial}
            </span>
            <span className="block truncate text-[12px] text-muted">
              <span className="font-mono">#{c.codparc}</span> · {documentoFormatado(c.cgc_cpf)}
              {c.razaosocial && c.razaosocial !== c.nomeparc ? ` · ${c.razaosocial}` : ''}
            </span>
          </>
        )}
      />
      <SituacaoCliente situacao={cliente?.situacao} />
      {erro ? <p className="mt-2 text-[12.5px] font-semibold text-danger">{erro}</p> : null}
    </section>
  );
}
