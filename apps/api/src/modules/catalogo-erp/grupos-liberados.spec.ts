import 'reflect-metadata';
import { NotFoundException } from '@nestjs/common';
import { CatalogoConfigService } from './catalogo-config.service';
import { CatalogoErpService, GrupoProdutoErp } from './catalogo-erp.service';
import { comAncestrais, descendentes, GruposLiberadosService } from './grupos-liberados.service';
import { BuscaProdutosService } from './busca-produtos.service';
import { EspelhoProdutosService } from './espelho-produtos.service';
import { ProductGroupService } from '../product-group/product-group.service';
import { fakeCatalogo, produtoDetalhe } from '../product/testing/fake-catalogo';

/**
 * Grupos liberados (#43), com a árvore da SV Assistec (máscara de 6 dígitos):
 * KION 990000 > EQ. KION 990100; MOURA 980000 > 980100.
 */
const g = (codgrupoprod: number, codgrupai: number | null, grau: number, nome: string): GrupoProdutoErp => ({
  codgrupoprod,
  codgrupai,
  grau,
  descrgrupoprod: nome,
  analitico: 'N',
});
const ARVORE = [
  g(990000, 0, 1, 'KION'),
  g(990100, 990000, 2, 'EQ. KION'),
  g(990101, 990100, 3, 'PEÇAS KION'),
  g(980000, 0, 1, 'MOURA'),
  g(980100, 980000, 2, 'BATERIAS'),
  g(10000, 0, 1, 'PEÇAS PARA EMPILHADEIRA'),
  g(10100, 10000, 2, 'PEÇAS'),
];

function montar(liberados: number[] | null) {
  const config = { gruposLiberados: jest.fn(async () => liberados) };
  const erp = { arvoreGrupos: jest.fn(async () => ARVORE), grupos: jest.fn(async () => []) };
  const grupos = new GruposLiberadosService(
    config as unknown as CatalogoConfigService,
    erp as unknown as CatalogoErpService,
  );
  return { config, erp, grupos };
}

describe('árvore de grupos', () => {
  it('descendentes segue o CODGRUPAI, sem depender da máscara do código', () => {
    expect([...descendentes(ARVORE, [990000])].sort()).toEqual([990000, 990100, 990101]);
    expect([...descendentes(ARVORE, [990100])].sort()).toEqual([990100, 990101]);
    // Raiz com CODGRUPAI 0 não puxa as outras raízes.
    expect(descendentes(ARVORE, [980100]).has(10000)).toBe(false);
  });

  it('comAncestrais sobe até a raiz', () => {
    expect([...comAncestrais(ARVORE, [990101])].sort()).toEqual([0, 990000, 990100, 990101]);
  });
});

describe('GruposLiberadosService', () => {
  it('sem lista: permitidos é null e não lê a árvore', async () => {
    const { erp, grupos } = montar(null);
    expect(await grupos.permitidos()).toBeNull();
    expect(await grupos.subarvore(990100)).toBeNull();
    expect(erp.arvoreGrupos).not.toHaveBeenCalled();
  });

  it('com 990100: a subárvore dele e nada fora', async () => {
    const { grupos } = montar([990100]);
    expect([...(await grupos.permitidos())!].sort()).toEqual([990100, 990101]);
    expect(await grupos.subarvore(990000)).toEqual([990100, 990101]);
    expect(await grupos.subarvore(980100)).toEqual([]);
  });

  it('ver mostra nome e se o grupo existe no ERP', async () => {
    const { grupos } = montar([990100, 123]);
    expect(await grupos.ver()).toEqual({
      todos: false,
      grupos: [
        { codigo: 990100, nome: 'EQ. KION', grau: 2, existe: true },
        { codigo: 123, nome: null, grau: null, existe: false },
      ],
    });
  });
});

