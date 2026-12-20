import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { frete_regras } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ClientesEntregaService } from '../erp-gateway/clientes-entrega.service';
import { ComercialErpService } from '../erp-gateway/comercial-erp.service';
import { RegraFrete, soDigitos } from './frete-proprio';

export type RegraFreteEntrada = {
  codparctransp: number;
  descricao?: string | null;
  modalidade?: string | null;
  coduf?: number | null;
  codcid?: number | null;
  cep_ini?: string | null;
  cep_fim?: string | null;
  valor_min?: number | null;
  valor_max?: number | null;
  peso_min?: number | null;
  peso_max?: number | null;
  valor_fixo?: number | null;
  percentual?: number | null;
  valor_kg?: number | null;
  pedagio_100kg?: number | null;
  minimo?: number | null;
  gratis_acima?: number | null;
  prazo_dias?: number | null;
  prioridade?: number | null;
  padrao?: boolean | null;
  ativo?: boolean | null;
};

const dec = (v: unknown): number => Number(v ?? 0) || 0;
const decOuNull = (v: unknown): number | null => (v == null ? null : Number(v));
/** Regras ativas relidas do banco no máximo a cada 30 s (o carrinho pede muito). */
const VALIDADE_MS = 30_000;

export function paraRegra(r: frete_regras): RegraFrete {
  return {
    id: Number(r.id),
    codparctransp: r.codparctransp,
    descricao: r.descricao,
    modalidade: r.modalidade,
    coduf: r.coduf,
    codcid: r.codcid,
    cep_ini: r.cep_ini,
    cep_fim: r.cep_fim,
    valor_min: dec(r.valor_min),
    valor_max: decOuNull(r.valor_max),
    peso_min: dec(r.peso_min),
    peso_max: decOuNull(r.peso_max),
    valor_fixo: dec(r.valor_fixo),
    percentual: dec(r.percentual),
    valor_kg: dec(r.valor_kg),
    pedagio_100kg: dec(r.pedagio_100kg),
    minimo: dec(r.minimo),
    gratis_acima: decOuNull(r.gratis_acima),
    prazo_dias: r.prazo_dias,
    prioridade: r.prioridade,
    padrao: r.padrao,
    ativo: r.ativo,
  };
}

/** Cadastro do frete próprio do B2B (painel » Frete » Regras próprias). */
@Injectable()
export class FreteRegrasService {
  private cache: { valor: RegraFrete[]; vence: number } | null = null;
  agora = () => Date.now();

  constructor(
    private readonly prisma: PrismaService,
    private readonly entrega: ClientesEntregaService,
    private readonly erp: ComercialErpService,
  ) {}

  /** Regras ativas, para o cálculo. */
  async ativas(): Promise<RegraFrete[]> {
    if (this.cache && this.cache.vence > this.agora()) return this.cache.valor;
    const valor = (await this.prisma.frete_regras.findMany({ where: { ativo: true } })).map(paraRegra);
    this.cache = { valor, vence: this.agora() + VALIDADE_MS };
    return valor;
  }

  /** Todas, com o nome da transportadora no ERP (null = inativa ou não é mais transportadora). */
  async listar() {
    const [regras, transp] = await Promise.all([
      this.prisma.frete_regras.findMany({
        orderBy: [{ codparctransp: 'asc' }, { prioridade: 'asc' }, { id: 'asc' }],
      }),
      this.erp.transportadoras(),
    ]);
    const nomes = new Map(transp.map((t) => [t.codparc, t.nomeparc]));
    return regras.map((r) => ({ ...paraRegra(r), transportadora: nomes.get(r.codparctransp)?.trim() || null }));
  }

  async criar(e: RegraFreteEntrada, alteradoPor?: number | null) {
    const nome = await this.validar(e);
    const r = await this.prisma.frete_regras.create({ data: this.dados(e, alteradoPor) });
    this.cache = null;
    return { ...paraRegra(r), transportadora: nome };
  }

