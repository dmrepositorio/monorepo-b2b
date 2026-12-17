import type { Metadata } from 'next';
import Link from 'next/link';
import { Receipt } from '@phosphor-icons/react/dist/ssr';
import { redirect } from 'next/navigation';
import { requireSession } from '@/features/auth/session';
import { ehVendedor } from '@/features/auth/vendedor';
import { apiServer } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import { formatBRL } from '@/lib/api/money';
import type { NotasCliente, TitulosCliente } from '@/lib/api/types';
import { EmptyState } from '@/components/ui/EmptyState';
import { BaixarPdf, CopiarLinha } from './_financeiro/acoes';

export const metadata: Metadata = {
  title: 'Financeiro',
  description: 'Títulos em aberto e notas fiscais.',
};

type Busca = { aba?: string; pagina?: string; cliente?: string };

/**
 * Títulos em aberto e notas fiscais. A empresa vê os dela; o vendedor chega
 * pela ficha do cliente (`?cliente=`) e a API confere a carteira.
 */
export default async function FinanceiroPage({ searchParams }: { searchParams: Promise<Busca> }) {
  const sessao = await requireSession();
  const busca = await searchParams;
  const vendedor = ehVendedor(sessao);
  const codparc = vendedor ? Number(busca.cliente) || null : sessao.customer?.codparc ?? null;
  const aba = busca.aba === 'notas' ? 'notas' : 'titulos';
  const pagina = Math.max(0, Math.trunc(Number(busca.pagina) || 0));

  if (!codparc) {
    return (
      <main className="container-b2b py-10">
        <h1 className="mb-6 text-[24px] font-extrabold text-ink">Financeiro</h1>
        <EmptyState
          title={vendedor ? 'Escolha um cliente' : 'Cliente não vinculado'}
          description={
            vendedor
              ? 'Abra o financeiro pela ficha do cliente, em Clientes.'
              : 'Esta sessão não tem parceiro. Entre de novo com o CNPJ da empresa.'
          }
          icon={<Receipt size={36} />}
          action={
            vendedor ? (
              <Link href="/vendedor/clientes" className={botaoAcao}>
                Ver clientes
              </Link>
            ) : undefined
          }
        />
      </main>
    );
  }

  const base = (q: Record<string, string>) => {
    const qs = new URLSearchParams(q);
    if (vendedor) qs.set('cliente', String(codparc));
    return `/financeiro?${qs}`;
  };

  let titulos: TitulosCliente | null = null;
  let notas: NotasCliente | null = null;
  let erro: string | null = null;
  try {
    if (aba === 'titulos') titulos = await apiServer<TitulosCliente>(`/customers/${codparc}/titulos`);
    else notas = await apiServer<NotasCliente>(`/customers/${codparc}/notas?pagina=${pagina}`);
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 401) redirect('/sair');
    erro = err instanceof Error ? err.message : 'Não foi possível ler o financeiro.';
  }

  return (
    <main className="container-b2b py-8 loja:py-10">
      <header className="mb-5">
        <p className="font-mono text-[11px] font-semibold tracking-[.22em] text-accent">
          {vendedor ? `CLIENTE #${codparc}` : 'MINHA EMPRESA'}
        </p>
        <h1 className="mt-1.5 text-[26px] font-extrabold tracking-[-.01em] text-ink">Financeiro</h1>
        {vendedor ? (
          <Link
            href={`/vendedor/clientes/${codparc}`}
            className="mt-1 inline-block text-[13px] font-bold text-muted hover:text-ink"
          >
            ← Ficha do cliente
          </Link>
        ) : null}
      </header>

      <div className="mb-4 flex gap-2">
        <Filtro href={base({})} ativo={aba === 'titulos'}>
          Títulos em aberto
        </Filtro>
        <Filtro href={base({ aba: 'notas' })} ativo={aba === 'notas'}>
          Notas fiscais
        </Filtro>
      </div>

      {erro ? (
        <p className="rounded-control bg-danger-soft px-4 py-3 text-[13.5px] font-semibold text-danger">
          {erro}
        </p>
      ) : titulos ? (
        <Titulos dados={titulos} codparc={codparc} />
      ) : notas ? (
        <Notas
          dados={notas}
          codparc={codparc}
          anterior={notas.pagina > 0 ? base({ aba: 'notas', pagina: String(notas.pagina - 1) }) : null}
          proxima={notas.tem_mais ? base({ aba: 'notas', pagina: String(notas.pagina + 1) }) : null}
        />
      ) : null}
    </main>
  );
}

