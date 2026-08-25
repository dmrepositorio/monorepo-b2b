import type { Metadata } from 'next';
import { FormSenha } from '../_entrar/form-senha';

export const metadata: Metadata = {
  title: 'Redefinir senha',
  description: 'Recupere o acesso da conta PJ com o código enviado por e-mail.',
};

export default function SenhaPage() {
  return <FormSenha />;
}
