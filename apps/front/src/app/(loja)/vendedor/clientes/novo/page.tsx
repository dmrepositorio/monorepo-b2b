import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireVendedor } from '@/features/auth/session';
import { pode } from '@/features/auth/vendedor';
import { FormCliente } from '../_clientes/form-cliente';
import { CabecalhoVendedor } from '../../_vendedor/ui';

export const metadata: Metadata = { title: 'Novo cliente' };

/**
 * `?nome=&telefone=&visita=` vem de "Cadastrar como cliente" na agenda: o
 * prospect já chega preenchido e a visita é ligada ao cliente criado.
 */
export default async function NovoClientePage({
  searchParams,
}: {
  searchParams: Promise<{ nome?: string; telefone?: string; visita?: string }>;
}) {
  const sessao = await requireVendedor();
  if (!pode(sessao, 'clientes.editar')) redirect('/vendedor/clientes');
  const { nome, telefone, visita } = await searchParams;

  return (
    <>
      <Link href="/vendedor/clientes" className="text-[13px] font-bold text-muted hover:text-ink">
        ← Clientes
      </Link>
      <div className="mt-4">
        <CabecalhoVendedor titulo="Novo cliente" />
      </div>
      <FormCliente
        codvend={sessao.codvend}
        inicial={{ nome, telefone }}
        visitaId={visita ? Number(visita) : undefined}
      />
    </>
  );
}
