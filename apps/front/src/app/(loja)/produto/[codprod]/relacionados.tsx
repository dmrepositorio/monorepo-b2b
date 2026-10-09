import type { Produto } from '@/lib/api/types';
import { RelacionadosClient } from './relacionados-client';

export function Relacionados({
  produtos,
  codprod,
}: {
  produtos: Produto[];
  codprod: number;
}) {
  if (produtos.length === 0) return null;
  return <RelacionadosClient produtos={produtos} codprod={codprod} />;
}
