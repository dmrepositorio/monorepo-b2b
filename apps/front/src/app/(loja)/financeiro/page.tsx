import type { Metadata } from 'next';
import Link from 'next/link';
import { Receipt } from '@phosphor-icons/react/dist/ssr';
import { redirect } from 'next/navigation';
import { requireSession } from '@/features/auth/session';
import { ehVendedor } from '@/features/auth/vendedor';
import { apiServer } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import { formatBRL } from '@/lib/api/money';
import type { NotaCliente, NotasCliente, TituloAberto, TitulosCliente } from '@/lib/api/types';
import { EmptyState } from '@/components/ui/EmptyState';
import { BaixarPdf, CopiarLinha } from './_financeiro/acoes';

export const metadata: Metadata = {
  title: 'Financeiro',
  description: 'Títulos em aberto e notas fiscais.',
};

type Busca = { aba?: string; pagina?: string; cliente?: string; nota?: string; meses?: string };

/** Período ampliado oferecido quando o cliente não acha a nota nos últimos 12 meses. */
const MESES_AMPLIADO = 36;

/**
 * Títulos em aberto e notas fiscais. A empresa vê os dela; o vendedor chega
 * pela ficha do cliente (`?cliente=`) e a API confere a carteira.
 * No celular cada título e cada nota vira um cartão; da `md` para cima, tabela.
 */
export default async function FinanceiroPage({ searchParams }: { searchParams: Promise<Busca> }) {
  const sessao = await requireSession();
  const busca = await searchParams;
  const vendedor = ehVendedor(sessao);
  const codparc = vendedor ? Number(busca.cliente) || null : sessao.customer?.codparc ?? null;
  const aba = busca.aba === 'notas' ? 'notas' : 'titulos';
  const pagina = Math.max(0, Math.trunc(Number(busca.pagina) || 0));
  const filtroNota = Number(busca.nota) || null;
  const meses = Number(busca.meses) === MESES_AMPLIADO ? MESES_AMPLIADO : null;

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
    const s = qs.toString();
    return s ? `/financeiro?${s}` : '/financeiro';
  };

  let titulos: TitulosCliente | null = null;
  let notas: NotasCliente | null = null;
  let erro: string | null = null;
  try {
    if (aba === 'titulos') {
      titulos = await apiServer<TitulosCliente>(`/customers/${codparc}/titulos`);
    } else {
      // Os títulos ligam cada nota aos boletos em aberto; se falharem, as notas aparecem sem isso.
      const [n, t] = await Promise.all([
        apiServer<NotasCliente>(`/customers/${codparc}/notas?pagina=${pagina}${meses ? `&meses=${meses}` : ''}`),
        apiServer<TitulosCliente>(`/customers/${codparc}/titulos`).catch(() => null),
      ]);
      notas = n;
      titulos = t;
    }
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 401) redirect('/sair');
    erro = err instanceof Error ? err.message : 'Não foi possível ler o financeiro.';
  }

  return (
    <main className="container-b2b py-6 loja:py-10">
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
          Boletos em aberto
        </Filtro>
        <Filtro href={base({ aba: 'notas' })} ativo={aba === 'notas'}>
          Notas fiscais
        </Filtro>
      </div>

      {erro ? (
        <p className="rounded-control bg-danger-soft px-4 py-3 text-[13.5px] font-semibold text-danger">
          {erro}
        </p>
      ) : notas ? (
        <Notas
          dados={notas}
          titulos={titulos}
          codparc={codparc}
          linkBoletos={(nota) => base({ nota: String(nota) })}
          ampliar={notas.meses < MESES_AMPLIADO ? base({ aba: 'notas', meses: String(MESES_AMPLIADO) }) : null}
          anterior={
            notas.pagina > 0
              ? base({ aba: 'notas', pagina: String(notas.pagina - 1), ...(meses ? { meses: String(meses) } : {}) })
              : null
          }
          proxima={
            notas.tem_mais
              ? base({ aba: 'notas', pagina: String(notas.pagina + 1), ...(meses ? { meses: String(meses) } : {}) })
              : null
          }
        />
      ) : titulos ? (
        <Titulos dados={titulos} codparc={codparc} filtroNota={filtroNota} limparFiltro={base({})} />
      ) : null}
    </main>
  );
}

