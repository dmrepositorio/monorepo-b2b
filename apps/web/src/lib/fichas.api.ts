import { http, unwrap, type ApiSuccess } from './api';

/** Fichas de visita (#60): levantamento que o vendedor faz em campo pelo app. */

export type Vendedor = { codvend: number; nome: string };

/** Linha da lista: sem as fotos, só a contagem. */
export type FichaResumo = {
  id: number;
  vendedor: Vendedor;
  codigo_cliente: string;
  regiao: string;
  cidade: string;
  cnpj: string;
  created_at: string;
  fotos_count: number;
};

export type FichaFoto = {
  id: number;
  url: string;
  mime: string;
  bytes: number;
};

/** Detalhe completo, com as fotos. */
export type FichaDetalhe = {
  id: number;
  vendedor: Vendedor;
  codigo_cliente: string;
  regiao: string;
  cidade: string;
  cnpj: string;
  telefone_fixo: string;
  celular: string;
  email: string;
  responsavel_financeiro: string;
  tipo_cadastro: string;
  contrato_social: boolean;
  observacoes: string;
  created_at: string;
  fotos: FichaFoto[];
};

export type FichaFiltros = {
  de?: string;
  ate?: string;
  seller_code?: number;
  cnpj?: string;
  limit?: number;
};

export async function listFichas(filtros?: FichaFiltros) {
  const params: Record<string, string | number> = {};
  if (filtros?.de) params.de = filtros.de;
  if (filtros?.ate) params.ate = filtros.ate;
  if (filtros?.seller_code) params.seller_code = filtros.seller_code;
  if (filtros?.cnpj) params.cnpj = filtros.cnpj;
  params.limit = filtros?.limit ?? 50;
  const res = await http.get<ApiSuccess<FichaResumo[]>>('/admin/visit-registrations', { params });
  return unwrap(res);
}

export async function getFicha(id: number) {
  const res = await http.get<ApiSuccess<FichaDetalhe>>(`/admin/visit-registrations/${id}`);
  return unwrap(res);
}
