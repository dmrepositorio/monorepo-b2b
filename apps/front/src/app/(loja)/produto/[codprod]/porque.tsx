import { ClipboardText, Package, Truck } from '@phosphor-icons/react/dist/ssr';

const ITENS = [
  {
    Icone: ClipboardText,
    titulo: 'Preço da tabela',
    texto: 'O valor só aparece depois do login, na tabela do seu CNPJ.',
  },
  {
    Icone: Package,
    titulo: 'Peça com aplicação',
    texto: 'Busque por código, descrição ou veículo. Placa só com sessão.',
  },
  {
    Icone: Truck,
    titulo: 'Pedido para o estoque',
    texto: 'Compra PJ para abastecer oficina, frota e loja.',
  },
] as const;

export function Porque() {
  return (
    <section className="mt-12">
      <h2 className="text-center text-[18px] font-extrabold tracking-tight text-ink">
        Por que comprar aqui
      </h2>
      <div className="mt-6 grid gap-6 sm:grid-cols-3">
        {ITENS.map(({ Icone, titulo, texto }) => (
          <article key={titulo} className="text-center">
            <Icone size={28} className="mx-auto text-ink" />
            <h3 className="mt-3 text-[13px] font-bold text-ink">{titulo}</h3>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">{texto}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
