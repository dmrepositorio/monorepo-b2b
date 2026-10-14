import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireVendedor } from '@/features/auth/session';
import { pode } from '@/features/auth/vendedor';
import { carregarCliente } from '../../_clientes/carregar';
import { FormCliente } from '../../_clientes/form-cliente';
import { CabecalhoVendedor } from '../../../_vendedor/ui';

export const metadata: Metadata = { title: 'Editar cliente' };

export default async function EditarClientePage({
  params,
}: {
  params: Promise<{ codparc: string }>;
}) {
  const sessao = await requireVendedor();
  if (!pode(sessao, 'clientes.editar')) redirect('/vendedor/clientes');
  const { codparc } = await params;
  const cliente = await carregarCliente(codparc);

  return (
    <>
      <Link
        href={`/vendedor/clientes/${cliente.codparc}`}
        className="text-[13px] font-bold text-muted hover:text-ink"
      >
        ← {cliente.nomeparc}
      </Link>
      <div className="mt-4">
        <CabecalhoVendedor rotulo={`CLIENTE #${cliente.codparc}`} titulo="Editar cliente" />
      </div>
      <FormCliente codvend={sessao.codvend} cliente={cliente} />
    </>
  );
}
