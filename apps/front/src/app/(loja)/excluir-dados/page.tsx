import type { Metadata } from 'next';
import { carregarMarca } from '@/lib/api/marca';
import { FormExclusao } from './form-exclusao';

export async function generateMetadata(): Promise<Metadata> {
  const { nome } = await carregarMarca();
  return {
    title: 'Exclusão de dados',
    description: `Peça a exclusão da sua conta e dos dados do app e da loja B2B da ${nome}.`,
  };
}

/**
 * Página pública de exclusão de dados — a URL que a Google Play pede na
 * ficha do app. O pedido cai no painel admin (menu "Exclusão de dados").
 */
export default async function ExcluirDadosPage() {
  const { nome } = await carregarMarca();
  return (
    <main className="container-b2b py-10 loja:py-12">
      <p className="text-[12px] font-extrabold uppercase tracking-[.14em] text-accent">
        Privacidade
      </p>
      <h1 className="mt-2 max-w-[22ch] text-[28px] font-extrabold tracking-tight text-ink">
        Exclusão de dados
      </h1>
      <p className="mt-3 max-w-[68ch] text-[15px] leading-relaxed text-ink-2">
        Vale para o app {nome} e para a loja B2B. Informe o CNPJ
        da conta, um e-mail para contato e o nome do responsável. A {nome}
        confere o pedido e responde pelo e-mail informado.
      </p>

      <div className="mt-8 grid gap-8 loja:grid-cols-[minmax(0,460px)_1fr]">
        <FormExclusao />

        <section className="text-[14px] leading-relaxed text-ink-2">
          <h2 className="text-[17px] font-extrabold text-ink">O que é excluído</h2>
          <ul className="mt-2 list-disc pl-5">
            <li>Conta de acesso (login, senha e permissões).</li>
            <li>Sessões, favoritos e carrinhos salvos.</li>
            <li>Dados de cadastro de contato usados só pelo app e pela loja.</li>
          </ul>
          <h2 className="mt-5 text-[17px] font-extrabold text-ink">O que é mantido</h2>
          <p className="mt-2">
            Notas fiscais, pedidos faturados e títulos financeiros ficam guardados
            pelo prazo que a lei fiscal exige (até 5 anos) e não são usados para
            outra finalidade.
          </p>
          <p className="mt-5">
            Prazo de atendimento: até 30 dias a partir do pedido.
          </p>
        </section>
      </div>
    </main>
  );
}
