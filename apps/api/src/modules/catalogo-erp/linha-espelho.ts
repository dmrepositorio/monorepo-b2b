import { LinhaLR } from '../erp-gateway/load-records.service';
import { limparCodigo, normalizar } from './normalizar';

export const ESPELHO_PRODUTOS = {
  /** Hora do ERP (dd/mm/aaaa hh:mi:ss) do início da última rodada que terminou bem. */
  marco: 'gw_produtos_marco',
  /** Fim (ISO) da última carga completa. */
  completa: 'gw_produtos_completa',
  /** Gateway a que o espelho se refere. */
  origem: 'gw_produtos_origem',
  /** Carga completa em andamento (JSON {inicio, cursor}), para retomar depois de reiniciar. */
  parcial: 'gw_produtos_parcial',
  /** Resumo da última rodada (JSON). */
  ultima: 'gw_produtos_ultima',
  /** Fim (ISO) da última leitura completa do saldo. */
  estoque: 'gw_estoque_completa',
  ultimaEstoque: 'gw_estoque_ultima',
} as const;

const FUSO_ERP = process.env.GATEWAY_FUSO || 'America/Sao_Paulo';

export type StatusEspelho = {
  rodando: boolean;
  tipo: 'completa' | 'alteracoes' | 'escopo' | null;
  iniciado_em: string | null;
  terminado_em: string | null;
  lidos: number;
  gravados: number;
  removidos: number;
  erro: string | null;
};

export const VAZIO: StatusEspelho = {
  rodando: false,
  tipo: null,
  iniciado_em: null,
  terminado_em: null,
  lidos: 0,
  gravados: 0,
  removidos: 0,
  erro: null,
};

/** dd/mm/aaaa hh:mi:ss na hora do ERP. */
export function dataHoraErp(d: Date, fuso = FUSO_ERP): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('pt-BR', {
      timeZone: fuso,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}:${p.second}`;
}

export type LinhaEspelho = {
  codprod: number;
  descrprod: string | null;
  referencia: string | null;
  refforn: string | null;
  marca: string | null;
  codvol: string | null;
  agrupmin: number | null;
  impoe_agrup: boolean;
  codgrupoprod: number | null;
  preco_base: number | null;
  descr_norm: string;
  marca_norm: string;
  busca: string;
  codigos: string;
  alterado_erp: string | null;
  /** kg; null = vazio ou zero no ERP. */
  pesobruto: number | null;
  pesoliq: number | null;
  /** mm. */
  altura: number | null;
  largura: number | null;
  espessura: number | null;
};

/** Número positivo do ERP, ou null (vazio, zero, negativo ou lixo). */
const positivo = (v: string | null | undefined): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

const corta = (v: string | null | undefined, max: number) => {
  const s = v?.trim();
  return s ? s.slice(0, max) : null;
};

/** Linha do espelho a partir do Produto do loadRecords. */
export function linhaEspelho(
  l: LinhaLR,
  codigosExtras: string[],
  preco: number | null,
): LinhaEspelho {
  const descr = corta(l.DESCRPROD, 300);
  const marca = corta(l.MARCA, 100);
  const ref = corta(l.REFERENCIA, 100);
  const refforn = corta(l.REFFORN, 100);
  const agrup = Number(l.AGRUPMIN);
  const codigos = [...new Set([ref, refforn, ...codigosExtras].map(limparCodigo).filter(Boolean))];
  return {
    codprod: Number(l.CODPROD),
    descrprod: descr,
    referencia: ref,
    refforn,
    marca,
    codvol: corta(l.CODVOL, 10),
    agrupmin: Number.isFinite(agrup) && l.AGRUPMIN != null ? agrup : null,
    impoe_agrup: (l.USAIMPAGRUPMIN ?? 'N') === 'S',
    codgrupoprod: l.CODGRUPOPROD != null && l.CODGRUPOPROD !== '' ? Number(l.CODGRUPOPROD) : null,
    preco_base: preco,
    descr_norm: normalizar(descr).slice(0, 300),
    marca_norm: normalizar(marca).slice(0, 100),
    busca: normalizar([descr, marca, ref, refforn].filter(Boolean).join(' ')),
    codigos: codigos.join(' '),
    alterado_erp: corta(l.DTALTER, 19),
    pesobruto: positivo(l.PESOBRUTO),
    pesoliq: positivo(l.PESOLIQ),
    altura: positivo(l.ALTURA),
    largura: positivo(l.LARGURA),
    espessura: positivo(l.ESPESSURA),
  };
}

export const ativoRevenda = (l: LinhaLR) => l.ATIVO === 'S' && l.USOPROD === 'R';

export function somarEstoque(linhas: LinhaLR[]) {
  const mapa = new Map<
    string,
    { codprod: number; codemp: number; codlocal: number; estoque: number; reservado: number }
  >();
  for (const l of linhas) {
    const chave = `${l.CODPROD}|${l.CODEMP}|${l.CODLOCAL}`;
    const e = mapa.get(chave) ?? {
      codprod: Number(l.CODPROD),
      codemp: Number(l.CODEMP),
      codlocal: Number(l.CODLOCAL),
      estoque: 0,
      reservado: 0,
    };
    e.estoque += Number(l.ESTOQUE) || 0;
    e.reservado += Number(l.RESERVADO) || 0;
    mapa.set(chave, e);
  }
  return [...mapa.values()];
}

/** Para comparar com colunas TIMESTAMP(0), que não guardam milissegundos. */
export function semMilissegundos(d: Date): Date {
  const r = new Date(d.getTime());
  r.setMilliseconds(0);
  return r;
}
