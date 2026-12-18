import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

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
 */
export type ConfigFrete = {
  sankhya: boolean;
  rotaSemFormula: 'percentual' | 'valor';
  simulacaoErp: boolean;
  proprio: 'reserva' | 'sempre' | 'desligado';
};

export const CONFIG_FRETE_PADRAO: ConfigFrete = {
  sankhya: true,
  rotaSemFormula: 'percentual',
  simulacaoErp: false,
  proprio: 'reserva',
};

const CHAVE = 'frete_config';
/** Mudanças do painel valem em até 1 minuto nas outras instâncias. */
const VALIDADE_MS = 60_000;

export function lerConfigFrete(valor: string | null | undefined): ConfigFrete {
  if (!valor) return { ...CONFIG_FRETE_PADRAO };
  try {
    const j = JSON.parse(valor) as Partial<ConfigFrete>;
    return {
      sankhya: typeof j.sankhya === 'boolean' ? j.sankhya : CONFIG_FRETE_PADRAO.sankhya,
      rotaSemFormula: j.rotaSemFormula === 'valor' ? 'valor' : 'percentual',
      simulacaoErp: j.simulacaoErp === true,
      proprio: j.proprio === 'sempre' || j.proprio === 'desligado' ? j.proprio : 'reserva',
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

  async salvar(c: ConfigFrete): Promise<ConfigFrete> {
    if (!c.sankhya && c.proprio === 'desligado') {
      throw new BadRequestException(
        'Ligue o frete do Sankhya ou o frete próprio: sem nenhum, o cliente fica sem opção de entrega.',
      );
    }
    const valor = lerConfigFrete(JSON.stringify(c));
    await this.prisma.settings.upsert({
      where: { chave: CHAVE },
      create: { chave: CHAVE, valor: JSON.stringify(valor) },
      update: { valor: JSON.stringify(valor), updated_at: new Date() },
    });
    this.cache = null;
    return valor;
  }
}
