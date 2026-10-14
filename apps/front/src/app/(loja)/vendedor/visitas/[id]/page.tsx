import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { requireVendedor } from '@/features/auth/session';
import { pode } from '@/features/auth/vendedor';
import { apiServer } from '@/lib/api/server';
import type { Visita } from '@/lib/api/types';
import { CabecalhoVendedor } from '../../_vendedor/ui';
import { FormVisita } from '../_visitas/form-visita';

export const metadata: Metadata = { title: 'Editar visita' };

/** A API não tem GET por id: a visita sai da agenda do próprio vendedor. */
export default async function EditarVisitaPage({ params }: { params: Promise<{ id: string }> }) {
  const sessao = await requireVendedor();
  if (!pode(sessao, 'agenda.editar')) redirect('/vendedor/visitas');
  const id = Number((await params).id);

  const visitas = await apiServer<Visita[]>(`/visits?seller_id=${sessao.codvend}`);
  const visita = visitas.find((v) => v.id === id);
  if (!visita) notFound();

  return (
    <>
      <Link href="/vendedor/visitas" className="text-[13px] font-bold text-muted hover:text-ink">
        ← Visitas
      </Link>
      <div className="mt-4">
        <CabecalhoVendedor rotulo={visita.customer_name.toUpperCase()} titulo="Editar visita" />
      </div>
      <FormVisita codvend={sessao.codvend} visita={visita} />
    </>
  );
}
