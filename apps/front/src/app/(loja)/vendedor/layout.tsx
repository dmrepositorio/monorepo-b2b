import type { ReactNode } from 'react';
import { requireVendedor } from '@/features/auth/session';
import { pode } from '@/features/auth/vendedor';
import { AbasVendedor, type Aba } from './_vendedor/abas';
import { FaixaAtendimento } from './_vendedor/atendimento';

/** Área do vendedor: tudo do app, menos check-in e fotos. */
export default async function VendedorLayout({ children }: { children: ReactNode }) {
  const sessao = await requireVendedor();

  const abas: Aba[] = [
    { href: '/vendedor', label: 'Início' },
    ...(pode(sessao, 'pedidos.criar')
      ? [{ href: '/vendedor/pdv', label: 'Novo pedido' }]
      : []),
    ...(pode(sessao, 'clientes.ver')
      ? [{ href: '/vendedor/clientes', label: 'Clientes' }]
      : []),
    ...(pode(sessao, 'pedidos.ver')
      ? [{ href: '/vendedor/pedidos', label: 'Pedidos' }]
      : []),
    { href: '/vendedor/perfil', label: 'Perfil' },
  ];

  return (
    <main className="container-b2b py-8 loja:py-10">
      <AbasVendedor abas={abas} />
      <FaixaAtendimento />
      {children}
    </main>
  );
}