describe('CatalogoConfigService.salvarGruposLiberados', () => {
  const prisma = { settings: { upsert: jest.fn(async () => ({})), findUnique: jest.fn() } };
  const config = new CatalogoConfigService(prisma as never);

  it('ordena, tira repetidos e grava em JSON', async () => {
    expect(await config.salvarGruposLiberados([990100, 10100, 990100])).toEqual([10100, 990100]);
    expect(prisma.settings.upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({ create: { chave: 'catalogo_grupos_liberados', valor: '[10100,990100]' } }),
    );
  });

  it('lista vazia volta para a regra antiga e código inválido é recusado', async () => {
    expect(await config.salvarGruposLiberados([])).toBeNull();
    await expect(config.salvarGruposLiberados([0])).rejects.toThrow('Grupos inválidos');
  });
});

describe('categorias com grupos liberados', () => {
  it('mostra só o grau pedido dentro da lista e com produto no espelho', async () => {
    const { erp, grupos } = montar([990100, 980100]);
    // 980100 está liberado mas não tem produto no espelho.
    const busca = { gruposComProduto: jest.fn(async () => [990101]) };
    const svc = new ProductGroupService(
      erp as unknown as CatalogoErpService,
      grupos,
      busca as unknown as BuscaProdutosService,
    );
    expect(await svc.list({ grau: 2 })).toEqual({
      grau: 2,
      categorias: [{ nome: 'EQ. KION', codigo: 990100, codigos: [990100] }],
    });
    expect(erp.grupos).not.toHaveBeenCalled();
  });

  it('sem lista usa a consulta antiga', async () => {
    const { erp, grupos } = montar(null);
    const svc = new ProductGroupService(erp as unknown as CatalogoErpService, grupos);
    await svc.list({ grau: 2 });
    expect(erp.grupos).toHaveBeenCalledTimes(1);
  });
});

describe('busca e produto com grupos liberados', () => {
  it('a categoria vira a subárvore pela árvore, não pela faixa do código', async () => {
    const { grupos } = montar([990100]);
    const { busca, erp, servico } = fakeCatalogo(grupos);
    await servico.search({ codemp: 1, codgrupoprod: 990100 });
    expect(busca.vitrine).toHaveBeenCalledWith(
      expect.objectContaining({ grupoEm: [990100, 990101], grupoDe: undefined }),
      40,
    );
    expect(erp.grupo).not.toHaveBeenCalled();
  });

  it('categoria fora da lista devolve vazio sem buscar', async () => {
    const { grupos } = montar([990100]);
    const { busca, servico } = fakeCatalogo(grupos);
    const r = await servico.search({ codemp: 1, codgrupoprod: 980100 });
    expect(r.produtos).toEqual([]);
    expect(busca.vitrine).not.toHaveBeenCalled();
  });

  it('produto de grupo fora da lista não abre', async () => {
    const { grupos } = montar([990100]);
    const { erp, servico } = fakeCatalogo(grupos);
    erp.detalhe.mockResolvedValueOnce(produtoDetalhe({ codprod: 7, codgrupoprod: 980100 }));
    await expect(servico.findOne({ codprod: 7, codemp: 1 })).rejects.toBeInstanceOf(NotFoundException);
    erp.detalhe.mockResolvedValueOnce(produtoDetalhe({ codprod: 8, codgrupoprod: 990101 }));
    await expect(servico.findOne({ codprod: 8, codemp: 1 })).resolves.toMatchObject({ codprod: 8 });
  });
});

describe('espelho com grupos liberados', () => {
  it('só grava ativo de revenda de grupo liberado', () => {
    const espelho = new EspelhoProdutosService({} as never, {} as never, {} as never);
    const e = espelho as unknown as { permitidos: Set<number> | null; entra: (l: object) => boolean };
    const l = (CODGRUPOPROD: number, USOPROD = 'R') => ({ ATIVO: 'S', USOPROD, CODGRUPOPROD: String(CODGRUPOPROD) });
    expect(e.entra(l(10100))).toBe(true);
    e.permitidos = new Set([990100, 990101]);
    expect(e.entra(l(990101))).toBe(true);
    expect(e.entra(l(10100))).toBe(false);
    expect(e.entra(l(990100, 'C'))).toBe(false);
  });
});
