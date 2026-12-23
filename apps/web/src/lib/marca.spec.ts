import { afterEach, describe, expect, it } from 'vitest';
import { aplicarCorMarca, contraste, corLegivel } from './marca';

describe('aplicarCorMarca', () => {
  afterEach(() => aplicarCorMarca(null));

  it('põe a cor da marca como canais RGB na raiz', () => {
    aplicarCorMarca('#E8233A');
    expect(document.documentElement.style.getPropertyValue('--marca-primaria')).toBe('232 35 58');
    expect(document.documentElement.style.getPropertyValue('--marca-claro')).toMatch(/^rgb\(/);
    expect(document.documentElement.style.getPropertyValue('--marca-escuro')).toMatch(/^rgb\(/);
  });

  it('cor vazia ou inválida volta ao padrão do tema', () => {
    aplicarCorMarca('#E8233A');
    aplicarCorMarca('vermelho');
    expect(document.documentElement.style.getPropertyValue('--marca-primaria')).toBe('');
    expect(document.documentElement.style.getPropertyValue('--marca-claro')).toBe('');
    expect(document.documentElement.style.getPropertyValue('--marca-escuro')).toBe('');
  });
});

describe('corLegivel', () => {
  it.each([
    ['vermelho da SV', [232, 35, 58]],
    ['amarelo', [255, 214, 0]],
    ['azul-escuro', [19, 43, 75]],
    ['branco', [255, 255, 255]],
    ['preto', [0, 0, 0]],
  ] as [string, [number, number, number]][])('%s chega a 4,5 nos dois temas', (_nome, cor) => {
    expect(contraste(corLegivel(cor, 'light'), [255, 255, 255])).toBeGreaterThanOrEqual(4.5);
    expect(contraste(corLegivel(cor, 'light'), [244, 244, 245])).toBeGreaterThanOrEqual(4.5);
    expect(contraste(corLegivel(cor, 'dark'), [17, 17, 17])).toBeGreaterThanOrEqual(4.5);
    expect(contraste(corLegivel(cor, 'dark'), [24, 24, 27])).toBeGreaterThanOrEqual(4.5);
  });

  it('não mexe na cor que já se lê', () => {
    expect(corLegivel([19, 43, 75], 'light')).toEqual([19, 43, 75]);
  });
});
