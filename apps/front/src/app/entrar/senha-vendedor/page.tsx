import type { Metadata } from 'next';
import { FormSenhaVendedor } from '../_entrar/form-senha-vendedor';

export const metadata: Metadata = {
  title: 'Redefinir senha do vendedor',
  description: 'Receba por e-mail o link para criar uma nova senha.',
};

export default function SenhaVendedorPage() {
  return <FormSenhaVendedor />;
}
