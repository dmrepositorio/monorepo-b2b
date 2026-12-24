import type { Metadata } from 'next';
import { CardAuth } from './_entrar/card-auth';

export const metadata: Metadata = {
  title: 'Entrar',
  description: 'Entre para fazer pedidos e acompanhar as suas compras.',
};

type Props = {
  searchParams: Promise<{ aba?: string }>;
};

export default async function EntrarPage({ searchParams }: Props) {
  const { aba } = await searchParams;
  return <CardAuth abaInicial={aba === 'criar' ? 'criar' : 'entrar'} />;
}
