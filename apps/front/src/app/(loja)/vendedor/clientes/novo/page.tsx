import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireVendedor } from '@/features/auth/session';
import { pode } from '@/features/auth/vendedor';
import { FormCliente } from '../_clientes/form-cliente';
import { CabecalhoVendedor } from '../../_vendedor/ui';

export const metadata: Metadata = { title: 'Novo cliente' };

export default async function NovoClientePage() {
  const sessao = await requireVendedor();
  if (!pode(sessao, 'clientes.editar')) redirect('/vendedor/clientes');

  return (
    <>
      <Link href="/vendedor/clientes" className="text-[13px] font-bold text-muted hover:text-ink">
        ← Clientes
      </Link>
      <div className="mt-4">
        <CabecalhoVendedor titulo="Novo cliente" />
      </div>
      <FormCliente codvend={sessao.codvend} />
    </>
  );
}
