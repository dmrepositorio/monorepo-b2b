import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CONECTORES, ConectorId } from './conectores-frete';

/**
 * Como o B2B decide o frete (painel » Frete » Configuração), em `settings`.
 *
 * - `sankhya`: usar as tabelas de cálculo de frete do Sankhya (réplica do
 *   cálculo do ERP no B2B, rápida e sem pedido gravado).
 * - `rotaSemFormula`: rota do ERP sem fórmula. 'percentual' = Valor +
 *   Percentual da nota, nunca abaixo do mínimo (o que a própria Social põe nas
 *   rotas com fórmula); 'valor' = só o campo Valor, exatamente como o ERP.
 * - `simulacaoErp`: com o pedido já no ERP (NUNOTA), pedir o frete ao próprio
 *   Sankhya (`CACSP.simularFreteNota` pela API Gateway). Se falhar ou não
 *   houver tabela, cai na réplica.
 * - `proprio`: frete próprio do B2B. 'reserva' = só quando o Sankhya não tem
 *   opção; 'sempre' = junto, para transportadoras que o Sankhya não trouxe;
 *   'desligado' = nunca.
 * - `conectores`: cotação por Melhor Envio/SuperFrete (pacotes, sem contrato
 *   com transportadora), junto com as outras fontes, para as transportadoras
 *   que faltaram. Cada serviço vira a transportadora do ERP do `mapa`.
 * - `retirada`: opção "Retirar no local" (frete por conta do cliente, sem
 *   transportadora; CIF_FOB 'D' no ERP).
 * - `aCombinar`: opção "Frete a combinar" (pedido sem valor de frete; a
 *   empresa fecha o frete no ERP antes de confirmar). 'sem_opcao' = só
 *   quando nada acima deu opção; 'sempre' = sempre no fim da lista.
 */
export type ConfigConector = {
  id: ConectorId;
  ativo: boolean;
  /** CEP de onde sai a mercadoria (8 dígitos). */
  cepOrigem: string;
  /** Códigos dos serviços ("1,2,17"); vazio = os padrão do conector. */
  servicos: string;
  /** Acréscimo (positivo) ou desconto (negativo) em % sobre a cotação. */
  ajustePct: number;
  /** Dias somados ao prazo (separação e postagem). */
  prazoExtra: number;
  /** Peso total máximo do pedido para cotar (kg). */
  pesoMax: number;
  /** Medidas (cm) de produto sem medida no cadastro do ERP. */
  caixa: { altura: number; largura: number; comprimento: number };
  /** Empresa do conector ("Correios", "Jadlog") → transportadora do ERP. */
  mapa: { empresa: string; codparctransp: number }[];
  /** Transportadora do ERP para empresa fora do mapa (null = descarta). */
  codparcPadrao: number | null;
};

/**
 * Peso de produto sem peso bruto no cadastro: o líquido, senão o do grupo,
 * senão o padrão (kg por unidade). Cotação com peso estimado leva o
 * acréscimo de segurança (%), para não cobrar a menos.
 */
export type ConfigPesoFrete = {
  porGrupo: { codgrupoprod: number; peso: number }[];
  padrao: number | null;
  acrescimoEstimadoPct: number;
};

export type ConfigFrete = {
  sankhya: boolean;
  rotaSemFormula: 'percentual' | 'valor';
  simulacaoErp: boolean;
  proprio: 'reserva' | 'sempre' | 'desligado';
  conectores: ConfigConector[];
  retirada: { ativo: boolean; descricao: string };
  aCombinar: { ativo: boolean; quando: 'sem_opcao' | 'sempre'; descricao: string };
  peso: ConfigPesoFrete;
};

export const conectorPadrao = (id: ConectorId): ConfigConector => ({
  id,
  ativo: false,
  cepOrigem: '',
  servicos: '',
  ajustePct: 0,
  prazoExtra: 0,
  pesoMax: 30,
  caixa: { altura: 10, largura: 15, comprimento: 20 },
  mapa: [],
  codparcPadrao: null,
});

export const CONFIG_FRETE_PADRAO: ConfigFrete = {
  sankhya: true,
  rotaSemFormula: 'percentual',
  simulacaoErp: false,
  proprio: 'reserva',
  conectores: CONECTORES.map(conectorPadrao),
  retirada: { ativo: false, descricao: '' },
  aCombinar: { ativo: false, quando: 'sem_opcao', descricao: '' },
  peso: { porGrupo: [], padrao: null, acrescimoEstimadoPct: 0 },
};

const numEntre = (v: unknown, min: number, max: number, padrao: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao;
};
const texto = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const inteiroPositivo = (v: unknown): number | null => {
  const n = Number(v);
  return v != null && Number.isInteger(n) && n > 0 ? n : null;
};

function lerPeso(j: unknown): ConfigPesoFrete {
  const c = (j && typeof j === 'object' ? j : {}) as Record<string, unknown>;
  const vistos = new Set<number>();
  const porGrupo = (Array.isArray(c.porGrupo) ? c.porGrupo : [])
    .map((g) => {
      const o = (g ?? {}) as Record<string, unknown>;
      const peso = Number(o.peso);
      return { codgrupoprod: inteiroPositivo(o.codgrupoprod), peso: Number.isFinite(peso) && peso > 0 ? Math.min(peso, 10000) : null };
    })
    .filter((g): g is { codgrupoprod: number; peso: number } => {
      if (g.codgrupoprod == null || g.peso == null || vistos.has(g.codgrupoprod)) return false;
      vistos.add(g.codgrupoprod);
      return true;
    })
    .slice(0, 500);
  const padrao = Number(c.padrao);
  return {
    porGrupo,
    padrao: c.padrao != null && Number.isFinite(padrao) && padrao > 0 ? Math.min(padrao, 10000) : null,
    acrescimoEstimadoPct: numEntre(c.acrescimoEstimadoPct, 0, 200, 0),
  };
}