  async alterar(id: number, e: RegraFreteEntrada, alteradoPor?: number | null) {
    await this.existente(id);
    const nome = await this.validar(e);
    const r = await this.prisma.frete_regras.update({
      where: { id: BigInt(id) },
      data: { ...this.dados(e, alteradoPor), updated_at: new Date() },
    });
    this.cache = null;
    return { ...paraRegra(r), transportadora: nome };
  }

  async remover(id: number) {
    await this.existente(id);
    await this.prisma.frete_regras.delete({ where: { id: BigInt(id) } });
    this.cache = null;
    return { removida: true, id };
  }

  private async existente(id: number) {
    const r = await this.prisma.frete_regras.findUnique({ where: { id: BigInt(id) } });
    if (!r) throw new NotFoundException('Regra de frete não encontrada.');
    return r;
  }

  /** Transportadora ativa no ERP, destino e faixas coerentes; devolve o nome. */
  private async validar(e: RegraFreteEntrada): Promise<string> {
    const t = (await this.erp.transportadoras()).find((x) => x.codparc === e.codparctransp);
    if (!t) {
      throw new BadRequestException(`O parceiro ${e.codparctransp} não é transportadora ativa no ERP.`);
    }
    if (e.valor_max != null && e.valor_max < (e.valor_min ?? 0)) {
      throw new BadRequestException('O valor máximo da faixa é menor que o mínimo.');
    }
    if (e.peso_max != null && e.peso_max < (e.peso_min ?? 0)) {
      throw new BadRequestException('O peso máximo da faixa é menor que o mínimo.');
    }
    const ini = e.cep_ini ? soDigitos(e.cep_ini) : null;
    const fim = e.cep_fim ? soDigitos(e.cep_fim) : null;
    if ((e.cep_ini && !ini) || (e.cep_fim && !fim)) {
      throw new BadRequestException('CEP inválido: use 8 dígitos.');
    }
    if (Boolean(ini) !== Boolean(fim)) {
      throw new BadRequestException('Informe o CEP inicial e o final da faixa.');
    }
    if (ini && fim && fim < ini) {
      throw new BadRequestException('O CEP final é menor que o inicial.');
    }
    if (e.codcid != null && e.coduf == null) {
      throw new BadRequestException('Informe a UF da cidade.');
    }
    if (e.codcid != null && e.coduf != null) {
      const cidades = await this.entrega.cidadesDaUf(e.coduf);
      if (!cidades.some((c) => Number(c.codcid) === e.codcid)) {
        throw new BadRequestException(`A cidade ${e.codcid} não é da UF ${e.coduf}.`);
      }
    }
    return t.nomeparc.trim();
  }

  private dados(e: RegraFreteEntrada, alteradoPor?: number | null) {
    return {
      codparctransp: e.codparctransp,
      descricao: e.descricao?.trim() || null,
      modalidade: e.modalidade?.trim() || null,
      coduf: e.coduf ?? null,
      codcid: e.codcid ?? null,
      cep_ini: e.cep_ini ? soDigitos(e.cep_ini) : null,
      cep_fim: e.cep_fim ? soDigitos(e.cep_fim) : null,
      valor_min: e.valor_min ?? 0,
      valor_max: e.valor_max ?? null,
      peso_min: e.peso_min ?? 0,
      peso_max: e.peso_max ?? null,
      valor_fixo: e.valor_fixo ?? 0,
      percentual: e.percentual ?? 0,
      valor_kg: e.valor_kg ?? 0,
      pedagio_100kg: e.pedagio_100kg ?? 0,
      minimo: e.minimo ?? 0,
      gratis_acima: e.gratis_acima ?? null,
      prazo_dias: e.prazo_dias ?? null,
      prioridade: e.prioridade ?? 0,
      padrao: e.padrao ?? false,
      ativo: e.ativo ?? true,
      alterado_por: alteradoPor != null ? BigInt(alteradoPor) : null,
    };
  }
}
