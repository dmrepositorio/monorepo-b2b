'use client';

import { useEffect, useState } from 'react';
import { apiClient } from '@/lib/api/client';

export type Sugestao = {
  codprod: number;
  descrprod: string | null;
  referencia: string | null;
  marca: string | null;
  imagem: string | null;
};

/** Abaixo disso a API recusa a busca (`MinLength(2)` no DTO). */
const MINIMO = 2;

/**
 * Espera o dedo parar antes de consultar.
 *
 * Cada busca vai ao Oracle do ERP, então disparar por tecla transformaria
 * "amortecedor" em 11 consultas. 250ms é o intervalo em que a digitação
 * contínua não dispara nada e a pausa natural dispara na hora.
 */
const ESPERA_MS = 250;

/**
 * Sugestões enquanto o usuário digita.
 *
 * Usa sempre o catálogo público, mesmo logado: a lista mostra nome, referência
 * e marca — não mostra preço — e o endpoint público dispensa `codemp`, que a
 * rota autenticada exige. Quem quer preço abre o produto.
 */
export function useSugestoes(termo: string) {
  const [itens, setItens] = useState<Sugestao[]>([]);
  const [carregando, setCarregando] = useState(false);

  useEffect(() => {
    const busca = termo.trim();

    if (busca.length < MINIMO) {
      setItens([]);
      setCarregando(false);
      return;
    }

    // Aborta a consulta anterior: sem isso, uma resposta lenta de "amort"
    // poderia chegar depois da de "amortecedor" e sobrescrever a lista certa.
    const controle = new AbortController();
    setCarregando(true);

    const timer = setTimeout(() => {
      apiClient<{ produtos: Sugestao[] }>(
        `/public/products?search=${encodeURIComponent(busca)}&limit=8`,
        { signal: controle.signal },
      )
        .then((dados) => setItens(dados.produtos ?? []))
        .catch(() => {
          // Abortado ou falhou: a caixa só não sugere nada. Erro de sugestão
          // não pode virar mensagem na cara de quem está digitando.
        })
        .finally(() => {
          if (!controle.signal.aborted) setCarregando(false);
        });
    }, ESPERA_MS);

    return () => {
      clearTimeout(timer);
      controle.abort();
    };
  }, [termo]);

  return { itens, carregando, minimo: MINIMO };
}
