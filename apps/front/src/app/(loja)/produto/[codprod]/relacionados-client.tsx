'use client';

import type { Produto } from '@/lib/api/types';
import { SimilaresStrip } from '@/components/product/Similares';

export function RelacionadosClient({
  produtos,
  codprod,
}: {
  produtos: Produto[];
  codprod: number;
}) {
  return (
    <section className="mt-12">
      <h2 className="mb-5 text-[18px] font-extrabold tracking-tight text-ink">
        Produtos similares
      </h2>
      <SimilaresStrip codprod={codprod} iniciais={produtos} />
    </section>
  );
}
