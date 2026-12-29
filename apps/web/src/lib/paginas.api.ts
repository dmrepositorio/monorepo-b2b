import { http, unwrap, type ApiSuccess } from './api';

/** Páginas institucionais da loja (/privacidade e as criadas no painel). */
export type PaginaResumo = {
  id: number;
  slug: string;
  titulo: string;
  publicada: boolean;
  no_rodape: boolean;
  ordem: number;
  created_at: string;
  updated_at: string;
};

export type Pagina = PaginaResumo & { conteudo: string };

export type SalvarPagina = {
  slug: string;
  titulo: string;
  conteudo: string;
  publicada: boolean;
  no_rodape: boolean;
  ordem: number;
};

export async function listPaginas() {
  const res = await http.get<ApiSuccess<PaginaResumo[]>>('/paginas');
  return unwrap(res);
}

export async function getPagina(id: number) {
  const res = await http.get<ApiSuccess<Pagina>>(`/paginas/${id}`);
  return unwrap(res);
}

export async function criarPagina(dados: SalvarPagina) {
  const res = await http.post<ApiSuccess<Pagina>>('/paginas', dados);
  return unwrap(res);
}

export async function atualizarPagina(id: number, dados: SalvarPagina) {
  const res = await http.patch<ApiSuccess<Pagina>>(`/paginas/${id}`, dados);
  return unwrap(res);
}

export async function removerPagina(id: number) {
  await http.delete(`/paginas/${id}`);
}
