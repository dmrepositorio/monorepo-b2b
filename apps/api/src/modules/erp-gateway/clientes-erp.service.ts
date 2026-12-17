import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { Parceiro } from '../sankhya/sankhya.repository';
import { ConsultaLR, LinhaLR, LoadRecordsService, ParametroLR } from './load-records.service';

export type FiltroClientes = {
  term?: string | null;
  /** Restringe à carteira deste vendedor. */
  codvend?: number | null;
  ativo?: 'S' | 'N' | 'todos';
  tipo?: 'F' | 'J';
  comEmail?: boolean;
  /** Só os clientes em que o vendedor é vendedor ou assessor, mesmo vendo todos. */
  propria?: boolean;
  ordem?: 'az' | 'za' | 'cod';
  pagina?: number;
  limit?: number;
};

/** Cliente com os nomes do endereço (tela de detalhe). */
export type ClienteErp = Parceiro & {
  logradouro: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  codigo_ibge: string | null;
  observacoes: string | null;
};

const MAX_INT = 2_147_483_647;
/** Teto de uma listagem (carga offline do app). */
const MAX_LIMITE = 5000;
/** Quanto tempo vale o "é promotor" lido do ERP. */
const CACHE_PROMOTOR_MS = 5 * 60_000;

const CAMPOS = [
  'CODPARC',
  'NOMEPARC',
  'RAZAOSOCIAL',
  'CGC_CPF',
  'EMAIL',
  'EMAILNFE',
  'CEP',
  'TIPPESSOA',
  'ATIVO',
  'CLIENTE',
  'FORNECEDOR',
  'CODVEND',
  'CODTAB',
  'CODREG',
  'CODCID',
  'CODEND',
  'CODBAI',
  'NUMEND',
  'COMPLEMENTO',
  'TELEFONE',
  'IDENTINSCESTAD',
].join(',');

const COM_ACENTO = 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ';
const SEM_ACENTO = 'AAAAAEEEEIIIIOOOOOUUUUC';
export const semAcentoSql = (expr: string) =>
  `TRANSLATE(UPPER(${expr}), '${COM_ACENTO}', '${SEM_ACENTO}')`;

