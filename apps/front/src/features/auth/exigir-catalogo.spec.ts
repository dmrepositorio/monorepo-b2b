import { beforeEach, describe, expect, it, vi } from 'vitest';

const { marca, redirect } = vi.hoisted(() => ({
  marca: vi.fn(),
  redirect: vi.fn((para: string) => {
    throw new Error(`redirect ${para}`);
  }),
}));
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ redirect }));
vi.mock('@/lib/api/marca', () => ({ carregarMarca: marca }));

import { exigirCatalogo } from './exigir-catalogo';

describe('exigirCatalogo', () => {
  beforeEach(() => vi.clearAllMocks());

  it('com o catálogo público ligado (ou API antiga), a loja abre sem login', async () => {
    marca.mockResolvedValue({ recursos: {} });
    await exigirCatalogo(null);
    expect(redirect).not.toHaveBeenCalled();
  });

  it('desligado, quem não entrou vai para o login e volta para onde estava', async () => {
    marca.mockResolvedValue({ recursos: { catalogo_publico: false } });
    await expect(exigirCatalogo(null)).rejects.toThrow('redirect /entrar');
    await expect(exigirCatalogo(null, '/produto/7')).rejects.toThrow('redirect /entrar?next=%2Fproduto%2F7');
  });

  it('quem entrou segue', async () => {
    marca.mockResolvedValue({ recursos: { catalogo_publico: false } });
    await exigirCatalogo({} as any, '/busca');
    expect(redirect).not.toHaveBeenCalled();
  });
});
