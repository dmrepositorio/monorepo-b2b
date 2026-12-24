import { describe, expect, it } from 'vitest';
import { cortar, ENQUADRE_INICIAL, foraDoCorte, inteira, nitidez } from './recorte';

const alvo = { largura: 1920, altura: 600 };

describe('recorte', () => {
  it('foto 4:3 vira a faixa do espaço, centralizada e sem distorcer', () => {
    const foto = { largura: 4000, altura: 3000 };
    const c = cortar(foto, alvo, ENQUADRE_INICIAL);
    expect(c).toEqual({ sx: 0, sy: 875, sw: 4000, sh: 1250 });
    expect(foraDoCorte(c, foto)).toBe(58);
    expect(nitidez(c, alvo)).toBe('boa');
  });

  it('o corte nunca sai da imagem, em qualquer zoom e canto', () => {
    const foto = { largura: 1000, altura: 1777 };
    for (const zoom of [1, 1.7, 3])
      for (const x of [0, 1])
        for (const y of [0, 1]) {
          const c = cortar(foto, alvo, { zoom, x, y });
          expect(c.sw / c.sh).toBeCloseTo(3.2);
          expect(c.sx).toBeGreaterThanOrEqual(0);
          expect(c.sy).toBeGreaterThanOrEqual(0);
          expect(c.sx + c.sw).toBeLessThanOrEqual(foto.largura + 0.001);
          expect(c.sy + c.sh).toBeLessThanOrEqual(foto.altura + 0.001);
        }
  });

  it('aproximar demais uma imagem boa passa a avisar', () => {
    const foto = { largura: 1920, altura: 600 };
    const de = (zoom: number) => nitidez(cortar(foto, alvo, { ...ENQUADRE_INICIAL, zoom }), alvo);
    expect([de(1), de(1.5), de(3)]).toEqual(['boa', 'media', 'ruim']);
  });

  it('inteira não deixa nada de fora', () => {
    const foto = { largura: 800, altura: 800 };
    expect(foraDoCorte(inteira(foto), foto)).toBe(0);
  });
});
