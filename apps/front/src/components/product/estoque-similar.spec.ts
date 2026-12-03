import { describe, expect, it } from 'vitest';
import type { Produto } from '@/lib/api/types';
import {
  resolverEstoqueSimilar,
  sanitizarSimilarPublico,
} from './estoque-similar';

describe('resolverEstoqueSimilar', () => {
  it('exibe estoque formatado em pt-BR quando logado e disponivel > 0', () => {
    expect(
      resolverEstoqueSimilar({
        logado: true,
        disponivel: 12,
        unidade: 'PC',
      }),
    ).toEqual({
      estado: 'disponivel',
      quantidade: 12,
      texto: 'Estoque: 12 PC',
    });

    expect(
      resolverEstoqueSimilar({
        logado: true,
        disponivel: 1250,
        unidade: ' UN ',
      }),
    ).toEqual({
      estado: 'disponivel',
      quantidade: 1250,
      texto: `Estoque: ${(1250).toLocaleString('pt-BR')} UN`,
    });
  });

  it('usa unidade padrão "un" quando unidade vier vazia ou nula', () => {
    expect(
      resolverEstoqueSimilar({
        logado: true,
        disponivel: 3,
        unidade: null,
      }),
    ).toEqual({
      estado: 'disponivel',
      quantidade: 3,
      texto: 'Estoque: 3 un',
    });

    expect(
      resolverEstoqueSimilar({
        logado: true,
        disponivel: 5,
        unidade: '   ',
      }),
    ).toEqual({
      estado: 'disponivel',
      quantidade: 5,
      texto: 'Estoque: 5 un',
    });
  });

  it('indica indisponível quando logado e disponivel <= 0', () => {
    expect(
      resolverEstoqueSimilar({
        logado: true,
        disponivel: 0,
        unidade: 'UN',
      }),
    ).toEqual({
      estado: 'indisponivel',
      texto: 'Indisponível',
    });

    expect(
      resolverEstoqueSimilar({
        logado: true,
        disponivel: -4,
        unidade: 'UN',
      }),
    ).toEqual({
      estado: 'indisponivel',
      texto: 'Indisponível',
    });
  });

  it('retorna ausente sem inventar 0 quando disponivel vier faltando ou inválido', () => {
    for (const invalido of [
      undefined,
      null,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      '10',
      {},
    ]) {
      expect(
        resolverEstoqueSimilar({
          logado: true,
          disponivel: invalido,
          unidade: 'UN',
        }),
      ).toEqual({ estado: 'ausente' });
    }
  });

  it('espelha a página do produto para usuário deslogado ("Estoque sob consulta")', () => {
    for (const valor of [25, 0, -2, null, undefined]) {
      expect(
        resolverEstoqueSimilar({
          logado: false,
          disponivel: valor,
          unidade: 'UN',
        }),
      ).toEqual({
        estado: 'sob_consulta',
        texto: 'Estoque sob consulta',
      });
    }
  });
});

describe('sanitizarSimilarPublico', () => {
  it('remove preço e saldos reais (sem injetar 0 falso) para não vazar no payload RSC', () => {
    const bruto: Produto = {
      codprod: 1001,
      descrprod: 'FILTRO DE OLEO',
      referencia: 'FO-1001',
      marca: 'TECFIL',
      unidade: 'UN',
      disponivel: 42,
      agrupamento_minimo: 2,
      imagem: null,
      preco: 29.9,
      preco_original: 35.0,
      codtab: 1,
      unidades: [
        {
          codvol: 'UN',
          descricao: 'Unidade',
          fator: 1,
          multiplicador: 1,
          passo: 2,
          padrao: true,
          preco: 29.9,
          preco_original: 35.0,
          disponivel: 42,
        },
      ],
    };

    const limpo = sanitizarSimilarPublico(bruto);

    expect(limpo).not.toHaveProperty('preco');
    expect(limpo).not.toHaveProperty('preco_original');
    expect(limpo).not.toHaveProperty('codtab');
    expect(limpo).not.toHaveProperty('disponivel');
    expect(limpo.unidades?.[0]).not.toHaveProperty('preco');
    expect(limpo.unidades?.[0]).not.toHaveProperty('preco_original');
    expect(limpo.unidades?.[0]).not.toHaveProperty('disponivel');
    expect(limpo.codprod).toBe(1001);
    expect(limpo.descrprod).toBe('FILTRO DE OLEO');
  });
});
