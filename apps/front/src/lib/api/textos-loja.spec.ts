import { describe, expect, it } from 'vitest';
import { resolverTextosLoja } from './textos-loja';

/** Tudo que é texto visível, para procurar vazamento da Social. */
function tudo(t: ReturnType<typeof resolverTextosLoja>): string {
  return JSON.stringify(t);
}

describe('resolverTextosLoja', () => {
  it('sem nome no painel, mantém os textos da Social de antes', () => {
    const t = resolverTextosLoja(null, null);
    expect(t.slides[0]?.titulo).toBe('Peça hoje, receba amanhã');
    expect(t.login.titulo).toBe('Peça hoje, receba amanhã');
    expect(t.avisoTopo).toBe('Entrega para o varejo em todo o Brasil');
    expect(t.faixa.map((f) => f.titulo)).toContain('Troca ágil');
  });

  it('com nome próprio e painel vazio, nenhum texto de venda da Social aparece', () => {
    const t = resolverTextosLoja('SV Assistec', {});
    const texto = tudo(t);
    for (const daSocial of [
      'receba amanhã',
      'Linha leve',
      'moto',
      'oficina',
      'varejo',
      'Troca ágil',
      '8h–18h',
      'Social',
    ]) {
      expect(texto).not.toContain(daSocial);
    }
    expect(t.avisoTopo).toBe('');
    // Cabe nas 2 linhas do banner (line-clamp-2): o texto longo saía cortado.
    expect(t.slides[0]?.texto).toBe('Busque pelo código ou pela descrição e veja o preço da sua tabela.');
    expect(t.newsletter).toBe('Novidades do catálogo da SV Assistec.');
    // Horário é promessa da empresa: sem ele, o item some.
    expect(t.faixa.map((f) => f.icone)).not.toContain('atendimento');
  });

  it('o que o painel preenche vale, para a Social e para as outras', () => {
    const painel = {
      chamada: 'Entrega em 24h na Grande SP',
      chamada_texto: 'Peças para assistência técnica.',
      aviso_topo: 'Atendemos todo o estado de SP',
      atendimento: 'Seg–sex 9h–17h',
    };
    for (const nome of [null, 'SV Assistec']) {
      const t = resolverTextosLoja(nome, painel);
      expect(t.slides[0]?.titulo).toBe(painel.chamada);
      expect(t.slides[0]?.texto).toBe(painel.chamada_texto);
      expect(t.login).toEqual({ titulo: painel.chamada, texto: painel.chamada_texto });
      expect(t.avisoTopo).toBe(painel.aviso_topo);
      expect(t.faixa.find((f) => f.icone === 'atendimento')?.texto).toBe(painel.atendimento);
    }
  });
});
