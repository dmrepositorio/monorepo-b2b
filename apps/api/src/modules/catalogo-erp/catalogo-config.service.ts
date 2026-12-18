import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export const CATALOGO_CONFIG = {
  /**
   * Locais de estoque que contam como "à venda" (lista de CODLOCAL em JSON).
   * Ausente ou vazio = todos. Substitui o filtro da Social por AD_TIPOLOCAL e
   * AD_LOCAL_VENDAS, que não existem no ERP padrão.
   */
  locaisVenda: 'catalogo_locais_venda',
  /**
   * Tabela de frete da frota própria para a carga offline do app (JSON).
   * Substitui as tabelas AD_TABFRT/AD_TABFRTCID da Social.
   */
  freteProprio: 'catalogo_frete_proprio',
} as const;

export type FaixaFrete = {
  codcid: number;
  valor_de: number;
  valor_ate: number;
  frete: number;
};

export type FreteProprio = { minimo_nota: number; itens: FaixaFrete[] };

/** Releitura das configurações: mudanças do painel valem em até 1 minuto. */
const VALIDADE_MS = 60_000;
const MAX_LOCAIS = 1_000;
const MAX_FAIXAS = 5_000;

/**
 * Configurações do catálogo que o ERP padrão não tem, guardadas em `settings`.
 */
@Injectable()
export class CatalogoConfigService {
  private locais: { valor: number[] | null; vence: number } | null = null;
  agora = () => Date.now();

  constructor(private readonly prisma: PrismaService) {}

  /** CODLOCAL que contam como estoque à venda; null = todos os locais. */
  async locaisVenda(): Promise<number[] | null> {
    if (this.locais && this.locais.vence > this.agora()) return this.locais.valor;
    const l = await this.prisma.settings.findUnique({
      where: { chave: CATALOGO_CONFIG.locaisVenda },
    });
    const valor = lerLocais(l?.valor ?? null);
    this.locais = { valor, vence: this.agora() + VALIDADE_MS };
    return valor;
  }

  async verLocaisVenda() {
    const locais = await this.locaisVenda();
    return { todos: locais === null, locais: locais ?? [] };
  }

  /** Lista vazia volta para "todos os locais". */
  async salvarLocaisVenda(locais: number[]) {
    if (locais.some((n) => !Number.isInteger(n) || n < 0)) {
      throw new BadRequestException('Locais inválidos: use códigos inteiros.');
    }
    const validos = [...new Set(locais)];
    if (validos.length > MAX_LOCAIS) {
      throw new BadRequestException(`No máximo ${MAX_LOCAIS} locais.`);
    }
    await this.gravar(CATALOGO_CONFIG.locaisVenda, validos.length ? JSON.stringify(validos) : null);
    this.locais = null;
    return this.verLocaisVenda();
  }

  async freteProprio(): Promise<FreteProprio> {
    const l = await this.prisma.settings.findUnique({
      where: { chave: CATALOGO_CONFIG.freteProprio },
    });
    return lerFrete(l?.valor ?? null);
  }

  async salvarFreteProprio(frete: FreteProprio): Promise<FreteProprio> {
    if (!(frete.minimo_nota >= 0)) {
      throw new BadRequestException('Mínimo da nota inválido.');
    }
    if (frete.itens.length > MAX_FAIXAS) {
      throw new BadRequestException(`No máximo ${MAX_FAIXAS} faixas.`);
    }
    for (const f of frete.itens) {
      if (
        !Number.isInteger(f.codcid) ||
        f.codcid <= 0 ||
        !(f.valor_de >= 0) ||
        !(f.valor_ate >= f.valor_de) ||
        !(f.frete >= 0)
      ) {
        throw new BadRequestException(`Faixa inválida para a cidade ${f.codcid}.`);
      }
    }
    const itens = [...frete.itens].sort(
      (a, b) => a.codcid - b.codcid || a.valor_de - b.valor_de,
    );
    const valor = { minimo_nota: frete.minimo_nota, itens };
    await this.gravar(CATALOGO_CONFIG.freteProprio, JSON.stringify(valor));
    return valor;
  }

  private async gravar(chave: string, valor: string | null) {
    await this.prisma.settings.upsert({
      where: { chave },
      create: { chave, valor },
      update: { valor, updated_at: new Date() },
    });
  }
}

export function lerLocais(valor: string | null): number[] | null {
  if (!valor) return null;
  try {
    const lista = JSON.parse(valor);
    if (!Array.isArray(lista)) return null;
    const n = lista.map(Number).filter((x) => Number.isInteger(x) && x >= 0);
    return n.length ? [...new Set(n)] : null;
  } catch {
    return null;
  }
}

export function lerFrete(valor: string | null): FreteProprio {
  const vazio = { minimo_nota: 0, itens: [] };
  if (!valor) return vazio;
  try {
    const d = JSON.parse(valor);
    const itens = Array.isArray(d?.itens) ? d.itens : [];
    return {
      minimo_nota: Number(d?.minimo_nota) || 0,
      itens: itens.map((f: Record<string, unknown>) => ({
        codcid: Number(f.codcid),
        valor_de: Number(f.valor_de) || 0,
        valor_ate: Number(f.valor_ate) || 0,
        frete: Number(f.frete) || 0,
      })),
    };
  } catch {
    return vazio;
  }
}
