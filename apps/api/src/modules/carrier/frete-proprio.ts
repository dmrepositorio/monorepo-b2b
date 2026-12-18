/**
 * Frete próprio do B2B: a reserva quando as tabelas de cálculo de frete do
 * Sankhya não têm rota para o cliente. Funções puras; os dados vêm do banco
 * (frete_regras) e do ERP (destino do cliente).
 *
 * É o modelo de "tabela de frete" do mercado (planilha de frete da VTEX,
 * Table Rate do WooCommerce/Magento, frete personalizado da Nuvemshop) com os
 * componentes da carga fracionada (frete-peso, frete-valor/GRIS sobre a nota,
 * pedágio por fração de 100 kg, taxa de despacho), segundo o SETCESP:
 *
 *   frete = valor_fixo + percentual% × nota + valor_kg × peso
 *           + ⌈peso / 100⌉ × pedágio_100kg,   nunca abaixo do mínimo;
 *   nota ≥ grátis_acima → frete 0 (CIF: a empresa paga).
 *
 * Faixa de peso por regra: várias regras da mesma transportadora e destino,
 * cada uma com sua faixa (peso_min/peso_max), fazem a tabela de frete-peso.
 */

export type RegraFrete = {
  id: number;
  codparctransp: number;
  descricao: string | null;
  modalidade: string | null;
  coduf: number | null;
  codcid: number | null;
  cep_ini: string | null;
  cep_fim: string | null;
  valor_min: number;
  valor_max: number | null;
  peso_min: number;
  peso_max: number | null;
  valor_fixo: number;
  percentual: number;
  valor_kg: number;
  pedagio_100kg: number;
  minimo: number;
  gratis_acima: number | null;
  prazo_dias: number | null;
  prioridade: number;
  padrao: boolean;
  ativo: boolean;
};

export type DestinoFrete = { codcid: number; coduf: number; cep: string | null };
export type PedidoFrete = { total: number; peso: number };

export type FreteProprio = {
  regra: RegraFrete;
  valor: number;
  /** 'C' quando o total passou do "grátis acima de" (a empresa paga). */
  cif_fob: 'C' | 'F';
  /** Total a partir do qual fica grátis; 0 quando não há ou já está grátis. */
  minimo_cif: number;
  conta: string;
};

export const arred2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const fmt = (n: number) => String(arred2(n));

export const soDigitos = (cep: string | null | undefined) => {
  const d = (cep ?? '').replace(/\D/g, '');
  return d.length === 8 ? d : null;
};

/** 3 = cidade, 2 = faixa de CEP, 1 = UF, 0 = qualquer destino. */
export function especificidade(r: Pick<RegraFrete, 'codcid' | 'cep_ini' | 'coduf'>): number {
  if (r.codcid != null) return 3;
  if (r.cep_ini != null) return 2;
  if (r.coduf != null) return 1;
  return 0;
}

/** A regra serve para o destino? Campo vazio vale para todos. */
export function atendeDestino(r: RegraFrete, d: DestinoFrete): boolean {
  if (r.codcid != null && r.codcid !== d.codcid) return false;
  if (r.coduf != null && r.coduf !== d.coduf) return false;
  if (r.cep_ini != null && r.cep_fim != null) {
    const cep = soDigitos(d.cep);
    if (!cep || cep < r.cep_ini || cep > r.cep_fim) return false;
  }
  return true;
}

/** Faixas de valor e de peso (limite de cima incluído; vazio = sem limite). */
export function atendeFaixas(r: RegraFrete, p: PedidoFrete): boolean {
  return (
    p.total >= r.valor_min &&
    (r.valor_max == null || p.total <= r.valor_max) &&
    p.peso >= r.peso_min &&
    (r.peso_max == null || p.peso <= r.peso_max)
  );
}

/** Valor da regra para o pedido, com a conta por extenso. */
export function calcularRegra(r: RegraFrete, p: PedidoFrete): FreteProprio {
  const partes: string[] = [];
  let bruto = 0;
  if (r.valor_fixo) {
    bruto += r.valor_fixo;
    partes.push(`fixo ${fmt(r.valor_fixo)}`);
  }
  if (r.percentual) {
    const v = (r.percentual / 100) * p.total;
    bruto += v;
    partes.push(`${fmt(r.percentual)}% de ${fmt(p.total)} = ${fmt(v)}`);
  }
  if (r.valor_kg && p.peso > 0) {
    const v = r.valor_kg * p.peso;
    bruto += v;
    partes.push(`${r.valor_kg}/kg × ${p.peso} kg = ${fmt(v)}`);
  }
  if (r.pedagio_100kg && p.peso > 0) {
    const fracoes = Math.ceil(p.peso / 100);
    const v = fracoes * r.pedagio_100kg;
    bruto += v;
    partes.push(`pedágio ${fracoes} × ${fmt(r.pedagio_100kg)} = ${fmt(v)}`);
  }
  const base = partes.length ? partes.join(' + ') : '0';
  const gratis = r.gratis_acima != null && p.total >= r.gratis_acima;
  if (gratis) {
    return {
      regra: r,
      valor: 0,
      cif_fob: 'C',
      minimo_cif: 0,
      conta: `regra ${r.id}: total ${fmt(p.total)} ≥ grátis acima de ${fmt(r.gratis_acima!)} → 0 (CIF)`,
    };
  }
  const valor = arred2(Math.max(bruto, r.minimo));
  const minimo = bruto < r.minimo ? `; abaixo do mínimo ${fmt(r.minimo)} → ${fmt(valor)}` : ` → ${fmt(valor)}`;
  return {
    regra: r,
    valor,
    cif_fob: 'F',
    minimo_cif: r.gratis_acima ?? 0,
    conta: `regra ${r.id}: ${base}${minimo}`,
  };
}

/**
 * Uma opção por transportadora: entre as regras ativas que atendem destino e
 * faixas, a de destino mais específico; empatando, a de menor prioridade e,
 * depois, o menor id. Em ordem de valor.
 */
export function fretesProprios(
  regras: RegraFrete[],
  destino: DestinoFrete,
  pedido: PedidoFrete,
): FreteProprio[] {
  const melhor = new Map<number, RegraFrete>();
  for (const r of regras) {
    if (!r.ativo || !atendeDestino(r, destino) || !atendeFaixas(r, pedido)) continue;
    const atual = melhor.get(r.codparctransp);
    if (
      !atual ||
      especificidade(r) > especificidade(atual) ||
      (especificidade(r) === especificidade(atual) &&
        (r.prioridade < atual.prioridade || (r.prioridade === atual.prioridade && r.id < atual.id)))
    ) {
      melhor.set(r.codparctransp, r);
    }
  }
  return [...melhor.values()]
    .map((r) => calcularRegra(r, pedido))
    .sort((a, b) => a.valor - b.valor || a.regra.prioridade - b.regra.prioridade || a.regra.codparctransp - b.regra.codparctransp);
}

/** "3 dias úteis"; null sem prazo. */
export const prazoDias = (d: number | null) =>
  d == null ? null : d === 0 ? 'no mesmo dia' : `${d} ${d === 1 ? 'dia útil' : 'dias úteis'}`;
