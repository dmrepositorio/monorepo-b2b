import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { configGateway } from './gateway-config.store';
import { GatewayClient } from './gateway.client';
import { formatarModifiedSince, origemGateway } from './vendedores-gateway.service';

export const CLIENTES_GW = {
  /** Início (ISO) da última rodada que terminou bem: base do `dataHoraAlteracao`. */
  marco: 'gw_clientes_marco',
  /** Fim (ISO) da última carga completa. */
  completa: 'gw_clientes_completa',
  /** Gateway (ambiente + Client ID) a que o marco e a carga completa se referem. */
  origem: 'gw_clientes_origem',
  /** Resumo da última rodada (JSON), para o painel depois de reiniciar. */
  ultima: 'gw_clientes_ultima',
} as const;

/** Carga completa (e a marcação de quem sumiu) uma vez por dia. */
const VALIDADE_COMPLETA_MS = 24 * 60 * 60_000;
/** Folga no filtro de alterações: relógio do ERP e gravações em andamento. */
const FOLGA_MARCO_MS = 5 * 60_000;
/** Páginas pedidas ao mesmo tempo na carga completa (50 clientes cada). */
const PARALELO = 4;
const CAMINHO = '/v1/parceiros/clientes';
/** Ordem fixa: sem ela a paginação pode repetir ou pular clientes. */
const ORDEM = { sort_by: 'codigoCliente', sort_order: 'ASC' } as const;

/** Cliente como o Gateway devolve. Os campos do cadastro vêm em `camposNaoMapeados`. */
export type ClienteGw = {
  codigoCliente: number | string;
  ativo?: boolean | string | null;
  nome?: string | null;
  tipo?: string | null;
  cnpjCpf?: string | null;
  ieRg?: string | null;
  razao?: string | null;
  email?: string | null;
  telefoneDdd?: string | null;
  telefoneNumero?: string | null;
  limiteCredito?: string | number | null;
  endereco?: {
    logradouro?: string | null;
    numero?: string | null;
    complemento?: string | null;
    cep?: string | null;
    latitude?: string | null;
    longitude?: string | null;
    bairro?: { nome?: string | null } | null;
    cidade?: {
      nome?: string | null;
      uf?: string | null;
      camposNaoMapeados?: Record<string, string> | null;
    } | null;
  } | null;
  camposNaoMapeados?: Record<string, string> | null;
};

export type StatusClientes = {
  rodando: boolean;
  tipo: 'completa' | 'alteracoes' | null;
  iniciado_em: string | null;
  terminado_em: string | null;
  lidos: number;
  removidos: number;
  erro: string | null;
};

const STATUS_VAZIO: StatusClientes = {
  rodando: false,
  tipo: null,
  iniciado_em: null,
  terminado_em: null,
  lidos: 0,
  removidos: 0,
  erro: null,
};

const texto = (v: unknown, max: number) => {
  const s = typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
  return s ? s.slice(0, max) : null;
};
const inteiro = (v: unknown) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) && Math.abs(n) <= 2_147_483_647 ? n : null;
};
const sn = (v: unknown) => v === true || v === 'S' || v === 's' || v === 'true';
const digitos = (v: unknown, max: number) => {
  const s = typeof v === 'string' ? v.replace(/\D/g, '') : '';
  return s ? s.slice(0, max) : null;
};

