import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { regras_frete } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ClientesEntregaService } from '../erp-gateway/clientes-entrega.service';
import { ComercialErpService } from '../erp-gateway/comercial-erp.service';

export type OpcaoFreteB2b = {
  codparc: number;
  nome: string;
  descricao: string | null;
  tipo: string | null;
  vlrfrete: number;
  cif_fob: string;
  minimo_cif: number;
  padrao: boolean;
};

export type RegraFreteEntrada = {
  codparctransp: number;
  coduf?: number | null;
  codcid?: number | null;
  valor_min?: number | null;
  valor_max?: number | null;
  cif_fob: 'C' | 'F' | 'S' | 'R';
  vlrfrete?: number | null;
  tipo?: string | null;
  descricao?: string | null;
  prioridade?: number | null;
  padrao?: boolean | null;
  ativo?: boolean | null;
};

const dec = (v: unknown): number => Number(v ?? 0) || 0;
const arred2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** 2 = cidade, 1 = UF, 0 = geral. */
const especificidade = (r: Pick<regras_frete, 'coduf' | 'codcid'>) =>
  r.codcid != null ? 2 : r.coduf != null ? 1 : 0;

/** A regra vale para o local (UF e cidade nulas valem para todas). */
const atendeLocal = (r: Pick<regras_frete, 'coduf' | 'codcid'>, coduf: number, codcid: number) =>
  (r.coduf == null || r.coduf === coduf) && (r.codcid == null || r.codcid === codcid);

const naFaixa = (r: Pick<regras_frete, 'valor_min' | 'valor_max'>, total: number) =>
  total >= dec(r.valor_min) && (r.valor_max == null || total <= dec(r.valor_max));

/**
 * Opções de frete a partir das regras do B2B (UF, cidade, faixa do total e
 * transportadora), no lugar da view FRETE_SOCIAL e das funções fc_*_social.
 * Transportadora: Parceiro com TRANSPORTADORA = 'S' no ERP.
 */
