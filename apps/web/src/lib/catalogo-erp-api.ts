import { ApiSuccess, http, unwrap } from './api';

/* ── Catálogo do ERP: grupos liberados (nomes para os seletores) ───── */

export type GrupoLiberado = {
  codigo: number;
  nome: string | null;
  grau: number | null;
  existe: boolean;
};

export type GruposLiberados = { todos: boolean; grupos: GrupoLiberado[] };

export async function getGruposLiberados() {
  const res = await http.get<ApiSuccess<GruposLiberados>>('/erp/catalogo/grupos-liberados');
  return unwrap(res);
}
