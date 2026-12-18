import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export const CATALOGO_CONFIG = {
  /**
   * Locais de estoque que contam como "à venda" (lista de CODLOCAL em JSON).
   * Ausente ou vazio = todos. Substitui o filtro da Social por AD_TIPOLOCAL e
   * AD_LOCAL_VENDAS, que não existem no ERP padrão.
   */
  locaisVenda: 'catalogo_locais_venda',
} as const;

/** Releitura das configurações: mudanças do painel valem em até 1 minuto. */
const VALIDADE_MS = 60_000;
const MAX_LOCAIS = 1_000;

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
