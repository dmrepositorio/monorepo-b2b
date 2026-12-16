import type { Metadata } from 'next';
import { FormAcesso } from '../_entrar/form-acesso';

export const metadata: Metadata = {
  title: 'Criar senha',
  description: 'Crie ou redefina a senha do vendedor pelo link recebido por e-mail.',
  robots: { index: false },
};

type Props = { searchParams: Promise<{ token?: string }> };

export default async function AcessoPage({ searchParams }: Props) {
  const { token } = await searchParams;
  return <FormAcesso token={token ?? ''} />;
}