function Titulos({
  dados,
  codparc,
  filtroNota,
  limparFiltro,
}: {
  dados: TitulosCliente;
  codparc: number;
  filtroNota: number | null;
  limparFiltro: string;
}) {
  if (dados.quantidade === 0) {
    return (
      <EmptyState
        title="Nenhum boleto em aberto"
        description="Não há valores a pagar neste momento."
        icon={<Receipt size={36} />}
      />
    );
  }
  const lista = filtroNota ? dados.titulos.filter((t) => t.nota_codigo === filtroNota) : dados.titulos;
  const empresas = new Set(dados.titulos.map((t) => t.empresa).filter(Boolean));
  const variasEmpresas = empresas.size > 1;
  const numeroFiltrado = lista[0]?.numero_nota ?? filtroNota;

  return (
    <>
      {filtroNota ? null : <Destaque dados={dados} />}

      {!variasEmpresas && empresas.size === 1 ? (
        <p className="mb-3 text-[12.5px] text-muted">
          Emitidos por <span className="font-bold text-ink-2">{[...empresas][0]}</span>
        </p>
      ) : null}

      {filtroNota ? (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
          <span className="rounded-pill bg-warm-2 px-3 py-1.5 font-bold">Boletos da nota {numeroFiltrado}</span>
          <Link href={limparFiltro} className="font-bold text-accent hover:underline">
            Ver todos
          </Link>
        </div>
      ) : null}

      {lista.length === 0 ? (
        <EmptyState
          title="Nenhum boleto em aberto desta nota"
          description="Os boletos dela já foram pagos ou não existem."
          icon={<Receipt size={36} />}
        />
      ) : (
        <>
          {/* Celular: um cartão por boleto, com os botões grandes. */}
          <ul className="flex flex-col gap-2.5 md:hidden">
            {lista.map((t) => (
              <li key={t.codigo} className="rounded-card border border-line bg-card p-4 shadow-card">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11.5px] font-bold uppercase tracking-[.06em] text-muted">Vencimento</p>
                    <p className="text-[16px] font-extrabold text-ink">{dataBr(t.vencimento)}</p>
                  </div>
                  <p className="text-right text-[18px] font-extrabold text-ink">{formatBRL(t.valor)}</p>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px] text-ink-2">
                  <Situacao t={t} />
                  <span>{rotuloNota(t)}</span>
                </div>
                {variasEmpresas && t.empresa ? <p className="mt-1 text-[12px] text-muted">{t.empresa}</p> : null}
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <AcoesTitulo t={t} codparc={codparc} grande />
                </div>
              </li>
            ))}
          </ul>

          {/* Tela larga: tabela. */}
          <div className="hidden overflow-x-auto rounded-card border border-line bg-card md:block">
            <table className="w-full text-[13px]">
              <thead className="bg-warm-1 text-left text-[11.5px] font-bold uppercase tracking-[.06em] text-muted">
                <tr>
                  <th className="px-4 py-3">Vencimento</th>
                  <th className="px-4 py-3">Nota / parcela</th>
                  {variasEmpresas ? <th className="px-4 py-3">Empresa</th> : null}
                  <th className="px-4 py-3 text-right">Valor</th>
                  <th className="px-4 py-3">Situação</th>
                  <th className="px-4 py-3 text-right">Pagar</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((t) => (
                  <tr key={t.codigo} className="border-t border-line-soft align-top hover:bg-warm-4">
                    <td className="px-4 py-3 font-semibold text-ink">{dataBr(t.vencimento)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-ink-2">{rotuloNota(t, false)}</td>
                    {variasEmpresas ? <td className="px-4 py-3 text-ink-2">{t.empresa ?? '—'}</td> : null}
                    <td className="px-4 py-3 text-right font-bold text-ink">{formatBRL(t.valor)}</td>
                    <td className="px-4 py-3">
                      <Situacao t={t} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2 whitespace-nowrap">
                        <AcoesTitulo t={t} codparc={codparc} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

/** Aviso do topo: quanto está vencido ou qual é o próximo vencimento. */
function Destaque({ dados }: { dados: TitulosCliente }) {
  const vencidos = dados.titulos.filter((t) => t.vencido);
  // O mais próximo pela data, sem depender da ordem que veio da API.
  const proximo = dados.titulos
    .filter((t) => !t.vencido && t.vencimento)
    .sort((a, b) => (a.vencimento! < b.vencimento! ? -1 : 1))[0];
  return (
    <section
      className={`mb-4 rounded-card border p-4 ${
        vencidos.length ? 'border-danger/30 bg-danger-soft' : 'border-line bg-card shadow-card'
      }`}
    >
      {vencidos.length ? (
        <>
          <p className="text-[17px] font-extrabold text-danger">
            Você tem {formatBRL(dados.total_vencido)} vencidos
          </p>
          <p className="mt-0.5 text-[13px] text-ink-2">
            {vencidos.length} {vencidos.length === 1 ? 'boleto vencido' : 'boletos vencidos'}. Copie o código de
            pagamento ou baixe o boleto para pagar.
          </p>
        </>
      ) : proximo ? (
        <>
          <p className="text-[12px] font-bold uppercase tracking-[.06em] text-muted">Próximo vencimento</p>
          <p className="mt-0.5 text-[17px] font-extrabold text-ink">
            {dataBr(proximo.vencimento)} · {formatBRL(proximo.valor)}
          </p>
        </>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Resumo rotulo="Em aberto" valor={formatBRL(dados.total_aberto)} />
        <Resumo rotulo="Boletos" valor={String(dados.quantidade)} />
        {vencidos.length && proximo ? (
          <Resumo rotulo="Próximo" valor={`${dataBr(proximo.vencimento).slice(0, 5)} · ${formatBRL(proximo.valor)}`} />
        ) : null}
      </div>
    </section>
  );
}

function AcoesTitulo({ t, codparc, grande }: { t: TituloAberto; codparc: number; grande?: boolean }) {
  return (
    <>
      {t.linha_digitavel ? <CopiarLinha linha={t.linha_digitavel} grande={grande} /> : null}
      {t.boleto ? (
        <BaixarPdf
          caminho={`/customers/${codparc}/titulos/${t.codigo}/boleto`}
          nome={`boleto-${t.codigo}.pdf`}
          rotulo="Baixar boleto"
          erroPadrao="Não foi possível baixar o boleto."
          principal
          grande={grande}
        />
      ) : null}
      {!t.linha_digitavel && !t.boleto ? (
        <span className="text-[12.5px] text-muted">Sem boleto. Fale com o financeiro.</span>
      ) : null}
    </>
  );
}

function Situacao({ t }: { t: TituloAberto }) {
  return t.vencido ? (
    <span className="whitespace-nowrap rounded-pill bg-danger-soft px-2.5 py-1 text-[11.5px] font-bold text-danger">
      Vencido há {t.dias_atraso} {t.dias_atraso === 1 ? 'dia' : 'dias'}
    </span>
  ) : (
    <span className="whitespace-nowrap rounded-pill bg-warm-2 px-2.5 py-1 text-[11.5px] font-bold text-ink-2">A vencer</span>
  );
}

function rotuloNota(t: TituloAberto, comPalavra = true): string {
  if (!t.numero_nota) return comPalavra ? 'Sem nota' : '—';
  const parcela = t.parcela ? ` · parcela ${t.parcela}` : '';
  return `${comPalavra ? 'Nota ' : ''}${t.numero_nota}${parcela}`;
}

function Notas({
  dados,
  titulos,
  codparc,
  linkBoletos,
  ampliar,
  anterior,
  proxima,
}: {
  dados: NotasCliente;
  titulos: TitulosCliente | null;
  codparc: number;
  linkBoletos: (nota: number) => string;
  ampliar: string | null;
  anterior: string | null;
  proxima: string | null;
}) {
  const periodo = dados.meses % 12 === 0 ? `${dados.meses / 12 === 1 ? '12 meses' : `${dados.meses / 12} anos`}` : `${dados.meses} meses`;
  const linkAmpliar = ampliar ? (
    <Link href={ampliar} className="font-bold text-accent hover:underline">
      Ver notas dos últimos 3 anos
    </Link>
  ) : null;
  if (dados.notas.length === 0) {
    return (
      <EmptyState
        title={`Nenhuma nota fiscal nos últimos ${periodo}`}
        description="As NF-e emitidas para a empresa aparecem aqui, da mais recente para a mais antiga."
        icon={<Receipt size={36} />}
        action={
          ampliar ? (
            <Link href={ampliar} className={botaoAcao}>
              Ver notas dos últimos 3 anos
            </Link>
          ) : undefined
        }
      />
    );
  }
  const variasEmpresas = new Set(dados.notas.map((n) => n.empresa).filter(Boolean)).size > 1;
  const abertos = (n: NotaCliente) => titulos?.titulos.filter((t) => t.nota_codigo === n.codigo) ?? [];

  const Boletos = ({ n }: { n: NotaCliente }) => {
    if (!titulos) return <span className="text-muted">—</span>;
    const lista = abertos(n);
    if (!lista.length) return <span className="text-[12.5px] text-muted">Nada em aberto</span>;
    const total = lista.reduce((s, t) => s + t.valor, 0);
    const vencido = lista.some((t) => t.vencido);
    return (
      <Link
        href={linkBoletos(n.codigo)}
        className={`text-[12.5px] font-bold hover:underline ${vencido ? 'text-danger' : 'text-accent'}`}
      >
        {lista.length} {lista.length === 1 ? 'boleto' : 'boletos'} · {formatBRL(total)}
        {vencido ? ' (vencido)' : ''}
      </Link>
    );
  };

  const Danfe = ({ n, grande }: { n: NotaCliente; grande?: boolean }) =>
    n.danfe ? (
      <BaixarPdf
        caminho={`/customers/${codparc}/notas/${n.codigo}/danfe`}
        nome={`DANFE-${n.numero ?? n.codigo}.pdf`}
        rotulo="Baixar DANFE"
        erroPadrao="Não foi possível baixar o DANFE."
        grande={grande}
      />
    ) : (
      <span className="text-[12.5px] text-muted">Sem DANFE</span>
    );

  return (
    <>
      <p className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-muted">
        <span>
          {dados.total} {dados.total === 1 ? 'nota' : 'notas'} nos últimos {periodo}, da mais recente para a mais antiga
          {dados.incompleto ? ' (mostrando as primeiras lidas)' : ''}
        </span>
        {linkAmpliar}
      </p>
      <ul className="flex flex-col gap-2.5 md:hidden">
        {dados.notas.map((n) => (
          <li key={n.codigo} className="rounded-card border border-line bg-card p-4 shadow-card">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[16px] font-extrabold text-ink">
                  Nota {n.numero ?? '—'}
                  {n.serie ? <span className="font-semibold text-muted"> / {n.serie}</span> : null}
                </p>
                <p className="text-[12.5px] text-ink-2">
                  {dataBr(n.emissao)}
                  {n.operacao ? ` · ${n.operacao}` : ''}
                </p>
                {variasEmpresas && n.empresa ? <p className="text-[12px] text-muted">{n.empresa}</p> : null}
              </div>
              <p className="text-right text-[17px] font-extrabold text-ink">{formatBRL(n.valor)}</p>
            </div>
            <div className="mt-2">
              <Boletos n={n} />
            </div>
            <div className="mt-3 grid grid-cols-1">
              <Danfe n={n} grande />
            </div>
          </li>
        ))}
      </ul>

      <div className="hidden overflow-x-auto rounded-card border border-line bg-card md:block">
        <table className="w-full text-[13px]">
          <thead className="bg-warm-1 text-left text-[11.5px] font-bold uppercase tracking-[.06em] text-muted">
            <tr>
              <th className="px-4 py-3">Emissão</th>
              <th className="px-4 py-3">Número / série</th>
              {variasEmpresas ? <th className="px-4 py-3">Empresa</th> : null}
              <th className="px-4 py-3">Operação</th>
              <th className="px-4 py-3 text-right">Valor</th>
              <th className="px-4 py-3">Boletos em aberto</th>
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
                {variasEmpresas ? <td className="px-4 py-3 text-ink-2">{n.empresa ?? '—'}</td> : null}
                <td className="px-4 py-3 text-ink-2">{n.operacao ?? '—'}</td>
                <td className="px-4 py-3 text-right font-bold text-ink">{formatBRL(n.valor)}</td>
                <td className="px-4 py-3">
                  <Boletos n={n} />
                </td>
                <td className="px-4 py-3 text-right">
                  <Danfe n={n} />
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
