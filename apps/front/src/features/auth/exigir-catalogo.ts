import 'server-only';
import { redirect } from 'next/navigation';
import { carregarMarca } from '@/lib/api/marca';
import type { UsuarioSessao } from '@/lib/api/types';

/**
 * Sem o catálogo público na licença (é o caso do "só portal do vendedor"),
 * quem não entrou vai para o login em vez de ver uma vitrine vazia.
 */
export async function exigirCatalogo(sessao: UsuarioSessao | null, destino = '/') {
  if (sessao) return;
  const { recursos } = await carregarMarca();
  if (recursos.catalogo_publico !== false) return;
  redirect(destino === '/' ? '/entrar' : `/entrar?next=${encodeURIComponent(destino)}`);
}
