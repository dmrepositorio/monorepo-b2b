import type { Metadata } from 'next';
import { carregarMarca } from '@/lib/api/marca';
import Link from 'next/link';

export async function generateMetadata(): Promise<Metadata> {
  const { nome } = await carregarMarca();
  return {
    title: 'Trocas e garantia',
    description: `Como pedir troca na ${nome}: o que entra, o que não entra e o passo a passo até o crédito ou a reposição.`,
  };
}

/** Os passos citam a empresa e o telefone da marca configurada no painel. */
const passos = (nome: string, telefone: string) => [
  {
    titulo: '1. Separe a nota e a peça',
    texto:
      'A troca nasce de um pedido faturado. Tenha o número da nota, o código do item, a quantidade e o motivo. Sem nota não há o que cruzar no pedido.',
  },
  {
    titulo: '2. Peça o protocolo antes de enviar',
    texto:
      `${telefone ? `Ligue na central ${telefone}, segunda a sexta das 8h às 18h e sábado das 8h às 12h, ou fale` : 'Fale'} pelo atendimento do site. Não despache a peça por conta própria: sem protocolo a mercadoria chega sem destino e a análise não começa.`,
  },
  {
    titulo: `3. A ${nome} confere o caso`,
    texto:
      'O time olha se o item saiu errado na separação, se a aplicação que você pediu não fecha com o veículo, ou se há defeito de fabricação. O prazo de cada caso sai nesse protocolo, contado do recebimento da nota. Ele não é um prazo único publicado aqui.',
  },
  {
    titulo: '4. Você devolve do jeito combinado',
    texto:
      'A peça volta na embalagem de origem, com etiqueta e acessório que veio junto. A transportadora e o frete são os que o protocolo indicar. Avulsa, sem autorização, a devolução não vira crédito.',
  },
  {
    titulo: '5. Crédito ou reposição',
    texto:
      'Quando a troca é aceita, a saída é crédito na conta PJ para o próximo pedido ou reposição do item certo. Não é estorno em dinheiro no cartão do consumidor: a compra é de empresa, contra a nota.',
  },
];

export default async function GarantiaPage() {
  const { nome, telefone } = await carregarMarca();
  return (
    <main className="container-b2b py-10 loja:py-12">
      <p className="text-[12px] font-extrabold uppercase tracking-[.14em] text-accent">
        Trocas
      </p>
      <h1 className="mt-2 max-w-[22ch] text-[28px] font-extrabold tracking-tight text-ink">
        Política de trocas e garantia
      </h1>
      <p className="mt-3 max-w-[68ch] text-[15px] leading-relaxed text-ink-2">
        Vale para conta PJ liberada na loja. O preço da peça é o da tabela do
        CNPJ na hora do pedido. A troca não se pede pelo carrinho: ela passa
        por protocolo, nota e análise.
      </p>

      <section className="mt-10" aria-labelledby="troca-entra">
        <h2 id="troca-entra" className="text-[20px] font-extrabold text-ink">
          O que entra
        </h2>
        <ul className="mt-4 grid gap-3 loja:grid-cols-3">
          {[
            ['Erro nosso de separação', 'Saiu outro código, outra marca ou quantidade diferente da nota.'],
            ['Aplicação divergente', 'A peça pedida não fecha com o veículo informado, e ainda não foi instalada.'],
            ['Defeito de fabricação', `A peça falha sem mau uso. A garantia do fabricante segue junto; a ${nome} abre o caminho.`],
          ].map(([titulo, texto]) => (
            <li key={titulo} className="rounded-card border border-line bg-white p-4">
              <h3 className="text-[15px] font-extrabold text-ink">{titulo}</h3>
              <p className="mt-2 text-[13.5px] leading-relaxed text-ink-2">{texto}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-10" aria-labelledby="troca-nao">
        <h2 id="troca-nao" className="text-[20px] font-extrabold text-ink">
          O que não entra
        </h2>
        <ul className="mt-4 space-y-2 text-[14px] leading-relaxed text-ink-2">
          <li>Peça já instalada, cortada, pintada ou com sinal de uso, salvo defeito em análise.</li>
          <li>Embalagem rasgada, etiqueta arrancada ou acessório faltando.</li>
          <li>Avaria de transporte sem ressalva no recebimento. Anote na hora, com foto, antes de aceitar a entrega.</li>
          <li>Desistência depois que a nota foi emitida. Compra PJ não tem arrependimento de vitrine.</li>
          <li>Item elétrico ou de vedação aberto fora da aplicação combinada no protocolo.</li>
        </ul>
      </section>

      <section className="mt-10" aria-labelledby="troca-passos">
        <h2 id="troca-passos" className="text-[20px] font-extrabold text-ink">
          Como pedir
        </h2>
        <ol className="mt-4 space-y-4">
          {passos(nome, telefone).map((passo) => (
            <li key={passo.titulo} className="rounded-card border border-line p-4">
              <h3 className="text-[15px] font-extrabold text-ink">{passo.titulo}</h3>
              <p className="mt-2 text-[14px] leading-relaxed text-ink-2">{passo.texto}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-10" aria-labelledby="troca-frete">
        <h2 id="troca-frete" className="text-[20px] font-extrabold text-ink">
          Frete e crédito
        </h2>
        <div className="mt-4 grid gap-3 loja:grid-cols-2">
          <p className="rounded-card bg-warm-1 p-4 text-[14px] leading-relaxed text-ink-2">
            Se o erro foi da {nome} (código, quantidade ou avaria que a gente
            gerou), o frete da volta sai no protocolo, por nossa conta.
          </p>
          <p className="rounded-card bg-warm-1 p-4 text-[14px] leading-relaxed text-ink-2">
            Se a aplicação foi escolha do pedido e a peça está certa para o que
            foi comprado, a troca pode ser recusada. Quando houver exceção, o
            frete da volta é de quem pede.
          </p>
        </div>
        <p className="mt-4 text-[14px] leading-relaxed text-ink-2">
          Crédito aceito abate o próximo pedido da mesma empresa. A reposição,
          quando for o caso, gera item novo na nota seguinte. Os dois dependem
          da peça ter chegado e passado na conferência.
        </p>
      </section>

      <p className="mt-10 text-[14px] text-ink-2">
        O pedido original continua em{' '}
        <Link href="/pedidos" className="font-semibold text-accent">
          Meus pedidos
        </Link>
        . Dúvida de aplicação, antes de comprar, use a busca por placa ou por
        montadora.
      </p>
    </main>
  );
}
