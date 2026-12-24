import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CATALOGO_RECURSOS, ehRecurso, TODOS_RECURSOS, type Recurso } from './recursos.catalog';

/**
 * Chave em `settings` com a lista JSON dos recursos desligados.
 *
 * Fora do catálogo de textos (`settings.catalog.ts`), então o `PATCH /settings`
 * do painel não grava nela: só a rota do admin (`/admin/licenca`).
 */
export const LICENCA_CHAVE = 'licenca_recursos_desligados';

/** Liberar ou cortar um recurso vale em até 30 s em toda a API. */
const VALIDADE_MS = 30_000;

export const MENSAGEM_RECURSO =
  'Este recurso não está liberado para esta empresa. Fale com o fornecedor.';

@Injectable()
export class LicencaService {
  private cache: { desligados: Set<Recurso>; vence: number } | null = null;
  /** Sobe a cada gravação: leitura iniciada antes não regrava cache velho. */
  private geracao = 0;
  agora = () => Date.now();

  constructor(private readonly prisma: PrismaService) {}

  async desligados(): Promise<Set<Recurso>> {
    if (this.cache && this.cache.vence > this.agora()) return this.cache.desligados;
    const geracao = this.geracao;
    const linha = await this.prisma.settings.findUnique({ where: { chave: LICENCA_CHAVE } });
    const desligados = new Set(lerDesligados(linha?.valor ?? null));
    if (geracao === this.geracao) {
      this.cache = { desligados, vence: this.agora() + VALIDADE_MS };
    }
    return desligados;
  }

  async ligado(recurso: Recurso): Promise<boolean> {
    return !(await this.desligados()).has(recurso);
  }

  async exigir(recurso: Recurso): Promise<void> {
    if (!(await this.ligado(recurso))) throw new ForbiddenException(MENSAGEM_RECURSO);
  }

  /** Mapa recurso → ligado, para a loja e o painel esconderem o que não existe. */
  async mapa(): Promise<Record<Recurso, boolean>> {
    const desligados = await this.desligados();
    return Object.fromEntries(TODOS_RECURSOS.map((r) => [r, !desligados.has(r)])) as Record<
      Recurso,
      boolean
    >;
  }

  async ver() {
    const [desligados, empresa, vendedor] = await Promise.all([
      this.desligados(),
      this.prisma.users.count({ where: { role: 'empresa', released: true } }),
      this.prisma.users.count({ where: { role: 'vendedor', released: true } }),
    ]);
    return {
      /** Contas liberadas que perdem o acesso se o recurso do perfil for desligado. */
      contas: { acesso_cliente: empresa, acesso_vendedor: vendedor },
      recursos: CATALOGO_RECURSOS.map((r) => ({
        chave: r.chave,
        nome: r.nome,
        descricao: r.descricao,
        ligado: !desligados.has(r.chave),
      })),
    };
  }

  async salvar(desligados: string[]) {
    const invalidos = desligados.filter((d) => !ehRecurso(d));
    if (invalidos.length) {
      throw new BadRequestException(`Recursos desconhecidos: ${invalidos.join(', ')}`);
    }
    const lista = [...new Set(desligados)].sort();
    const valor = lista.length ? JSON.stringify(lista) : null;
    await this.prisma.settings.upsert({
      where: { chave: LICENCA_CHAVE },
      create: { chave: LICENCA_CHAVE, valor },
      update: { valor, updated_at: new Date() },
    });
    this.geracao++;
    this.cache = null;
    return this.ver();
  }
}

/** JSON inválido ou chave desconhecida não desliga nada. */
export function lerDesligados(valor: string | null): Recurso[] {
  if (!valor) return [];
  try {
    const lista = JSON.parse(valor);
    return Array.isArray(lista) ? [...new Set(lista.filter(ehRecurso))] : [];
  } catch {
    return [];
  }
}
