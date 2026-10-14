import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireVendedor } from '@/features/auth/session';
import { pode } from '@/features/auth/vendedor';
import { apiServer } from '@/lib/api/server';
import type { ClienteSessao } from '@/lib/api/types';
import { CabecalhoVendedor } from '../../_vendedor/ui';
import { FormVisita } from '../_visitas/form-visita';

export const metadata: Metadata = { title: 'Agendar visita' };

/** `?codparc=` vem do detalhe do cliente: já chega escolhido. */
export default async function NovaVisitaPage({
  searchParams,
}: {
  searchParams: Promise<{ codparc?: string }>;
}) {
  const sessao = await requireVendedor();
  if (!pode(sessao, 'agenda.editar')) redirect('/vendedor/visitas');
  const { codparc } = await searchParams;

  let inicial: { codparc: number; nome: string } | null = null;
  if (codparc && Number(codparc) > 0) {
    const c = await apiServer<ClienteSessao>(`/customers/${Number(codparc)}`).catch(() => null);
    if (c) inicial = { codparc: c.codparc, nome: c.nomeparc ?? c.razaosocial ?? `#${c.codparc}` };
  }

  return (
    <>
      <Link href="/vendedor/visitas" className="text-[13px] font-bold text-muted hover:text-ink">
        ← Visitas
      </Link>
      <div className="mt-4">
        <CabecalhoVendedor titulo="Agendar visita" />
      </div>
      <FormVisita codvend={sessao.codvend} clienteInicial={inicial} />
    </>
  );
}
