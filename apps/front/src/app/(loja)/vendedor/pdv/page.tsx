import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { requireVendedor } from '@/features/auth/session';
import { pode } from '@/features/auth/vendedor';
import { Pdv } from './_pdv/pdv';

export const metadata: Metadata = { title: 'Novo pedido' };

export default async function PdvPage() {
  const sessao = await requireVendedor();
  if (!pode(sessao, 'pedidos.criar')) redirect('/vendedor');
  return <Pdv />;
}
