import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export const MES_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Teto da coluna NUMERIC(14, 2). */
const VALOR_MAXIMO = 999_999_999_999.99;

export type MetaCadastrada = { codvend: number; mes: string; valor: number };

/**
 * Metas de venda por vendedor e mês, cadastradas no B2B (tabela
 * `metas_vendedores`). Substituem a meta da Social no ERP, que o Sankhya
 * padrão não tem.
 */
@Injectable()
export class MetasService {
  constructor(private readonly prisma: PrismaService) {}

  /** Valor da meta do vendedor no mês, ou null se não foi cadastrada. */
  async valor(codvend: number, mes: string): Promise<number | null> {
    const linha = await this.prisma.metas_vendedores.findUnique({
      where: { codvend_mes: { codvend, mes } },
      select: { valor: true },
    });
    return linha ? Number(linha.valor) : null;
  }

  /** Metas de um mês (todos os vendedores) ou de um vendedor (todos os meses). */
  async listar(f: { mes?: string; codvend?: number }): Promise<MetaCadastrada[]> {
    if (f.mes !== undefined) validarMes(f.mes);
    const linhas = await this.prisma.metas_vendedores.findMany({
      where: {
        ...(f.mes !== undefined ? { mes: f.mes } : {}),
        ...(f.codvend !== undefined ? { codvend: f.codvend } : {}),
      },
      orderBy: [{ mes: 'desc' }, { codvend: 'asc' }],
      take: 2000,
    });
    return linhas.map((l) => ({ codvend: l.codvend, mes: l.mes, valor: Number(l.valor) }));
  }

  async definir(
    codvend: number,
    mes: string,
    valor: number,
    adminId?: number | bigint | null,
  ): Promise<MetaCadastrada> {
    validarMes(mes);
    if (!Number.isInteger(codvend) || codvend <= 0) {
      throw new BadRequestException('Vendedor inválido.');
    }
    if (!Number.isFinite(valor) || valor < 0 || valor > VALOR_MAXIMO) {
      throw new BadRequestException('Valor da meta inválido.');
    }
    const centavos = Math.round(valor * 100) / 100;
    const alterado_por = adminId != null ? BigInt(adminId) : null;
    await this.prisma.metas_vendedores.upsert({
      where: { codvend_mes: { codvend, mes } },
      create: { codvend, mes, valor: centavos, alterado_por },
      update: { valor: centavos, alterado_por, updated_at: new Date() },
    });
    return { codvend, mes, valor: centavos };
  }

  async remover(codvend: number, mes: string): Promise<{ removida: boolean }> {
    validarMes(mes);
    const r = await this.prisma.metas_vendedores.deleteMany({ where: { codvend, mes } });
    return { removida: r.count > 0 };
  }
}

function validarMes(mes: string) {
  if (typeof mes !== 'string' || !MES_REGEX.test(mes)) {
    throw new BadRequestException('Mês inválido. Use o formato AAAA-MM (ex.: 2026-11).');
  }
}