function Titulos({ dados, codparc }: { dados: TitulosCliente; codparc: number }) {
  if (dados.quantidade === 0) {
    return (
      <EmptyState
        title="Nenhum título em aberto"
        description="Não há valores a pagar neste momento."
        icon={<Receipt size={36} />}
      />
    );
  }
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2.5">
        <Resumo rotulo="Títulos" valor={String(dados.quantidade)} />
        <Resumo rotulo="Em aberto" valor={formatBRL(dados.total_aberto)} />
        <Resumo rotulo="Vencido" valor={formatBRL(dados.total_vencido)} alerta={dados.total_vencido > 0} />
      </div>
      <div className="overflow-x-auto rounded-card border border-line bg-card">
        <table className="w-full min-w-[720px] text-[13px]">
          <thead className="bg-warm-1 text-left text-[11.5px] font-bold uppercase tracking-[.06em] text-muted">
            <tr>
              <th className="px-4 py-3">Vencimento</th>
              <th className="px-4 py-3">Nota / parcela</th>
              <th className="px-4 py-3 text-right">Valor</th>
              <th className="px-4 py-3">Situação</th>
              <th className="px-4 py-3 text-right">Boleto</th>
            </tr>
          </thead>
          <tbody>
            {dados.titulos.map((t) => (
              <tr key={t.codigo} className="border-t border-line-soft align-top hover:bg-warm-4">
                <td className="px-4 py-3 font-semibold text-ink">{dataBr(t.vencimento)}</td>
                <td className="px-4 py-3 text-ink-2">
                  {t.numero_nota ?? '—'}
                  {t.parcela ? ` / ${t.parcela}` : ''}
                </td>
                <td className="px-4 py-3 text-right font-bold text-ink">{formatBRL(t.valor)}</td>
                <td className="px-4 py-3">
                  {t.vencido ? (
                    <span className="rounded-pill bg-danger-soft px-2.5 py-1 text-[11.5px] font-bold text-danger">
                      Vencido há {t.dias_atraso} {t.dias_atraso === 1 ? 'dia' : 'dias'}
                    </span>
                  ) : (
                    <span className="rounded-pill bg-warm-2 px-2.5 py-1 text-[11.5px] font-bold text-ink-2">
                      A vencer
                    </span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap justify-end gap-2">
                    {t.linha_digitavel ? <CopiarLinha linha={t.linha_digitavel} /> : null}
                    {t.boleto ? (
                      <BaixarPdf
                        caminho={`/customers/${codparc}/titulos/${t.codigo}/boleto`}
                        nome={`boleto-${t.codigo}.pdf`}
                        rotulo="PDF"
                        erroPadrao="Não foi possível baixar o boleto."
                      />
                    ) : null}
                    {!t.linha_digitavel && !t.boleto ? <span className="text-muted">—</span> : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Notas({
  dados,
  codparc,
  anterior,
  proxima,
}: {
  dados: NotasCliente;
  codparc: number;
  anterior: string | null;
  proxima: string | null;
}) {
  if (dados.notas.length === 0) {
    return (
      <EmptyState
        title="Nenhuma nota fiscal"
        description="As NF-e emitidas para a empresa aparecem aqui."
        icon={<Receipt size={36} />}
      />
    );
  }
  return (
    <>
      <div className="overflow-x-auto rounded-card border border-line bg-card">
        <table className="w-full min-w-[720px] text-[13px]">
          <thead className="bg-warm-1 text-left text-[11.5px] font-bold uppercase tracking-[.06em] text-muted">
            <tr>
              <th className="px-4 py-3">Emissão</th>
              <th className="px-4 py-3">Número / série</th>
              <th className="px-4 py-3">Operação</th>
              <th className="px-4 py-3 text-right">Valor</th>
              <th className="px-4 py-3 text-right">DANFE</th>
            </tr>
          </thead>
          <tbody>
            {dados.notas.map((n) => (
              <tr key={n.codigo} className="border-t border-line-soft align-top hover:bg-warm-4">
                <td className="px-4 py-3 font-semibold text-ink">{dataBr(n.emissao)}</td>
                <td className="px-4 py-3 text-ink-2">
                  {n.numero ?? '—'}
                  {n.serie ? ` / ${n.serie}` : ''}
                </td>
                <td className="px-4 py-3 text-ink-2">{n.operacao ?? '—'}</td>
                <td className="px-4 py-3 text-right font-bold text-ink">{formatBRL(n.valor)}</td>
                <td className="px-4 py-3 text-right">
                  {n.danfe ? (
                    <BaixarPdf
                      caminho={`/customers/${codparc}/notas/${n.codigo}/danfe`}
                      nome={`DANFE-${n.numero ?? n.codigo}.pdf`}
                      rotulo="Baixar"
                      erroPadrao="Não foi possível baixar o DANFE."
                    />
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {anterior || proxima ? (
        <div className="mt-4 flex justify-between">
          {anterior ? <Filtro href={anterior} ativo={false}>← Mais recentes</Filtro> : <span />}
          {proxima ? <Filtro href={proxima} ativo={false}>Mais antigas →</Filtro> : null}
        </div>
      ) : null}
    </>
  );
}

const botaoAcao =
  'inline-flex h-control-sm items-center rounded-control bg-accent px-4 text-[13px] font-extrabold text-white shadow-accent-sm hover:brightness-95';

/** `AAAA-MM-DD` sem passar por `Date`: a string não tem fuso. */
function dataBr(iso: string | null): string {
  if (!iso) return '—';
  const [ano, mes, dia] = iso.slice(0, 10).split('-');
  return dia && mes && ano ? `${dia}/${mes}/${ano}` : iso;
}

function Resumo({ rotulo, valor, alerta }: { rotulo: string; valor: string; alerta?: boolean }) {
  return (
    <span className="inline-flex items-baseline gap-2 rounded-pill border border-line-strong bg-card px-3.5 py-2 text-[12.5px] text-muted">
      {rotulo}
      <span className={`text-[14px] font-extrabold ${alerta ? 'text-danger' : 'text-ink'}`}>{valor}</span>
    </span>
  );
}

function Filtro({ href, ativo, children }: { href: string; ativo: boolean; children: string }) {
  return (
    <Link
      href={href}
      className={`inline-flex h-control-row items-center rounded-pill px-4 text-[12.5px] font-extrabold tracking-[.06em] transition-colors ${
        ativo ? 'bg-accent text-white' : 'border border-line-strong bg-card text-ink-2 hover:border-disabled'
      }`}
    >
      {children}
    </Link>
  );
}
