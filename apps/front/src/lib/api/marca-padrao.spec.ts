import { describe, expect, it } from 'vitest';
import { canaisRgb, MARCA_PADRAO } from './marca-padrao';

describe('canaisRgb', () => {
  it('converte #RRGGBB nos canais que o Tailwind lê', () => {
    expect(canaisRgb('#E8233A')).toBe('232 35 58');
    expect(canaisRgb('#132b4b')).toBe('19 43 75');
  });

  it('o padrão é o mesmo do globals.css (a Social não muda)', () => {
    expect(canaisRgb(MARCA_PADRAO.corPrimaria)).toBe('235 90 14');
    expect(canaisRgb(MARCA_PADRAO.corEscura)).toBe('29 33 39');
  });
});