function lerConector(id: ConectorId, j: unknown): ConfigConector {
  const p = conectorPadrao(id);
  if (!j || typeof j !== 'object') return p;
  const c = j as Record<string, unknown>;
  const caixa = (c.caixa ?? {}) as Record<string, unknown>;
  return {
    id,
    ativo: c.ativo === true,
    cepOrigem: String(c.cepOrigem ?? '').replace(/\D/g, '').slice(0, 8),
    servicos: String(c.servicos ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter((x) => /^\d{1,4}$/.test(x))
      .join(','),
    ajustePct: numEntre(c.ajustePct, -90, 500, 0),
    prazoExtra: Math.round(numEntre(c.prazoExtra, 0, 60, 0)),
    pesoMax: numEntre(c.pesoMax, 0.1, 1000, p.pesoMax),
    caixa: {
      altura: numEntre(caixa.altura, 1, 300, p.caixa.altura),
      largura: numEntre(caixa.largura, 1, 300, p.caixa.largura),
      comprimento: numEntre(caixa.comprimento, 1, 300, p.caixa.comprimento),
    },
    mapa: (Array.isArray(c.mapa) ? c.mapa : [])
      .map((m) => {
        const o = (m ?? {}) as Record<string, unknown>;
        return { empresa: texto(o.empresa, 40), codparctransp: inteiroPositivo(o.codparctransp) };
      })
      .filter((m): m is { empresa: string; codparctransp: number } => !!m.empresa && m.codparctransp != null)
      .slice(0, 20),
    codparcPadrao: inteiroPositivo(c.codparcPadrao),
  };
}

const CHAVE = 'frete_config';
/** Mudanças do painel valem em até 1 minuto nas outras instâncias. */
const VALIDADE_MS = 60_000;

export function lerConfigFrete(valor: string | null | undefined): ConfigFrete {
  if (!valor) return { ...CONFIG_FRETE_PADRAO };
  try {
    const j = JSON.parse(valor) as Partial<ConfigFrete>;
    const conectores = Array.isArray(j.conectores) ? j.conectores : [];
    const ret = (j.retirada ?? {}) as Partial<ConfigFrete['retirada']>;
    const comb = (j.aCombinar ?? {}) as Partial<ConfigFrete['aCombinar']>;
    return {
      sankhya: typeof j.sankhya === 'boolean' ? j.sankhya : CONFIG_FRETE_PADRAO.sankhya,
      rotaSemFormula: j.rotaSemFormula === 'valor' ? 'valor' : 'percentual',
      simulacaoErp: j.simulacaoErp === true,
      proprio: j.proprio === 'sempre' || j.proprio === 'desligado' ? j.proprio : 'reserva',
      conectores: CONECTORES.map((id) => lerConector(id, conectores.find((c) => c?.id === id))),
      retirada: { ativo: ret.ativo === true, descricao: texto(ret.descricao, 200) },
      aCombinar: {
        ativo: comb.ativo === true,
        quando: comb.quando === 'sempre' ? 'sempre' : 'sem_opcao',
        descricao: texto(comb.descricao, 200),
      },
      peso: lerPeso(j.peso),
    };
  } catch {
    return { ...CONFIG_FRETE_PADRAO };
  }
}

@Injectable()
export class FreteConfigService {
  private cache: { valor: ConfigFrete; vence: number } | null = null;
  agora = () => Date.now();

  constructor(private readonly prisma: PrismaService) {}

  async ler(): Promise<ConfigFrete> {
    if (this.cache && this.cache.vence > this.agora()) return this.cache.valor;
    const s = await this.prisma.settings.findUnique({ where: { chave: CHAVE } });
    const valor = lerConfigFrete(s?.valor);
    this.cache = { valor, vence: this.agora() + VALIDADE_MS };
    return valor;
  }

  /** Campo que não vier fica como está (o app antigo do painel não manda os novos). */
  async salvar(c: Partial<ConfigFrete>): Promise<ConfigFrete> {
    const atual = await this.ler();
    const valor = lerConfigFrete(JSON.stringify({ ...atual, ...c }));
    const conectores = valor.conectores.filter((x) => x.ativo);
    if (
      !valor.sankhya &&
      valor.proprio === 'desligado' &&
      !conectores.length &&
      !valor.retirada.ativo &&
      !valor.aCombinar.ativo
    ) {
      throw new BadRequestException(
        'Ligue ao menos uma forma de frete: sem nenhuma, o cliente fica sem opção de entrega.',
      );
    }
    for (const x of conectores) {
      if (x.cepOrigem.length !== 8) {
        throw new BadRequestException(`Informe o CEP de origem (8 dígitos) do ${x.id === 'melhor_envio' ? 'Melhor Envio' : 'SuperFrete'}.`);
      }
      if (!x.mapa.length && !x.codparcPadrao) {
        throw new BadRequestException(
          'Ligue cada empresa do conector a uma transportadora do ERP (ou escolha a padrão): o pedido precisa dela.',
        );
      }
    }
    await this.prisma.settings.upsert({
      where: { chave: CHAVE },
      create: { chave: CHAVE, valor: JSON.stringify(valor) },
      update: { valor: JSON.stringify(valor), updated_at: new Date() },
    });
    this.cache = null;
    return valor;
  }
}
