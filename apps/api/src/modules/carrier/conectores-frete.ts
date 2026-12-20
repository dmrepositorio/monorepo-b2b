/**
 * Conectores de cotação de frete sem contrato com transportadora: Melhor
 * Envio e SuperFrete (Correios, Jadlog, Loggi, J&T). Só a parte pura: corpo
 * da requisição e leitura da resposta. A chamada HTTP fica em
 * ConectoresFreteService.
 *
 * Documentação lida em 19/12/2026:
 * - Melhor Envio: POST /api/v2/me/shipment/calculate
 *   (docs.melhorenvio.com.br/reference/calculo-de-fretes-por-produtos);
 *   `products[]` com width/height/length em cm, weight em kg e
 *   insurance_value por unidade. Usar custom_price/custom_delivery_time
 *   (já com as taxas e descontos da conta).
 * - SuperFrete: POST /api/v0/calculator (developers.superfrete.com);
 *   `services` obrigatório, `products[]` em cm/kg; item com `error` e sem
 *   `price` quando o serviço não atende.
 */

export type ConectorId = 'melhor_envio' | 'superfrete';
export const CONECTORES: ConectorId[] = ['melhor_envio', 'superfrete'];

export const NOME_CONECTOR: Record<ConectorId, string> = {
  melhor_envio: 'Melhor Envio',
  superfrete: 'SuperFrete',
};

export const URL_CONECTOR: Record<ConectorId, Record<'sandbox' | 'producao', string>> = {
  melhor_envio: {
    sandbox: 'https://sandbox.melhorenvio.com.br/api/v2/me/shipment/calculate',
    producao: 'https://melhorenvio.com.br/api/v2/me/shipment/calculate',
  },
  superfrete: {
    sandbox: 'https://sandbox.superfrete.com/api/v0/calculator',
    producao: 'https://api.superfrete.com/api/v0/calculator',
  },
};

/** Serviços cotados quando o painel não escolhe (os de pacote comuns). */
export const SERVICOS_PADRAO: Record<ConectorId, string> = {
  melhor_envio: '',
  superfrete: '1,2,17,3,31',
};

/** Um produto do pedido, por unidade (cm e kg), para a cotação. */
export type VolumeFrete = {
  id: string;
  quantidade: number;
  altura: number;
  largura: number;
  comprimento: number;
  peso: number;
  /** Valor de uma unidade (seguro). */
  valor: number;
};

export type PedidoConector = {
  cepOrigem: string;
  cepDestino: string;
  volumes: VolumeFrete[];
  /** Códigos dos serviços separados por vírgula; vazio = os da conta. */
  servicos: string;
};

/** Uma cotação de serviço (ou o motivo de não ter preço). */
export type CotacaoConector = {
  servico_id: number;
  servico: string;
  /** Nome da transportadora como o conector devolve ("Correios", "loggi"). */
  empresa: string;
  valor: number | null;
  prazo_dias: number | null;
  erro: string | null;
};

const num = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const txt = (v: unknown): string => (v == null ? '' : String(v).trim());
const arred2 = (n: number) => Math.round(n * 100) / 100;
/** Os conectores recusam medida zero: 1 cm no mínimo, inteiro. */
const cm = (n: number) => Math.max(1, Math.ceil(n));

export function corpoConector(id: ConectorId, p: PedidoConector): Record<string, unknown> {
  const from = { postal_code: p.cepOrigem };
  const to = { postal_code: p.cepDestino };
  if (id === 'melhor_envio') {
    return {
      from,
      to,
      products: p.volumes.map((v) => ({
        id: v.id,
        width: cm(v.largura),
        height: cm(v.altura),
        length: cm(v.comprimento),
        weight: v.peso,
        insurance_value: arred2(v.valor),
        quantity: v.quantidade,
      })),
      options: { receipt: false, own_hand: false },
      ...(p.servicos ? { services: p.servicos } : {}),
    };
  }
  const seguro = arred2(p.volumes.reduce((s, v) => s + v.valor * v.quantidade, 0));
  return {
    from,
    to,
    services: p.servicos || SERVICOS_PADRAO.superfrete,
    options: { own_hand: false, receipt: false, insurance_value: seguro, use_insurance_value: seguro > 0 },
    products: p.volumes.map((v) => ({
      quantity: v.quantidade,
      height: cm(v.altura),
      width: cm(v.largura),
      length: cm(v.comprimento),
      weight: v.peso,
    })),
  };
}

/** Lê a resposta (array de serviços) dos dois conectores. */
export function lerCotacoes(id: ConectorId, resposta: unknown): CotacaoConector[] {
  if (!Array.isArray(resposta)) return [];
  return resposta
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
    .map((r) => {
      const empresa = (r.company ?? {}) as Record<string, unknown>;
      const preco =
        id === 'melhor_envio' ? (num(r.custom_price) ?? num(r.price)) : num(r.price);
      const prazo =
        id === 'melhor_envio'
          ? (num(r.custom_delivery_time) ?? num(r.delivery_time))
          : num(r.delivery_time);
      const erro = txt(r.error) || (r.has_error === true ? 'Serviço indisponível.' : '');
      const valido = !erro && preco != null && preco > 0;
      return {
        servico_id: num(r.id) ?? 0,
        servico: txt(r.name),
        empresa: txt(empresa.name),
        valor: valido ? arred2(preco!) : null,
        prazo_dias: valido && prazo != null ? Math.max(0, Math.round(prazo)) : null,
        erro: valido ? null : erro || 'Sem preço para este envio.',
      };
    });
}

/** Mensagem de erro da API (422/400/401) em uma linha. */
export function erroConector(status: number, corpo: unknown): string {
  const c = (corpo ?? {}) as Record<string, unknown>;
  const detalhes =
    c.errors && typeof c.errors === 'object'
      ? Object.values(c.errors as Record<string, unknown>)
          .flat()
          .map((e) => txt(e))
          .filter(Boolean)
      : [];
  const base = txt(c.message) || txt(c.error) || `HTTP ${status}`;
  return detalhes.length ? `${base} ${detalhes.join(' ')}` : base;
}

/**
 * A transportadora do ERP que representa a empresa do conector: a do
 * mapeamento cujo nome está contido no nome devolvido (sem acento e sem
 * caixa), senão a padrão do conector.
 */
export function transportadoraDoServico(
  empresa: string,
  mapa: { empresa: string; codparctransp: number }[],
  padrao: number | null,
): number | null {
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      // "J&T" no SuperFrete, "JeT" no Melhor Envio.
      .replace(/&/g, 'e')
      .replace(/[^a-z0-9]/g, '');
  const e = norm(empresa);
  const achado = mapa.find((m) => {
    const n = norm(m.empresa);
    return !!n && !!e && (e.includes(n) || n.includes(e));
  });
  return achado?.codparctransp ?? padrao ?? null;
}
