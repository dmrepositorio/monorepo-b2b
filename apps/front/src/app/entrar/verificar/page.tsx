import type { Metadata } from 'next';
import { FormVerificar } from '../_entrar/form-verificar';

export const metadata: Metadata = {
  title: 'Verificar e-mail',
  description: 'Confirme o código de 6 dígitos enviado para o e-mail da empresa.',
};

type Props = {
  searchParams: Promise<{ cnpj?: string }>;
};

export default async function VerificarPage({ searchParams }: Props) {
  const { cnpj } = await searchParams;
  return <FormVerificar cnpjInicial={cnpj ?? ''} />;
}
