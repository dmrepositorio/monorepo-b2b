import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('./server', () => ({ apiServer: vi.fn(), SSR_VITRINE_TIMEOUT_MS: 1 }));

const { resolverMarca } = await import('./marca');

const vazia = {
  nome: null,
  slogan: null,
  descricao: null,
  cor_primaria: null,
  cor_escura: null,
  telefone: null,
};

describe('resolverMarca', () => {
  it('sem nada no painel, é a marca da Social de antes', () => {
    const m = resolverMarca(vazia);
    expect(m.nome).toBe('Social Distribuidora');
    expect(m.slogan).toBe('Peças & Acessórios');
    expect(m.telefone).toBe('0800 595 010');
    expect(m.corPrimaria).toBe('#EB5A0E');
  });

  it('com nome próprio, nada da Social vaza para a outra empresa', () => {
    const m = resolverMarca({ ...vazia, nome: 'SV Assistec', cor_primaria: '#E8233A' });
    expect(m.nome).toBe('SV Assistec');
    expect(m.slogan).toBe('');
    expect(m.telefone).toBe('');
    expect(m.descricao).toBe('Catálogo B2B da SV Assistec.');
    expect(m.sobre).toBe('Catálogo B2B da SV Assistec.');
    expect(m.corPrimaria).toBe('#E8233A');
    expect(m.corEscura).toBe('#1D2127');
  });

  it('os textos de venda seguem o nome: neutros com nome próprio, da Social sem', () => {
    expect(resolverMarca(vazia).textos.login.titulo).toBe('Peça hoje, receba amanhã');
    const outra = resolverMarca({ ...vazia, nome: 'SV Assistec', chamada: 'Entrega em 24h' });
    expect(outra.textos.slides[0]?.titulo).toBe('Entrega em 24h');
    expect(outra.textos.avisoTopo).toBe('');
  });

  it('propria só com nome no painel: decide logo, fotos e ícones da Social', () => {
    expect(resolverMarca(vazia).propria).toBe(false);
    expect(resolverMarca({ ...vazia, nome: 'SV Assistec' }).propria).toBe(true);
  });
});
