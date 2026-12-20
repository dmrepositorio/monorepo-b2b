import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ComercialErpService } from '../erp-gateway/comercial-erp.service';
import { definirEmpresaPadraoPainel, empresaPadraoPainel } from './erp-config.store';

export const ERP = {
  codemp: 'empresa_padrao_codemp',
} as const;

export type SalvarErp = { codemp?: number | null };

/**
 * Empresa padrão do ERP pelo painel. A conexão é a da API Gateway
 * (GatewayPainelService); aqui só fica o CODEMP que o login, o acesso e o
 * catálogo público usam quando o vendedor não tem empresa.
 */
@Injectable()
export class ErpPainelService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly comercial: ComercialErpService,
  ) {}

  async onModuleInit() {
    await this.carregar();
  }

  /** Lê o painel do banco e aplica. */
  async carregar() {
    const linha = await this.prisma.settings.findUnique({ where: { chave: ERP.codemp } });
    const n = Number(linha?.valor?.trim());
    definirEmpresaPadraoPainel(Number.isInteger(n) && n > 0 ? n : null);
  }

  /** A empresa gravada no painel; null quando vale o `.env` ou o padrão 1. */
  ver(): { codemp: number | null } {
    return { codemp: empresaPadraoPainel() };
  }

  /**
   * Grava a empresa padrão. Null apaga a do painel. A empresa precisa existir
   * no ERP: a conferência é pelo REST `/v1/empresas` da API Gateway.
   */
  async salvar(dados: SalvarErp): Promise<{ codemp: number | null }> {
    if (dados.codemp === undefined) return this.ver();
    const n = dados.codemp === null ? null : Number(dados.codemp);
    if (n !== null && !(Number.isInteger(n) && n > 0 && n <= 99999)) {
      throw new BadRequestException('Código da empresa inválido.');
    }

    if (n !== null) {
      // Erro do Gateway sobe para o filtro (504/503/502), sem gravar.
      const empresas = await this.comercial.empresas();
      if (!empresas.some((e) => e.codemp === n)) {
        throw new BadRequestException(`A empresa ${n} não existe no ERP.`);
      }
      await this.prisma.settings.upsert({
        where: { chave: ERP.codemp },
        create: { chave: ERP.codemp, valor: String(n) },
        update: { valor: String(n), updated_at: new Date() },
      });
    } else {
      await this.prisma.settings.deleteMany({ where: { chave: ERP.codemp } });
    }

    await this.carregar();
    return this.ver();
  }
}
