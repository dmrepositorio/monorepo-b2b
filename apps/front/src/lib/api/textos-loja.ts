/**
 * Textos de venda da loja (banner, login, barra do topo, faixa e newsletter).
 *
 * Cada empresa roda o seu B2B. Até aqui esses textos eram os da Social, fixos
 * no código, e apareciam para qualquer instância ("Peça hoje, receba amanhã",
 * linha leve/pesada/moto, horário de atendimento). Agora:
 *
 * - sem nome no painel, é a instância original: os textos da Social, iguais
 *   aos de antes;
 * - com nome próprio, o que o painel não preencheu fica neutro e só afirma o
 *   que a loja faz para qualquer empresa (catálogo, preço da tabela depois do
 *   login, pedido e financeiro online). Prazo de entrega, público, horário e
 *   linha de produto são promessas da empresa: só aparecem se ela escrever.
 *
 * Sem `server-only`: o banner e a barra do topo são componentes de cliente.
 */

export type TextosPainel = {
  chamada?: string | null;
  chamada_texto?: string | null;
  aviso_topo?: string | null;
  atendimento?: string | null;
};

export type ItemFaixa = {
  icone: 'entrega' | 'troca' | 'atendimento' | 'linha' | 'preco' | 'pedido' | 'financeiro';
  titulo: string;
  texto: string;
};

export type SlideCampanha = {
  eyebrow: string;
  titulo: string;
  texto: string;
  primaria: { href: string; label: string };
  secundaria: { href: string; label: string };
};

export type TextosLoja = {
  /** Barra fina do topo; vazio = a barra mostra só os links. */
  avisoTopo: string;
  slides: SlideCampanha[];
  /** Linha de destaques embaixo dos botões do banner. */
  destaques: string[];
  login: { titulo: string; texto: string };
  faixa: ItemFaixa[];
  newsletter: string;
};

const ATENDIMENTO_SOCIAL = 'Seg–sex 8h–18h · sáb 8h–12h';

function textosSocial(p: TextosPainel): TextosLoja {
  const titulo = p.chamada || 'Peça hoje, receba amanhã';
  const texto =
    p.chamada_texto || 'Linha leve, pesada e moto para abastecer o estoque do seu varejo.';
  return {
    avisoTopo: p.aviso_topo || 'Entrega para o varejo em todo o Brasil',
    slides: [
      {
        eyebrow: 'Catálogo B2B',
        titulo,
        texto,
        primaria: { href: '/busca', label: 'Ver catálogo' },
        secundaria: { href: '/entrar', label: 'Criar conta PJ' },
      },
      {
        eyebrow: 'Para o varejo',
        titulo: 'O que falta na prateleira',
        texto:
          'Busque por código, aplicação ou descrição. O preço da sua tabela só entra depois do login.',
        primaria: { href: '/busca', label: 'Buscar produtos' },
        secundaria: { href: '/entrar', label: 'Entrar' },
      },
    ],
    destaques: ['Marcas de linha', 'Preço na sua tabela', 'Entrega para oficina'],
    login: {
      titulo,
      texto:
        p.chamada_texto ||
        'Catálogo e pedido para oficina, autopeças e frota. O preço da sua tabela só aparece depois do login.',
    },
    faixa: [
      { icone: 'entrega', titulo: 'Entrega para o varejo', texto: 'Oficina, frota e loja' },
      { icone: 'troca', titulo: 'Troca ágil', texto: 'Política comercial PJ' },
      { icone: 'atendimento', titulo: 'Atendimento', texto: p.atendimento || ATENDIMENTO_SOCIAL },
      { icone: 'linha', titulo: 'Peças de linha', texto: 'Marcas que o varejo já vende' },
    ],
    newsletter: 'Novidades de linha e disponibilidade para o estoque do seu varejo.',
  };
}

function textosNeutros(nome: string, p: TextosPainel): TextosLoja {
  // Duas linhas no banner, como "Peça hoje, receba amanhã": com três, o
  // banner de 420px espremia o texto de baixo.
  const titulo = p.chamada || 'Reposição, a qualquer hora';
  const texto =
    p.chamada_texto ||
    'Busque pelo código ou pela descrição e veja o preço da sua tabela.';
  const faixa: ItemFaixa[] = [
    { icone: 'preco', titulo: 'Preço da sua tabela', texto: 'Aparece depois do login' },
    { icone: 'pedido', titulo: 'Pedido online', texto: 'Monte e envie quando quiser' },
    { icone: 'financeiro', titulo: 'Financeiro na conta', texto: 'Boletos e notas no mesmo lugar' },
  ];
  if (p.atendimento) {
    faixa.push({ icone: 'atendimento', titulo: 'Atendimento', texto: p.atendimento });
  }
  return {
    avisoTopo: p.aviso_topo || '',
    slides: [
      {
        eyebrow: 'Catálogo B2B',
        titulo,
        texto,
        primaria: { href: '/busca', label: 'Ver catálogo' },
        secundaria: { href: '/entrar', label: 'Criar conta PJ' },
      },
      {
        eyebrow: 'Busca',
        titulo: 'Ache pelo código ou pela descrição',
        texto: 'O preço da sua tabela entra depois do login.',
        primaria: { href: '/busca', label: 'Buscar produtos' },
        secundaria: { href: '/entrar', label: 'Entrar' },
      },
    ],
    destaques: ['Preço na sua tabela', 'Pedido online', 'Acompanhe seus pedidos'],
    login: {
      titulo,
      texto:
        p.chamada_texto ||
        'Entre para ver o preço da sua tabela, fazer pedidos e acompanhar o que já comprou.',
    },
    faixa,
    newsletter: `Novidades do catálogo da ${nome}.`,
  };
}

/**
 * `nomeProprio` é o nome gravado no painel (nulo = instância original, a
 * Social). Os campos do painel valem nos dois casos.
 */
export function resolverTextosLoja(
  nomeProprio: string | null,
  painel: TextosPainel | null | undefined,
): TextosLoja {
  const p = painel ?? {};
  return nomeProprio ? textosNeutros(nomeProprio, p) : textosSocial(p);
}
