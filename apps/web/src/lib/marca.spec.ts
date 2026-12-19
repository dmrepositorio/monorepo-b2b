import { afterEach, describe, expect, it } from 'vitest';
import { aplicarCorMarca } from './marca';

describe('aplicarCorMarca', () => {
  afterEach(() => document.documentElement.style.removeProperty('--marca-primaria'));

  it('põe a cor da marca como canais RGB na raiz', () => {
    aplicarCorMarca('#E8233A');
    expect(document.documentElement.style.getPropertyValue('--marca-primaria')).toBe('232 35 58');
  });

  it('cor vazia ou inválida volta ao padrão do tema', () => {
    aplicarCorMarca('#E8233A');
    aplicarCorMarca('vermelho');
    expect(document.documentElement.style.getPropertyValue('--marca-primaria')).toBe('');
  });
});
