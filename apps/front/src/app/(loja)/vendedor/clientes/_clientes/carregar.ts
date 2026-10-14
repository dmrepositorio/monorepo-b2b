import 'server-only';

import { notFound, redirect } from 'next/navigation';
import { apiServer } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import type { ClienteDetalhe } from '@/lib/api/types';

export async function carregarCliente(raw: string): Promise<ClienteDetalhe> {
  const codparc = Number(raw);
  if (!Number.isInteger(codparc) || codparc < 1) notFound();
  try {
    return await apiServer<ClienteDetalhe>(`/customers/${codparc}`);
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 404) notFound();
    if (err instanceof ApiRequestError && err.status === 401) redirect('/sair');
    throw err;
  }
}
