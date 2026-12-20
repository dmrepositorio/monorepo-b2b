import { semMilissegundos } from './espelho-produtos.service';

describe('semMilissegundos (limpeza dos espelhos em colunas TIMESTAMP(0))', () => {
  it('zera os milissegundos sem mudar o resto nem o original', () => {
    const d = new Date('2026-12-20T14:52:37.109Z');
    const r = semMilissegundos(d);
    expect(r.toISOString()).toBe('2026-12-20T14:52:37.000Z');
    expect(d.toISOString()).toBe('2026-12-20T14:52:37.109Z');
  });

  it('a linha gravada com o início não fica "antes do início" depois de truncada', () => {
    // Caso real da SV: 2.380 linhas gravadas e as mesmas 2.380 apagadas.
    const inicio = semMilissegundos(new Date('2026-12-20T14:52:37.109Z'));
    const gravadoNoBanco = semMilissegundos(inicio);
    expect(gravadoNoBanco.getTime() < inicio.getTime()).toBe(false);
  });
});