/** Maiúsculas e sem acento, como o filtro faz no ERP. */
export function normalizar(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const inteiro = (v: string | null): number | null => {
  if (v === null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Linha do loadRecords no formato `Parceiro` que o resto da API já usa. */
export function paraParceiro(l: LinhaLR): Parceiro {
  return {
    codparc: Number(l.CODPARC),
    nomeparc: l.NOMEPARC,
    razaosocial: l.RAZAOSOCIAL,
    cgc_cpf: l.CGC_CPF,
    email: l.EMAIL,
    emailnfe: l.EMAILNFE,
    cep: l.CEP,
    tippessoa: l.TIPPESSOA,
    ativo: l.ATIVO,
    cliente: l.CLIENTE,
    fornecedor: l.FORNECEDOR,
    codvend: inteiro(l.CODVEND),
    codtab: inteiro(l.CODTAB),
    codreg: inteiro(l.CODREG),
    codcid: inteiro(l.CODCID),
    codend: inteiro(l.CODEND),
    codbai: inteiro(l.CODBAI),
    // O ERP guarda o número como texto ("S/N", "182A"): o app e a loja leem texto.
    numend: l.NUMEND as unknown as number | null,
    complemento: l.COMPLEMENTO,
    telefone: l.TELEFONE,
    identinscestad: l.IDENTINSCESTAD,
  };
}

/**
 * Clientes lidos direto do Sankhya por `loadRecords` na API Gateway (o REST
 * de clientes não filtra nada). Nada é copiado para o B2B.
 *
 * Carteira: os clientes em que o vendedor é vendedor (CODVEND) ou assessor
 * (CODASSESSOR). Vê a base inteira quem é promotor no ERP (TGFVEN.TIPVEND =
 * 'P') ou tem "vê todos" marcado no painel (`carteira_vendedores`).
 */
@Injectable()
export class ClientesErpService {
  private promotores = new Map<number, { valor: boolean; vence: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly lr: LoadRecordsService,
  ) {}

  /** Com a API Gateway configurada, os clientes vêm por aqui; sem ela, pelo caminho antigo. */
  emUso(): boolean {
    return this.lr.disponivel;
  }

  /**
   * Página de clientes. `total` é exato quando a lista acaba nesta página;
   * se há mais, é um a mais que o lido (o serviço não conta), e
   * `total_exato` vem false.
   */
  async listar(
    f: FiltroClientes,
  ): Promise<{ items: Parceiro[]; total: number; total_exato: boolean }> {
    const limit = Math.min(Math.max(f.limit ?? 50, 1), MAX_LIMITE);
    const pagina = Math.max(f.pagina ?? 1, 1);
    const inicio = (pagina - 1) * limit;
    const consulta = await this.consulta(f);
    const { linhas, temMais } = await this.lr.faixa(consulta, inicio, limit);
    const items = linhas.map(paraParceiro);
    return {
      items,
      total: inicio + items.length + (temMais ? 1 : 0),
      total_exato: !temMais,
    };
  }

  /** Cliente ativo pelo código (como o caminho antigo), com o endereço por extenso. */
  async porCodigo(codparc: number): Promise<ClienteErp | null> {
    if (!codigoValido(codparc)) return null;
    const l = await this.lr.primeiro({
      entidade: 'Parceiro',
      campos: `${CAMPOS},OBSERVACOES`,
      ligadas: {
        Cidade: 'NOMECID,CODMUNFIS',
        'Cidade.UnidadeFederativa': 'UF',
        Bairro: 'NOMEBAI',
        Endereco: 'NOMEEND',
      },
      expressao: `this.CODPARC = ? AND this.ATIVO = 'S'`,
      parametros: [{ valor: codparc, tipo: 'I' }],
      ordem: 'this.CODPARC',
    });
    if (!l) return null;
    return {
      ...paraParceiro(l),
      logradouro: l.Endereco_NOMEEND ?? null,
      bairro: l.Bairro_NOMEBAI ?? null,
      cidade: l.Cidade_NOMECID ?? null,
      uf: l.Cidade_UnidadeFederativa_UF ?? null,
      codigo_ibge: l.Cidade_CODMUNFIS ?? null,
      observacoes: l.OBSERVACOES ?? null,
    };
  }

  /** O cliente é da carteira do vendedor? Inexistente responde false. */
  async daCarteira(codparc: number, codvend: number): Promise<boolean> {
    if (!codigoValido(codparc)) return false;
    const parametros: ParametroLR[] = [{ valor: codparc, tipo: 'I' }];
    let expressao = 'this.CODPARC = ?';
    if (!(await this.veTodos(codvend))) {
      expressao += ' AND (this.CODVEND = ? OR this.CODASSESSOR = ?)';
      parametros.push({ valor: codvend, tipo: 'I' }, { valor: codvend, tipo: 'I' });
    }
    const l = await this.lr.primeiro({
      entidade: 'Parceiro',
      campos: 'CODPARC',
      expressao,
      parametros,
      ordem: 'this.CODPARC',
    });
    return l !== null;
  }

  /** Cliente pelo CNPJ/CPF (só dígitos), ativo ou não; o ativo primeiro. */
  async porDocumento(documento: string): Promise<Parceiro | null> {
    const d = documento.replace(/\D/g, '');
    if (!d) return null;
    const l = await this.lr.primeiro({
      entidade: 'Parceiro',
      campos: CAMPOS,
      expressao: 'this.CGC_CPF = ?',
      parametros: [{ valor: d, tipo: 'S' }],
      ordem: `CASE WHEN this.ATIVO = 'S' THEN 0 ELSE 1 END, this.CODPARC`,
    });
    return l ? paraParceiro(l) : null;
  }

  /** Vendedor existe e está ativo no ERP. */
  async vendedorAtivo(codvend: number): Promise<boolean> {
    if (!codigoValido(codvend)) return false;
    const l = await this.lr.primeiro({
      entidade: 'Vendedor',
      campos: 'CODVEND',
      expressao: `this.CODVEND = ? AND this.ATIVO = 'S'`,
      parametros: [{ valor: codvend, tipo: 'I' }],
      ordem: 'this.CODVEND',
    });
    return l !== null;
  }

  /** Vê a base inteira: "vê todos" no painel ou promotor no ERP. */
  async veTodos(codvend: number): Promise<boolean> {
    const c = await this.prisma.carteira_vendedores.findUnique({ where: { codvend } });
    if (c?.todos_clientes) return true;
    return this.ehPromotor(codvend);
  }

  /** Vendedores com "vê todos" marcado no painel. */
  async vendedoresComTodos(): Promise<number[]> {
    const linhas = await this.prisma.carteira_vendedores.findMany({
      where: { todos_clientes: true },
      select: { codvend: true },
    });
    return linhas.map((l) => l.codvend);
  }

  async definirTodos(codvend: number, todos: boolean, adminId?: number | bigint | null) {
    const alterado_por = adminId != null ? BigInt(adminId) : null;
    await this.prisma.carteira_vendedores.upsert({
      where: { codvend },
      create: { codvend, todos_clientes: todos, alterado_por },
      update: { todos_clientes: todos, alterado_por, updated_at: new Date() },
    });
    return { codvend, todos_clientes: todos };
  }

  /** TGFVEN.TIPVEND = 'P', lido do ERP e guardado por alguns minutos. */
  private async ehPromotor(codvend: number): Promise<boolean> {
    if (!codigoValido(codvend)) return false;
    const agora = Date.now();
    const cache = this.promotores.get(codvend);
    if (cache && cache.vence > agora) return cache.valor;
    const l = await this.lr.primeiro({
      entidade: 'Vendedor',
      campos: 'CODVEND,TIPVEND',
      expressao: 'this.CODVEND = ?',
      parametros: [{ valor: codvend, tipo: 'I' }],
      ordem: 'this.CODVEND',
    });
    const valor = l?.TIPVEND === 'P';
    this.promotores.set(codvend, { valor, vence: agora + CACHE_PROMOTOR_MS });
    return valor;
  }

  /**
   * Monta o filtro como o caminho antigo. Termo numérico (ou CNPJ/CPF com
   * pontuação): código exato (primeiro na lista) ou documento contendo os
   * dígitos. Texto: todas as palavras, sem acento, em nome e razão social —
   * ou todas no nome da cidade.
   */
  async consulta(f: FiltroClientes): Promise<ConsultaLR> {
    const e: string[] = [`this.CLIENTE = 'S'`];
    const p: ParametroLR[] = [];
    let prefixoOrdem = '';

    if (f.codvend) {
      const todos = !f.propria && (await this.veTodos(f.codvend));
      if (!todos) {
        e.push('(this.CODVEND = ? OR this.CODASSESSOR = ?)');
        p.push({ valor: f.codvend, tipo: 'I' }, { valor: f.codvend, tipo: 'I' });
      }
    }
    if (f.ativo === 'N') e.push(`this.ATIVO = 'N'`);
    else if (f.ativo !== 'todos') e.push(`this.ATIVO = 'S'`);
    if (f.tipo === 'F') e.push(`this.TIPPESSOA = 'F'`);
    else if (f.tipo === 'J') e.push(`NVL(this.TIPPESSOA, 'J') <> 'F'`);
    if (f.comEmail) e.push('TRIM(this.EMAIL) IS NOT NULL');

    const termo = f.term?.trim() ?? '';
    if (termo) {
      const dig = termo.replace(/\D/g, '');
      if (/^[\d.\-/\s]+$/.test(termo) && dig.length > 0) {
        const cod = dig.length <= 10 ? Number(dig) : null;
        if (cod !== null && codigoValido(cod)) {
          e.push('(this.CODPARC = ? OR this.CGC_CPF LIKE ?)');
          p.push({ valor: cod, tipo: 'I' }, { valor: `%${dig}%`, tipo: 'S' });
          // Inteiro já validado: seguro na ordenação, que não aceita parâmetro.
          prefixoOrdem = `CASE WHEN this.CODPARC = ${cod} THEN 0 ELSE 1 END, `;
        } else {
          e.push('this.CGC_CPF LIKE ?');
          p.push({ valor: `%${dig}%`, tipo: 'S' });
        }
      } else {
        const palavras = normalizar(termo).split(' ').filter(Boolean).slice(0, 8);
        if (palavras.length) {
          const nome = semAcentoSql(`NVL(this.RAZAOSOCIAL, '') || ' ' || NVL(this.NOMEPARC, '')`);
          const cidade = semAcentoSql('C.NOMECID');
          const porNome = palavras.map(() => `${nome} LIKE ?`).join(' AND ');
          const porCidade = palavras.map(() => `${cidade} LIKE ?`).join(' AND ');
          e.push(
            `((${porNome}) OR this.CODCID IN (SELECT C.CODCID FROM TSICID C WHERE C.CODCID > 0 AND ${porCidade}))`,
          );
          for (const w of [...palavras, ...palavras]) p.push({ valor: `%${w}%`, tipo: 'S' });
        }
      }
    }

    const ordem =
      f.ordem === 'cod'
        ? 'this.CODPARC ASC'
        : f.ordem === 'za'
          ? 'UPPER(NVL(this.NOMEPARC, this.RAZAOSOCIAL)) DESC NULLS LAST, this.CODPARC DESC'
          : 'UPPER(NVL(this.NOMEPARC, this.RAZAOSOCIAL)) ASC NULLS LAST, this.CODPARC ASC';

    return {
      entidade: 'Parceiro',
      campos: CAMPOS,
      expressao: e.join(' AND '),
      parametros: p,
      ordem: prefixoOrdem + ordem,
    };
  }
}

function codigoValido(n: number): boolean {
  return Number.isInteger(n) && n > 0 && n <= MAX_INT;
}
