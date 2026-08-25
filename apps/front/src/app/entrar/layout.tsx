import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/features/auth/session';
import { PainelEntrar } from './_entrar/painel';

export default async function EntrarLayout({
  children,
}: {
  children: ReactNode;
}) {
  const sessao = await getSession();
  if (sessao) redirect('/');

  return <PainelEntrar>{children}</PainelEntrar>;
}
