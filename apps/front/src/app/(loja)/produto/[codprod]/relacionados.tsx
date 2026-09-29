import Link from 'next/link';
import type { Produto } from '@/lib/api/types';
import { ProductCard } from '@/components/product/ProductCard';

export function Relacionados({ produtos }: { produtos: Produto[] }) {
  if (produtos.length === 0) return null;

  return (
    <section className="mt-12">
      <div className="mb-5 flex items-end justify-between gap-4">
        <h2 className="text-[18px] font-extrabold tracking-tight text-ink">
          Outras peças
        </h2>
        <Link
          href="/busca"
          className="text-[13px] font-semibold text-accent hover:text-accent-ink"
        >
          Ver catálogo
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 loja:grid-cols-3">
        {produtos.map((p) => (
          <ProductCard key={p.codprod} produto={p} />
        ))}
      </div>
    </section>
  );
}