/** Maiúsculas e sem acento: é como a busca compara. */
export function normalizar(s: string | null | undefined): string {
  return (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** "18/06/2024 16:09:17" (hora do ERP) → Date; null se não der. */
function dataErp(v: unknown): Date | null {
  const m = typeof v === 'string' && v.match(/^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  const d = new Date(
    Date.UTC(+m[3], +m[2] - 1, +m[1], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)),
  );
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Linha do espelho a partir do cliente do Gateway. */
export function linhaCliente(c: ClienteGw, origem: string): Prisma.erp_clientesCreateInput {
  const raw = c.camposNaoMapeados ?? {};
  const end = c.endereco ?? {};
  const cid = end.cidade ?? {};
  const cidRaw = cid.camposNaoMapeados ?? {};
  const codparc = Number(c.codigoCliente);

  const nomeparc = texto(raw.NOMEPARC ?? c.nome, 200);
  const razaosocial = texto(raw.RAZAOSOCIAL ?? c.razao, 200);
  const cgc = digitos(raw.CGC_CPF ?? c.cnpjCpf, 20);
  const cidade = texto(cid.nome, 100);
  const tipo = texto(raw.TIPPESSOA ?? c.tipo, 2)?.toUpperCase() ?? null;
  const ativo = raw.ATIVO !== undefined ? sn(raw.ATIVO) : c.ativo !== false && c.ativo !== 'false';
  const limite = Number(raw.LIMCRED ?? c.limiteCredito);

  return {
    codparc,
    origem,
    nomeparc,
    razaosocial,
    cgc_cpf: cgc,
    tippessoa: tipo === 'PF' ? 'F' : tipo === 'PJ' ? 'J' : tipo ? tipo.slice(0, 1) : null,
    ativo,
    cliente: raw.CLIENTE !== undefined ? sn(raw.CLIENTE) : true,
    fornecedor: sn(raw.FORNECEDOR),
    bloqueado: sn(raw.BLOQUEAR),
    email: texto(raw.EMAIL ?? c.email, 200),
    emailnfe: texto(raw.EMAILNFE, 300),
    telefone: texto(raw.TELEFONE ?? c.telefoneNumero, 30),
    identinscestad: texto(raw.IDENTINSCESTAD ?? c.ieRg, 30),
    codvend: inteiro(raw.CODVEND) || null,
    codassessor: inteiro(raw.CODASSESSOR) || null,
    codtab: inteiro(raw.CODTAB),
    codreg: inteiro(raw.CODREG),
    codemppref: inteiro(raw.CODEMPPREF) || null,
    limite_credito: Number.isFinite(limite) ? limite : null,
    cep: digitos(raw.CEP ?? end.cep, 10),
    codend: inteiro(raw.CODEND),
    codbai: inteiro(raw.CODBAI),
    codcid: inteiro(raw.CODCID ?? cidRaw.CODCID),
    numend: texto(raw.NUMEND ?? end.numero, 20),
    complemento: texto(raw.COMPLEMENTO ?? end.complemento, 100),
    logradouro: texto(end.logradouro, 150),
    bairro: texto(end.bairro?.nome, 100),
    cidade,
    uf: texto(cid.uf ?? cidRaw.UnidadeFederativa_UF, 2)?.toUpperCase() ?? null,
    codigo_ibge: digitos(cidRaw.CODMUNFIS, 10),
    latitude: texto(raw.LATITUDE ?? end.latitude, 30),
    longitude: texto(raw.LONGITUDE ?? end.longitude, 30),
    observacoes: texto(raw.OBSERVACOES, 4000),
    alterado_no_erp: dataErp(raw.DTALTER),
    busca: normalizar([razaosocial, nomeparc, cidade, cgc].filter(Boolean).join(' ')),
    nome_ordem: normalizar(nomeparc ?? razaosocial).slice(0, 200),
    removido_no_erp: false,
    sincronizado_em: new Date(),
  };
}

/**
 * Espelho dos clientes do ERP pela API Gateway (REST), na tabela
 * `erp_clientes`. É dele que saem a busca, a lista e a carteira.
 *
 * - **Carga completa** (primeira vez, uma vez por dia ou pelo painel): todas
 *   as páginas de `GET /v1/parceiros/clientes`, em ordem de código. Quem não
 *   veio fica `removido_no_erp`.
 * - **Alterações** (a cada N minutos e logo depois de o B2B gravar um
 *   cliente): `dataHoraAlteracao` desde a última rodada, com folga.
 *
 * O espelho só passa a valer para a busca depois da primeira carga completa
 * deste Gateway ({@link pronto}); até lá o B2B segue pelo caminho antigo.
 */
@Injectable()
export class ClientesGatewayService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ClientesGatewayService.name);
  private timer?: NodeJS.Timeout;
  private execucao: Promise<StatusClientes> | null = null;
  private status: StatusClientes = { ...STATUS_VAZIO };
  /** Cache curto de {@link pronto}: é consultado a cada busca. */
  private prontoCache: { origem: string | null; valor: boolean; ate: number } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: GatewayClient,
  ) {}

  /** GATEWAY_CLIENTES_SYNC_MIN (padrão 10; 0 desliga). Só com Gateway configurado. */
  onModuleInit(): void {
    const v = process.env.GATEWAY_CLIENTES_SYNC_MIN;
    const minutos = v === undefined || v === '' ? 10 : Number(v);
    if (!(minutos > 0)) return;
    const rodar = () => {
      if (!configGateway()) return;
      this.sincronizar().catch((e: Error) =>
        this.logger.warn(`Sincronização de clientes falhou: ${e.message}`),
      );
    };
    this.timer = setInterval(rodar, minutos * 60_000);
    this.timer.unref();
    setTimeout(rodar, 120_000).unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  /**
   * Origem do espelho, se ele já pode responder pela busca: Gateway
   * configurado e uma carga completa dele terminada.
   */
  async pronto(): Promise<string | null> {
    const origem = origemGateway();
    if (!origem) return null;
    const agora = Date.now();
    const c = this.prontoCache;
    if (c && c.origem === origem && c.ate > agora) return c.valor ? origem : null;
    const linhas = await this.prisma.settings.findMany({
      where: { chave: { in: [CLIENTES_GW.completa, CLIENTES_GW.origem] } },
    });
    const v = (k: string) => linhas.find((l) => l.chave === k)?.valor ?? null;
    const valor = v(CLIENTES_GW.origem) === origem && !!v(CLIENTES_GW.completa);
    this.prontoCache = { origem, valor, ate: agora + 30_000 };
    return valor ? origem : null;
  }

  async ver() {
    const origem = origemGateway();
    const ultima = this.status.iniciado_em ? this.status : await this.ultimaGravada();
    const contar = (where: Prisma.erp_clientesWhereInput) =>
      origem ? this.prisma.erp_clientes.count({ where: { origem, ...where } }) : 0;
    const [total, ativos, removidos, completa, pronto] = await Promise.all([
      contar({ removido_no_erp: false }),
      contar({ removido_no_erp: false, ativo: true }),
      contar({ removido_no_erp: true }),
      this.lerChave(CLIENTES_GW.completa),
      this.pronto(),
    ]);
    return {
      configurado: !!origem,
      em_uso: !!pronto,
      total,
      ativos,
      removidos,
      ultima_completa: completa,
      ultima,
    };
  }

  /** Pelo botão do painel: roda em segundo plano e devolve o estado. */
  async iniciar(completa = false) {
    if (!configGateway()) {
      throw new BadRequestException('Configure a API Gateway do Sankhya antes.');
    }
    void this.sincronizar(completa).catch(() => undefined);
    return this.ver();
  }

  /**
   * Depois de o B2B gravar um cliente: traz as alterações recentes para a
   * busca achar o cliente na hora. Nunca lança; espera no máximo `ms`.
   */
  async atualizarAgora(ms = 15_000): Promise<void> {
    if (!(await this.pronto())) return;
    const rodada = this.sincronizar().catch(() => undefined);
    await Promise.race([rodada, new Promise((r) => setTimeout(r, ms).unref())]);
  }

  /** Uma rodada; quem chama durante outra recebe a mesma. */
  sincronizar(forcarCompleta = false): Promise<StatusClientes> {
    if (!this.execucao) {
      this.execucao = this.rodar(forcarCompleta).finally(() => {
        this.execucao = null;
      });
    }
    return this.execucao;
  }

  private async rodar(forcarCompleta: boolean): Promise<StatusClientes> {
    const s: StatusClientes = {
      ...STATUS_VAZIO,
      rodando: true,
      iniciado_em: new Date().toISOString(),
    };
    this.status = s;
    const inicio = new Date();

    try {
      const origem = origemGateway();
      if (!origem) throw new Error('API Gateway do Sankhya não configurada.');

      const marco = forcarCompleta ? null : await this.marcoValido(origem);
      if (marco) {
        s.tipo = 'alteracoes';
        await this.alteracoes(origem, marco, s);
      } else {
        s.tipo = 'completa';
        await this.completa(origem, s);
        await this.salvarChave(CLIENTES_GW.completa, new Date().toISOString());
        await this.salvarChave(CLIENTES_GW.origem, origem);
        this.prontoCache = null;
      }
      await this.salvarChave(CLIENTES_GW.marco, inicio.toISOString());
      this.logger.log(`Clientes (${s.tipo}): ${s.lidos} lidos, ${s.removidos} removidos`);
    } catch (e) {
      s.erro = e instanceof Error ? e.message : String(e);
      throw e;
    } finally {
      s.rodando = false;
      s.terminado_em = new Date().toISOString();
      await this.salvarChave(CLIENTES_GW.ultima, JSON.stringify(s)).catch(() => undefined);
    }
    return s;
  }

  private async alteracoes(origem: string, marco: Date, s: StatusClientes) {
    const desde = formatarModifiedSince(new Date(marco.getTime() - FOLGA_MARCO_MS));
    for await (const pag of this.gateway.paginar<ClienteGw>(CAMINHO, 'clientes', {
      ...ORDEM,
      dataHoraAlteracao: desde,
    })) {
      await this.gravar(pag, origem, s);
    }
  }

  private async completa(origem: string, s: StatusClientes) {
    const vistos = new Set<number>();
    let proxima = 0;
    let fim = false;
    // Páginas em paralelo: cada trabalhador pega a próxima até uma vir vazia.
    const trabalhador = async () => {
      while (!fim) {
        const page = proxima++;
        let r: { itens: ClienteGw[]; temMais: boolean };
        try {
          r = await this.gateway.listar<ClienteGw>(CAMINHO, 'clientes', { ...ORDEM, page });
        } catch (e) {
          fim = true;
          throw e;
        }
        const { itens, temMais } = r;
        if (!itens.length || !temMais) fim = true;
        for (const c of itens) vistos.add(Number(c.codigoCliente));
        await this.gravar(itens, origem, s);
      }
    };
    await Promise.all(Array.from({ length: PARALELO }, trabalhador));

    if (vistos.size === 0) {
      // Lista vazia é mais provável falha do Gateway do que base sem clientes.
      throw new Error('O Gateway não devolveu nenhum cliente; espelho mantido.');
    }
    const removidos = await this.prisma.erp_clientes.updateMany({
      where: { origem, removido_no_erp: false, codparc: { notIn: [...vistos] } },
      data: { removido_no_erp: true, sincronizado_em: new Date() },
    });
    s.removidos = removidos.count;
    // Espelho de outro Gateway (outra empresa ou ambiente) não vale mais.
    await this.prisma.erp_clientes.deleteMany({ where: { origem: { not: origem } } });
  }

  private async gravar(itens: ClienteGw[], origem: string, s: StatusClientes) {
    const linhas = itens
      .filter((c) => Number(c.codigoCliente) > 0)
      .map((c) => linhaCliente(c, origem));
    if (!linhas.length) return;
    await this.prisma.$transaction(
      linhas.map((l) =>
        this.prisma.erp_clientes.upsert({
          where: { codparc: l.codparc },
          create: l,
          update: l,
        }),
      ),
    );
    s.lidos += linhas.length;
  }

  /** Marco da última rodada, se for deste Gateway e a completa tiver menos de 1 dia. */
  private async marcoValido(origem: string): Promise<Date | null> {
    const linhas = await this.prisma.settings.findMany({
      where: {
        chave: { in: [CLIENTES_GW.marco, CLIENTES_GW.completa, CLIENTES_GW.origem] },
      },
    });
    const v = (k: string) => linhas.find((l) => l.chave === k)?.valor ?? null;
    if (v(CLIENTES_GW.origem) !== origem) return null;
    const marco = Date.parse(v(CLIENTES_GW.marco) ?? '');
    const completa = Date.parse(v(CLIENTES_GW.completa) ?? '');
    if (!marco || !completa) return null;
    if (Date.now() - completa > VALIDADE_COMPLETA_MS) return null;
    return new Date(marco);
  }

  private async ultimaGravada(): Promise<StatusClientes> {
    try {
      const v = await this.lerChave(CLIENTES_GW.ultima);
      return v ? { ...STATUS_VAZIO, ...JSON.parse(v), rodando: false } : { ...STATUS_VAZIO };
    } catch {
      return { ...STATUS_VAZIO };
    }
  }

  private async lerChave(chave: string) {
    const l = await this.prisma.settings.findUnique({ where: { chave } });
    return l?.valor ?? null;
  }

  private async salvarChave(chave: string, valor: string) {
    await this.prisma.settings.upsert({
      where: { chave },
      create: { chave, valor },
      update: { valor, updated_at: new Date() },
    });
  }
}
