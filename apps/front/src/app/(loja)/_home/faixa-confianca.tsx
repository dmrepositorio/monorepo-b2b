import {
  Headset,
  Package,
  Receipt,
  ShieldCheck,
  ShoppingCart,
  Tag,
  Truck,
} from '@phosphor-icons/react/dist/ssr';
import type { ItemFaixa } from '@/lib/api/textos-loja';

const ICONES = {
  entrega: Truck,
  troca: Package,
  atendimento: Headset,
  linha: ShieldCheck,
  preco: Tag,
  pedido: ShoppingCart,
  financeiro: Receipt,
} as const;

/** Itens vêm dos textos da marca (ver `textos-loja.ts`). */
export function FaixaConfianca({ itens }: { itens: ItemFaixa[] }) {
  if (!itens.length) return null;
  return (
    <section
      aria-label="Compromissos"
      className="grid gap-6 py-2 sm:grid-cols-2 loja:grid-cols-4"
    >
      {itens.map(({ icone, titulo, texto }) => {
        const Icone = ICONES[icone];
        return (
          <div key={titulo} className="flex flex-col items-center gap-1.5 text-center">
            <Icone size={26} className="text-ink-2" />
            <h3 className="text-[14px] font-bold text-ink">{titulo}</h3>
            <p className="max-w-[180px] text-[12px] text-muted">{texto}</p>
          </div>
        );
      })}
    </section>
  );
}
