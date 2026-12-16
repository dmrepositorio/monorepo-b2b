import { Injectable } from '@nestjs/common';
import type { erp_clientes, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { Parceiro } from '../sankhya/sankhya.repository';
import { ClientesGatewayService, normalizar } from './clientes-gateway.service';

export type FiltroClientes = {
  term?: string | null;
  /** Restringe à carteira deste vendedor. */
  codvend?: number | null;
  ativo?: 'S' | 'N' | 'todos';
  tipo?: 'F' | 'J';
  comEmail?: boolean;
  /** Só os clientes em que o vendedor é vendedor ou assessor, mesmo com `todos_clientes`. */
  propria?: boolean;
  ordem?: 'az' | 'za' | 'cod';
  pagina?: number;
  limit?: number;
};

/** Cliente do espelho com os nomes do endereço (tela de detalhe). */
export type ClienteEspelho = Parceiro & {
  logradouro: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  codigo_ibge: string | null;
  observacoes: string | null;
  latitude: string | null;
  longitude: string | null;
};

const MAX_INT = 2_147_483_647;

/** Linha do espelho no formato `Parceiro` que o resto da API já usa. */
export function paraParceiro(c: erp_clientes): ClienteEspelho {
  return {
    codparc: c.codparc,
    nomeparc: c.nomeparc,
    razaosocial: c.razaosocial,
    cgc_cpf: c.cgc_cpf,
    email: c.email,
    emailnfe: c.emailnfe,
    cep: c.cep,
    tippessoa: c.tippessoa,
    ativo: c.ativo ? 'S' : 'N',
    cliente: c.cliente ? 'S' : 'N',
    fornecedor: c.fornecedor ? 'S' : 'N',
    codvend: c.codvend,
    codtab: c.codtab,
    codreg: c.codreg,
    codcid: c.codcid,
    codend: c.codend,
    codbai: c.codbai,
    // O ERP guarda o número como texto ("S/N", "182A"): o app e a loja leem texto.
    numend: c.numend as unknown as number | null,
    complemento: c.complemento,
    telefone: c.telefone,
    identinscestad: c.identinscestad,
    logradouro: c.logradouro,
    bairro: c.bairro,
    cidade: c.cidade,
    uf: c.uf,
    codigo_ibge: c.codigo_ibge,
    observacoes: c.observacoes,
    latitude: c.latitude,
    longitude: c.longitude,
  };
}

/**
 * Consultas de clientes no espelho (`erp_clientes`), com a carteira do B2B.
 *
 * Carteira: os clientes em que o vendedor é vendedor (CODVEND) ou assessor
 * (CODASSESSOR) no ERP; com `todos_clientes` na `carteira_vendedores`, a base
 * inteira.
 *
 * Todo método recebe a origem devolvida por {@link ClientesGatewayService.pronto}:
 * quem chama decide se usa o espelho ou o caminho antigo.
 */
@Injectable()
export class ClientesEspelhoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: ClientesGatewayService,
  ) {}

  /** Origem do espelho em uso, ou null (usar o caminho antigo). */
  emUso(): Promise<string | null> {
    return this.sync.pronto();
  }

  async listar(origem: string, f: FiltroClientes): Promise<{ items: Parceiro[]; total: number }> {
    const limit = Math.min(Math.max(f.limit ?? 50, 1), 5000);
    const pagina = Math.max(f.pagina ?? 1, 1);
    const { where, exato } = await this.filtros(origem, f);
    const orderBy: Prisma.erp_clientesOrderByWithRelationInput[] =
      f.ordem === 'cod'
        ? [{ codparc: 'asc' }]
        : f.ordem === 'za'
          ? [{ nome_ordem: 'desc' }, { codparc: 'desc' }]
          : [{ nome_ordem: 'asc' }, { codparc: 'asc' }];

    // Código exato na frente, como no ERP: busca "123" traz o cliente 123 primeiro.
    const primeiro =
      exato !== null && pagina === 1
        ? await this.prisma.erp_clientes.findFirst({ where: { AND: [where, { codparc: exato }] } })
        : null;
    const semExato: Prisma.erp_clientesWhereInput =
      exato !== null ? { AND: [where, { codparc: { not: exato } }] } : where;
    const comExato = exato !== null
      ? await this.prisma.erp_clientes.count({ where: { AND: [where, { codparc: exato }] } })
      : 0;

    const skip = Math.max((pagina - 1) * limit - comExato, 0);
    const take = primeiro ? limit - 1 : limit;
    const [total, linhas] = await Promise.all([
      this.prisma.erp_clientes.count({ where }),
      take > 0
        ? this.prisma.erp_clientes.findMany({ where: semExato, orderBy, skip, take })
        : Promise.resolve([]),
    ]);
    const items = (primeiro ? [primeiro, ...linhas] : linhas).map(paraParceiro);
    return { items, total };
  }

  /** Cliente ativo pelo código (como o caminho antigo), com o endereço por extenso. */
  async porCodigo(origem: string, codparc: number): Promise<ClienteEspelho | null> {
    if (!Number.isInteger(codparc) || codparc <= 0 || codparc > MAX_INT) return null;
    const c = await this.prisma.erp_clientes.findFirst({
      where: { codparc, origem, removido_no_erp: false, ativo: true },
    });
    return c ? paraParceiro(c) : null;
  }

  /** O cliente é da carteira do vendedor? Inexistente responde false. */
  async daCarteira(origem: string, codparc: number, codvend: number): Promise<boolean> {
    if (!Number.isInteger(codparc) || codparc <= 0 || codparc > MAX_INT) return false;
    const where: Prisma.erp_clientesWhereInput = { codparc, origem, removido_no_erp: false };
    if (!(await this.veTodos(codvend))) {
      where.OR = [{ codvend }, { codassessor: codvend }];
    }
    return (await this.prisma.erp_clientes.count({ where })) > 0;
  }

  /** Cliente pelo CNPJ/CPF (só dígitos), ativo ou não. */
  async porDocumento(origem: string, documento: string): Promise<Parceiro | null> {
    const d = documento.replace(/\D/g, '');
    if (!d) return null;
    const c = await this.prisma.erp_clientes.findFirst({
      where: { origem, cgc_cpf: d, removido_no_erp: false },
      orderBy: [{ ativo: 'desc' }, { codparc: 'asc' }],
    });
    return c ? paraParceiro(c) : null;
  }

  async veTodos(codvend: number): Promise<boolean> {
    const c = await this.prisma.carteira_vendedores.findUnique({ where: { codvend } });
    return c?.todos_clientes === true;
  }

  /** Vendedores que veem todos os clientes. */
  async vendedoresComTodos(): Promise<number[]> {
    const linhas = await this.prisma.carteira_vendedores.findMany({
      where: { todos_clientes: true },
      select: { codvend: true },
    });
    return linhas.map((l) => l.codvend);
  }

  async definirTodos(codvend: number, todos: boolean, adminId?: number | bigint | null) {
    await this.prisma.carteira_vendedores.upsert({
      where: { codvend },
      create: {
        codvend,
        todos_clientes: todos,
        alterado_por: adminId != null ? BigInt(adminId) : null,
      },
      update: {
        todos_clientes: todos,
        alterado_por: adminId != null ? BigInt(adminId) : null,
        updated_at: new Date(),
      },
    });
    return { codvend, todos_clientes: todos };
  }

  /** Quantos clientes ativos cada vendedor tem na carteira (CODVEND ou assessor). */
  async totaisCarteira(origem: string): Promise<Map<number, number>> {
    const [porVend, porAssessor] = await Promise.all([
      this.prisma.erp_clientes.groupBy({
        by: ['codvend'],
        where: { origem, removido_no_erp: false, ativo: true, codvend: { not: null } },
        _count: { _all: true },
      }),
      this.prisma.erp_clientes.groupBy({
        by: ['codassessor'],
        where: {
          origem,
          removido_no_erp: false,
          ativo: true,
          codassessor: { not: null },
        },
        _count: { _all: true },
      }),
    ]);
    const m = new Map<number, number>();
    for (const r of porVend) m.set(r.codvend!, (m.get(r.codvend!) ?? 0) + r._count._all);
    for (const r of porAssessor) {
      m.set(r.codassessor!, (m.get(r.codassessor!) ?? 0) + r._count._all);
    }
    return m;
  }

  /**
   * Monta o filtro. Termo numérico (ou CNPJ/CPF com pontuação): código exato
   * ou documento contendo os dígitos. Texto: todas as palavras, em qualquer
   * ordem, em nome, razão social, cidade ou documento, sem acento.
   */
  private async filtros(
    origem: string,
    f: FiltroClientes,
  ): Promise<{ where: Prisma.erp_clientesWhereInput; exato: number | null }> {
    const e: Prisma.erp_clientesWhereInput[] = [
      { origem, removido_no_erp: false, cliente: true },
    ];
    let exato: number | null = null;

    if (f.codvend) {
      const todos = !f.propria && (await this.veTodos(f.codvend));
      if (!todos) e.push({ OR: [{ codvend: f.codvend }, { codassessor: f.codvend }] });
    }
    if (f.ativo === 'N') e.push({ ativo: false });
    else if (f.ativo !== 'todos') e.push({ ativo: true });
    if (f.tipo === 'F') e.push({ tippessoa: 'F' });
    else if (f.tipo === 'J') e.push({ OR: [{ tippessoa: null }, { tippessoa: { not: 'F' } }] });
    if (f.comEmail) e.push({ AND: [{ email: { not: null } }, { email: { not: '' } }] });

    const termo = f.term?.trim() ?? '';
    if (termo) {
      const dig = termo.replace(/\D/g, '');
      if (/^[\d.\-/\s]+$/.test(termo) && dig.length > 0) {
        const cod = dig.length <= 10 ? Number(dig) : null;
        if (cod !== null && cod <= MAX_INT) {
          exato = cod;
          e.push({ OR: [{ codparc: cod }, { cgc_cpf: { contains: dig } }] });
        } else {
          e.push({ cgc_cpf: { contains: dig } });
        }
      } else {
        const palavras = normalizar(termo).split(' ').filter(Boolean).slice(0, 8);
        for (const p of palavras) e.push({ busca: { contains: p } });
      }
    }
    return { where: { AND: e }, exato };
  }
}
