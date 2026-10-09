import type { Metadata } from 'next';
import { requireSession } from '@/features/auth/session';
import { Checkout } from './_carrinho/checkout';

export const metadata: Metadata = {
  title: 'Carrinho',
  description: 'Itens, transporte e pagamento do pedido.',
};

export default async function CarrinhoPage() {
  const sessao = await requireSession();
  return <Checkout sessao={sessao} />;
}
