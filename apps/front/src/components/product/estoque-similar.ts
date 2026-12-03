import type { Produto } from '@/lib/api/types';

export type EstoqueSimilar =
  | { estado: 'disponivel'; quantidade: number; texto: string }
  | { estado: 'indisponivel'; texto: string }
  | { estado: 'sob_consulta'; texto: string }
  | { estado: 'ausente' };

/**
 * Resolve a exibição de estoque de um similar a partir do campo `disponivel`
 * já devolvido por `GET /products/:codprod/similares` (mesma regra de empresa
 * e locais liberados do detalhe do produto, sem chamada extra por similar).
 *
 * Espelha a visibilidade da página do produto (`/produto/:codprod`):
 * - Deslogado: não exibe saldo numérico ("Estoque sob consulta").
 * - Logado (cliente PJ ou vendedor): mostra a quantidade em pt-BR quando
 *   `disponivel > 0` ou "Indisponível" quando `disponivel <= 0`.
 * - Ausência/valor inválido de `disponivel` nunca vira `0` falso: retorna
 *   `ausente` para o card aparecer normalmente sem a informação de estoque.
 */
export function resolverEstoqueSimilar(params: {
  logado: boolean;
  disponivel: unknown;
  unidade?: string | null;
}): EstoqueSimilar {
  if (!params.logado) {
    return { estado: 'sob_consulta', texto: 'Estoque sob consulta' };
  }

  if (
    typeof params.disponivel !== 'number' ||
    !Number.isFinite(params.disponivel)
  ) {
    return { estado: 'ausente' };
  }

  if (params.disponivel <= 0) {
    return { estado: 'indisponivel', texto: 'Indisponível' };
  }

  const unidade = params.unidade?.trim() || 'un';
  return {
    estado: 'disponivel',
    quantidade: params.disponivel,
    texto: `Estoque: ${params.disponivel.toLocaleString('pt-BR')} ${unidade}`,
  };
}

/**
 * Remove preço e saldo real dos similares antes de enviá-los ao client quando
 * vêm da rota pública, espelhando `produtoCliente` em `/produto/[codprod]/page.tsx`.
 * Omite `disponivel` em vez de zerar para nunca virar "Indisponível" falso.
 */
export function sanitizarSimilarPublico(produto: Produto): Produto {
  const { preco, preco_original, codtab, disponivel, ...resto } = produto;
  void preco;
  void preco_original;
  void codtab;
  void disponivel;

  return {
    ...resto,
    unidades: resto.unidades?.map((u) => {
      const {
        preco: precoU,
        preco_original: precoOriginalU,
        disponivel: disponivelU,
        ...restoU
      } = u;
      void precoU;
      void precoOriginalU;
      void disponivelU;
      return restoU;
    }),
  };
}
