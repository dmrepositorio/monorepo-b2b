'use client';

import { useEffect, useState } from 'react';
import { apiClient } from '@/lib/api/client';
import type { OpcaoEntrega } from '@/lib/api/types';
import { Price } from '@/components/ui/Price';
import { cn } from '@/lib/cn';

/**
 * Entrega do pedido, como o ERP decide: só as transportadoras que atendem a
 * cidade do cliente, cada uma com o frete e quem paga, calculados pelo ERP
 * para o total do carrinho. Antes era uma busca livre entre as 610
 * transportadoras, sem saber se atendiam a cidade, e um CIF/FOB escolhido à
 * mão que o ERP recalculava de qualquer jeito.
 */
/**
 * Itens do carrinho no formato de `/carriers/opcoes` (`codprod:qtd[:codvol]`):
 * a API tira peso e medidas do cadastro, para os conectores de pacote
 * (Melhor Envio, SuperFrete) e para fórmulas que usam o peso.
 */
export function itensFrete(
  itens: { codprod: number; quantidade: number; unidade?: string | null; unidades?: unknown }[],
): string {
  return itens
    .filter((i) => i.quantidade > 0)
    .map((i) => `${i.codprod}:${i.quantidade}${i.unidades && i.unidade ? `:${i.unidade}` : ''}`)
    .join(',');
}

export function EtapaTransporte({
  codparc,
  codcid,
  bloqueio,
  exigeEscolha,
  total,
  itens,
  valor,
  onChange,
}: {
  codparc: number | null;
  /** Cidade do endereço de entrega; omitida = a do cadastro do cliente. */
  codcid?: number | null;
  /** Explica por que ainda não dá para escolher (sem cidade/endereço). */
  bloqueio?: string | null;
  /** Endereço salvo: a API exige transportadora, não vale a do cadastro. */
  exigeEscolha?: boolean;
  total: number;
  /** Itens do carrinho (`itensFrete`), para o frete por peso e medidas. */
  itens?: string;
  /** Nula = a do cadastro do cliente, que o ERP preenche sozinho. */
  valor: OpcaoEntrega | null;
  onChange: (opcao: OpcaoEntrega | null) => void;
}) {
  const [opcoes, setOpcoes] = useState<OpcaoEntrega[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  // CIF/FOB e o valor dependem do total: refaz quando o carrinho muda.
  useEffect(() => {
    if (!codparc || bloqueio) return;
    let ativo = true;
    const id = setTimeout(async () => {
      try {
        const cid = codcid ? `&codcid=${codcid}` : '';
        const its = itens ? `&itens=${encodeURIComponent(itens)}` : '';
        const lista = await apiClient<OpcaoEntrega[]>(
          `/carriers/opcoes?codparc=${codparc}&total=${total.toFixed(2)}${cid}${its}`,
        );
        if (!ativo) return;
        setOpcoes(lista);
        setErro(null);
        // A escolhida pode ter mudado de valor ou de CIF/FOB com o total.
        const atual = valor && lista.find((o) => o.codparc === valor.codparc);
        if (atual) onChange(atual);
        else if (!valor) {
          const padrao = lista.find((o) => o.padrao);
          if (padrao) onChange(padrao);
        }
      } catch {
        if (ativo) setErro('Não foi possível carregar as opções de entrega.');
      }
    }, 250);
    return () => {
      ativo = false;
      clearTimeout(id);
    };
    // `valor`/`onChange` ficam fora: escolher uma opção não deve recarregar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codparc, codcid, bloqueio, total, itens]);

  if (bloqueio) {
    return (
      <section className="rounded-card border border-line bg-card p-5 shadow-card opacity-70">
        <h2 className="text-[15px] font-extrabold text-ink">Transportadora</h2>
        <p className="mt-1 text-[13px] text-muted">{bloqueio}</p>
      </section>
    );
  }

  return (
    <section className="rounded-card border border-line bg-card p-5 shadow-card">
      <h2 className="text-[15px] font-extrabold text-ink">Transportadora</h2>
      <p className="mt-1 text-[13px] text-muted">
        Transportadoras que atendem a cidade de entrega, com o frete calculado
        para este pedido. O valor final é confirmado pelo ERP ao enviar.
      </p>

      {erro ? <p className="mt-4 text-[13px] text-danger">{erro}</p> : null}

      {opcoes === null && !erro ? (
        <p className="mt-4 text-[13px] text-muted">Carregando opções…</p>
      ) : null}

      {opcoes !== null && opcoes.length === 0 ? (
        <p className="mt-4 text-[13px] text-muted">
          {exigeEscolha
            ? 'Nenhuma transportadora atende esta cidade. Escolha outro endereço.'
            : 'Nenhuma transportadora cadastrada para a sua cidade. Vale a do seu cadastro.'}
        </p>
      ) : null}

      <ul className="mt-4 grid gap-2">
        {(opcoes ?? []).map((o) => {
          const ativa = valor?.codparc === o.codparc;
          return (
            <li key={o.codparc}>
              <button
                type="button"
                onClick={() => onChange(o)}
                className={cn(
                  'flex w-full items-center justify-between gap-3 rounded-control-lg border px-4 py-3 text-left transition',
                  ativa
                    ? 'border-accent bg-accent-soft'
                    : 'border-line bg-warm-4 hover:border-line-strong',
                )}
              >
                <span className="min-w-0">
                  <span className="block text-[14px] font-bold text-ink">
                    {o.nome}
                    {o.padrao ? (
                      <span className="ml-2 rounded-pill bg-warm-3 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-muted">
                        Do cadastro
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block text-[12.5px] text-muted">
                    {quemPaga(o)}
                    {o.cif_fob === 'F' && o.minimo_cif > 0 ? (
                      <>
                        {' · CIF a partir de '}
                        <Price value={o.minimo_cif} className="text-[12.5px]" />
                      </>
                    ) : null}
                  </span>
                </span>
                <span className="shrink-0 text-[14px] font-bold text-ink">
                  {o.vlrfrete > 0 ? <Price value={o.vlrfrete} /> : 'Sem frete'}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {valor && !exigeEscolha ? (
        <button
          type="button"
          onClick={() => onChange(null)}
          className="mt-3 text-[13px] font-semibold text-accent hover:underline"
        >
          Usar a transportadora do meu cadastro
        </button>
      ) : null}
    </section>
  );
}

/** C = a empresa vendedora paga; F = o cliente paga; S/R = retirada, sem frete. */
export function quemPaga(o: OpcaoEntrega): string {
  if (o.cif_fob === 'C') return 'Frete por nossa conta (CIF)';
  if (o.cif_fob === 'F') return 'Frete por sua conta (FOB)';
  return o.descricao ?? 'Sem frete';
}