@Injectable()
export class FreteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entrega: ClientesEntregaService,
    private readonly erp: ComercialErpService,
  ) {}

  /**
   * Opções de entrega do cliente: uma por transportadora, com a regra mais
   * específica para a cidade (a escolhida ou a do cadastro) e o total.
   * Cidade de outra UF não tem frete (entrega só na UF do cliente).
   */
  async opcoes(codparc: number, total: number, codcid?: number): Promise<OpcaoFreteB2b[]> {
    const local = await this.entrega.ufDoParceiro(codparc);
    if (codcid) {
      const cidades = local ? await this.entrega.cidadesDaUf(local.coduf) : [];
      if (!cidades.some((c) => Number(c.codcid) === codcid)) {
        throw new BadRequestException(
          `A entrega precisa ser em cidade de ${local?.uf ?? 'mesma UF do cliente'}.`,
        );
      }
    }
    if (!local) return [];
    const cidade = codcid ?? local.codcid;
    const t = Number.isFinite(total) && total > 0 ? total : 0;

    const regras = (await this.prisma.regras_frete.findMany({ where: { ativo: true } })).filter(
      (r) => atendeLocal(r, local.coduf, cidade),
    );
    if (!regras.length) return [];

    const porTransp = new Map<number, regras_frete[]>();
    for (const r of regras) {
      const lista = porTransp.get(r.codparctransp) ?? [];
      lista.push(r);
      porTransp.set(r.codparctransp, lista);
    }

    const nomes = new Map((await this.erp.transportadoras()).map((t) => [t.codparc, t.nomeparc]));
    const escolhidas: { regra: regras_frete; opcao: OpcaoFreteB2b }[] = [];
    for (const [codparctransp, lista] of porTransp) {
      const nome = nomes.get(codparctransp);
      // Transportadora inativa no ERP (ou que deixou de ser transportadora) não aparece.
      if (nome === undefined) continue;
      const nivel = Math.max(...lista.map(especificidade));
      const doNivel = lista.filter((r) => especificidade(r) === nivel);
      const regra = doNivel
        .filter((r) => naFaixa(r, t))
        .sort((a, b) => a.prioridade - b.prioridade || Number(a.id - b.id))[0];
      if (!regra) continue;
      const cobra = regra.cif_fob === 'F';
      const proximoCif = doNivel
        .filter((r) => r.cif_fob === 'C' && dec(r.valor_min) > t)
        .map((r) => dec(r.valor_min))
        .sort((a, b) => a - b)[0];
      escolhidas.push({
        regra,
        opcao: {
          codparc: codparctransp,
          nome: nome.trim(),
          descricao: regra.descricao?.trim() || null,
          tipo: regra.tipo?.trim() || null,
          // Só o FOB cobra do cliente; CIF a empresa paga, S/R não têm frete.
          vlrfrete: cobra ? arred2(dec(regra.vlrfrete)) : 0,
          cif_fob: regra.cif_fob,
          minimo_cif: cobra && proximoCif ? proximoCif : 0,
          padrao: regra.padrao,
        },
      });
    }

    return escolhidas
      .sort(
        (a, b) =>
          a.regra.prioridade - b.regra.prioridade || a.opcao.nome.localeCompare(b.opcao.nome),
      )
      .map((e) => e.opcao);
  }

  /** Regras cadastradas, com o nome da transportadora no ERP. */
  async listarRegras() {
    const [regras, transp] = await Promise.all([
      this.prisma.regras_frete.findMany({
        orderBy: [{ coduf: 'asc' }, { codcid: 'asc' }, { prioridade: 'asc' }, { id: 'asc' }],
      }),
      this.erp.transportadoras(),
    ]);
    const nomes = new Map(transp.map((t) => [t.codparc, t.nomeparc]));
    return regras.map((r) => formatarRegra(r, nomes.get(r.codparctransp) ?? null));
  }

  async criarRegra(e: RegraFreteEntrada, alteradoPor?: number | null) {
    const nome = await this.validar(e);
    const r = await this.prisma.regras_frete.create({ data: this.dados(e, alteradoPor) });
    return formatarRegra(r, nome);
  }

  async alterarRegra(id: number, e: RegraFreteEntrada, alteradoPor?: number | null) {
    await this.existente(id);
    const nome = await this.validar(e);
    const r = await this.prisma.regras_frete.update({
      where: { id: BigInt(id) },
      data: { ...this.dados(e, alteradoPor), updated_at: new Date() },
    });
    return formatarRegra(r, nome);
  }

  async removerRegra(id: number) {
    await this.existente(id);
    await this.prisma.regras_frete.delete({ where: { id: BigInt(id) } });
    return { removida: true, id };
  }

  private async existente(id: number) {
    const r = await this.prisma.regras_frete.findUnique({ where: { id: BigInt(id) } });
    if (!r) throw new NotFoundException('Regra de frete não encontrada.');
    return r;
  }

  /** Transportadora ativa no ERP e faixa coerente; devolve o nome. */
  private async validar(e: RegraFreteEntrada): Promise<string> {
    const t = (await this.erp.transportadoras()).find((x) => x.codparc === e.codparctransp);
    if (!t) {
      throw new BadRequestException(
        `O parceiro ${e.codparctransp} não é transportadora ativa no ERP.`,
      );
    }
    const min = e.valor_min ?? 0;
    if (e.valor_max != null && e.valor_max < min) {
      throw new BadRequestException('O valor máximo da faixa é menor que o mínimo.');
    }
    if (e.codcid != null && e.coduf == null) {
      throw new BadRequestException('Informe a UF da cidade.');
    }
    if (e.codcid != null && e.coduf != null) {
      const cidades = await this.entrega.cidadesDaUf(e.coduf);
      if (!cidades.some((c) => c.codcid === e.codcid)) {
        throw new BadRequestException(`A cidade ${e.codcid} não é da UF ${e.coduf}.`);
      }
    }
    return t.nomeparc;
  }

  private dados(e: RegraFreteEntrada, alteradoPor?: number | null) {
    return {
      codparctransp: e.codparctransp,
      coduf: e.coduf ?? null,
      codcid: e.codcid ?? null,
      valor_min: e.valor_min ?? 0,
      valor_max: e.valor_max ?? null,
      cif_fob: e.cif_fob,
      vlrfrete: e.vlrfrete ?? 0,
      tipo: e.tipo?.trim() || null,
      descricao: e.descricao?.trim() || null,
      prioridade: e.prioridade ?? 0,
      padrao: e.padrao ?? false,
      ativo: e.ativo ?? true,
      alterado_por: alteradoPor != null ? BigInt(alteradoPor) : null,
    };
  }
}

function formatarRegra(r: regras_frete, nome: string | null) {
  return {
    id: Number(r.id),
    codparctransp: r.codparctransp,
    transportadora: nome?.trim() || null,
    coduf: r.coduf,
    codcid: r.codcid,
    valor_min: dec(r.valor_min),
    valor_max: r.valor_max == null ? null : dec(r.valor_max),
    cif_fob: r.cif_fob,
    vlrfrete: dec(r.vlrfrete),
    tipo: r.tipo,
    descricao: r.descricao,
    prioridade: r.prioridade,
    padrao: r.padrao,
    ativo: r.ativo,
    updated_at: r.updated_at.toISOString(),
  };
}
