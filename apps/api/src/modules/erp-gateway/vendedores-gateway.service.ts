import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { configGateway } from './gateway-config.store';
import { GatewayClient, GatewayError } from './gateway.client';

export const VENDEDORES_GW = {
  /** Início (ISO) da última rodada que terminou bem: base do `modifiedSince`. */
  marco: 'gw_vendedores_marco',
  /** Fim (ISO) da última carga completa. */
  completa: 'gw_vendedores_completa',
  /** Gateway (ambiente + Client ID) a que o marco se refere. */
  origem: 'gw_vendedores_origem',
  /** Resumo da última rodada (JSON), para o painel depois de reiniciar. */
  ultima: 'gw_vendedores_ultima',
} as const;

/** Carga completa ao menos uma vez por dia, mesmo com o marco. */
const VALIDADE_COMPLETA_MS = 24 * 60 * 60_000;
/** Folga no `modifiedSince`: relógio do ERP e gravações em andamento. */
const FOLGA_MARCO_MS = 5 * 60_000;
/** Consultas `/v1/vendedores/{cod}` ao mesmo tempo. */
const PARALELO = 5;
/** O ERP filtra `modifiedSince` na hora local dele. */
const FUSO_ERP = process.env.GATEWAY_FUSO || 'America/Sao_Paulo';

export const ERRO_TIPO =
  'O Gateway não devolve este vendedor (tipo de vendedor que a API não conhece).';

/** Vendedor como o Gateway devolve (`/v1/vendedores`). */
export type VendedorGw = {
  codigoVendedor: number;
  nome?: string | null;
  ativo?: boolean | null;
  tipo?: number | null;
  email?: string | null;
  codigoEmpresa?: number | null;
  nomeEmpresa?: string | null;
  codigoParceiro?: number | null;
  nomeParceiro?: string | null;
  codigoGerente?: number | null;
  nomeGerente?: string | null;
  codigoCentroResultado?: number | null;
  nomeCentroResultado?: string | null;
  codigoRegiao?: number | null;
  nomeRegiao?: string | null;
};

/** Usuário do Sankhya (`/v1/usuarios`) com o vendedor ligado. */
export type UsuarioGw = {
  codigoUsuario: number;
  nome?: string | null;
  email?: string | null;
  codigoEmpresa?: number | null;
  nomeEmpresa?: string | null;
  codigoVendedor?: number | null;
  nomeVendedor?: string | null;
};

export type StatusVendedores = {
  rodando: boolean;
  tipo: 'completa' | 'alteracoes' | null;
  /** `lista` = /v1/vendedores; `usuarios` = /v1/usuarios + um a um. */
  caminho: 'lista' | 'usuarios' | null;
  iniciado_em: string | null;
  terminado_em: string | null;
  lidos: number;
  ilegiveis: number;
  removidos: number;
  erro: string | null;
};

const STATUS_VAZIO: StatusVendedores = {
  rodando: false,
  tipo: null,
  caminho: null,
  iniciado_em: null,
  terminado_em: null,
  lidos: 0,
  ilegiveis: 0,
  removidos: 0,
  erro: null,
};

export type FiltroVendedores = {
  busca?: string;
  situacao?: 'ativos' | 'inativos' | 'aviso' | 'removidos' | 'todos';
};

/** `DD/MM/AAAA HH:MM` na hora do ERP: o único formato que o filtro aceita. */
export function formatarModifiedSince(d: Date, fuso = FUSO_ERP): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('pt-BR', {
      timeZone: fuso,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

/** Gateway em vigor, como texto; null sem credenciais. */
export function origemGateway(): string | null {
  const c = configGateway();
  return c ? `${c.ambiente}:${c.clientId}` : null;
}

const texto = (v: unknown, max: number) => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s ? s.slice(0, max) : null;
};
const inteiro = (v: unknown) => {
  const n = Number(v);
  return v !== null && v !== '' && Number.isInteger(n) ? n : null;
};

/** Linha do espelho a partir do vendedor do Gateway (e do usuário, se houver). */
export function linhaVendedor(
  v: VendedorGw,
  u: UsuarioGw | undefined,
  origem: string,
): Prisma.erp_vendedoresCreateInput {
  return {
    codvend: Number(v.codigoVendedor),
    origem,
    nome: texto(v.nome, 120) ?? `Vendedor ${v.codigoVendedor}`,
    ativo: v.ativo !== false,
    tipo: inteiro(v.tipo),
    email: texto(v.email, 200),
    codemp: inteiro(v.codigoEmpresa),
    nome_empresa: texto(v.nomeEmpresa, 200),
    codparc: inteiro(v.codigoParceiro),
    nome_parceiro: texto(v.nomeParceiro, 200),
    codger: inteiro(v.codigoGerente),
    nome_gerente: texto(v.nomeGerente, 120),
    codcencus: inteiro(v.codigoCentroResultado),
    nome_cencus: texto(v.nomeCentroResultado, 200),
    codreg: inteiro(v.codigoRegiao),
    nome_regiao: texto(v.nomeRegiao, 200),
    ...dadosUsuario(u),
    erro_leitura: null,
    removido_no_erp: false,
    sincronizado_em: new Date(),
  };
}

function dadosUsuario(u: UsuarioGw | undefined) {
  return {
    codusu: u ? inteiro(u.codigoUsuario) : null,
    nome_usuario: u ? texto(u.nome, 120) : null,
    email_usuario: u ? texto(u.email, 200) : null,
  };
}

/**
 * Espelho dos vendedores do ERP pela API Gateway (REST), na tabela
 * `erp_vendedores`.
 *
 * - **Carga completa** (primeira vez, uma vez por dia, botão do painel ou
 *   quando a busca de alterações falha): tenta `GET /v1/vendedores`. Se der
 *   400 — basta um vendedor com tipo que a API não conhece para a lista
 *   inteira falhar —, junta os códigos de `/v1/usuarios` e os já conhecidos e
 *   busca um a um. Quem também dá 400 sozinho fica com `erro_leitura`, os
 *   dados do usuário e inativo (a API não diz a situação; na dúvida, não
 *   libera acesso). Quem sumiu do ERP fica `removido_no_erp`.
 * - **Alterações** (a cada N minutos): `modifiedSince` desde a última rodada,
 *   com folga. 404 = nada mudou. 400 = cai na carga completa.
 *
 * Limitação: na carga um a um, vendedor sem usuário no Sankhya que nunca
 * apareceu antes não é encontrado; ele entra quando for alterado no ERP.
 */
@Injectable()
export class VendedoresGatewayService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(VendedoresGatewayService.name);
  private timer?: NodeJS.Timeout;
  private execucao: Promise<StatusVendedores> | null = null;
  private status: StatusVendedores = { ...STATUS_VAZIO };

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: GatewayClient,
  ) {}

  /** GATEWAY_VENDEDORES_SYNC_MIN (padrão 15; 0 desliga). Só com Gateway configurado. */
  onModuleInit(): void {
    const v = process.env.GATEWAY_VENDEDORES_SYNC_MIN;
    const minutos = v === undefined || v === '' ? 15 : Number(v);
    if (!(minutos > 0)) return;
    const rodar = () => {
      if (!configGateway()) return;
      this.sincronizar().catch((e: Error) =>
        this.logger.warn(`Sincronização de vendedores falhou: ${e.message}`),
      );
    };
    this.timer = setInterval(rodar, minutos * 60_000);
    this.timer.unref();
    setTimeout(rodar, 90_000).unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  async ver() {
    const origem = origemGateway();
    const ultima = this.status.iniciado_em ? this.status : await this.ultimaGravada();
    const contar = (where: Prisma.erp_vendedoresWhereInput) =>
      origem ? this.prisma.erp_vendedores.count({ where: { origem, ...where } }) : 0;
    const [total, ativos, avisos, removidos, completa] = await Promise.all([
      contar({ removido_no_erp: false }),
      contar({ removido_no_erp: false, ativo: true }),
      contar({ removido_no_erp: false, erro_leitura: { not: null } }),
      contar({ removido_no_erp: true }),
      this.lerChave(VENDEDORES_GW.completa),
    ]);
    return {
      configurado: !!origem,
      total,
      ativos,
      avisos,
      removidos,
      ultima_completa: completa,
      ultima,
    };
  }

  async listar(f: FiltroVendedores = {}) {
    const origem = origemGateway();
    if (!origem) return [];
    const where: Prisma.erp_vendedoresWhereInput = { origem };
    switch (f.situacao ?? 'ativos') {
      case 'ativos':
        Object.assign(where, { removido_no_erp: false, ativo: true });
        break;
      case 'inativos':
        Object.assign(where, { removido_no_erp: false, ativo: false });
        break;
      case 'aviso':
        Object.assign(where, { removido_no_erp: false, erro_leitura: { not: null } });
        break;
      case 'removidos':
        where.removido_no_erp = true;
        break;
    }
    const busca = f.busca?.trim();
    if (busca) {
      const cod = /^\d+$/.test(busca) ? Number(busca) : null;
      where.OR = [
        { nome: { contains: busca, mode: 'insensitive' } },
        { nome_parceiro: { contains: busca, mode: 'insensitive' } },
        { email: { contains: busca, mode: 'insensitive' } },
        ...(cod !== null && cod <= 2_147_483_647 ? [{ codvend: cod }] : []),
      ];
    }
    return this.prisma.erp_vendedores.findMany({ where, orderBy: { nome: 'asc' }, take: 5000 });
  }

  /** Pelo botão do painel: roda em segundo plano e devolve o estado. */
  async iniciar(completa = false) {
    if (!configGateway()) {
      throw new BadRequestException('Configure a API Gateway do Sankhya antes.');
    }
    void this.sincronizar(completa).catch(() => undefined);
    return this.ver();
  }

  /** Uma rodada; quem chama durante outra recebe a mesma. */
  sincronizar(forcarCompleta = false): Promise<StatusVendedores> {
    if (!this.execucao) {
      this.execucao = this.rodar(forcarCompleta).finally(() => {
        this.execucao = null;
      });
    }
    return this.execucao;
  }

  private async rodar(forcarCompleta: boolean): Promise<StatusVendedores> {
    const s: StatusVendedores = {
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
      let feita = false;
      if (marco) {
        s.tipo = 'alteracoes';
        feita = await this.alteracoes(origem, marco, s);
      }
      if (!feita) {
        s.tipo = 'completa';
        s.lidos = s.ilegiveis = 0;
        await this.completa(origem, s);
        await this.salvarChave(VENDEDORES_GW.completa, new Date().toISOString());
        await this.salvarChave(VENDEDORES_GW.origem, origem);
      }
      await this.salvarChave(VENDEDORES_GW.marco, inicio.toISOString());
      this.logger.log(
        `Vendedores (${s.tipo}${s.caminho ? `, ${s.caminho}` : ''}): ${s.lidos} lidos, ` +
          `${s.ilegiveis} com aviso, ${s.removidos} removidos`,
      );
    } catch (e) {
      s.erro = e instanceof Error ? e.message : String(e);
      throw e;
    } finally {
      s.rodando = false;
      s.terminado_em = new Date().toISOString();
      await this.salvarChave(VENDEDORES_GW.ultima, JSON.stringify(s)).catch(() => undefined);
    }
    return s;
  }

  /** false = o Gateway recusou a lista (400): fazer a carga completa. */
  private async alteracoes(origem: string, marco: Date, s: StatusVendedores) {
    const desde = formatarModifiedSince(new Date(marco.getTime() - FOLGA_MARCO_MS));
    const lidos: VendedorGw[] = [];
    try {
      for await (const pag of this.gateway.paginar<VendedorGw>('/v1/vendedores', 'vendedores', {
        modifiedSince: desde,
      })) {
        lidos.push(...pag);
      }
    } catch (e) {
      if (e instanceof GatewayError && e.status === 400) {
        this.logger.warn(`Alterações de vendedores desde ${desde} deram 400; carga completa.`);
        return false;
      }
      throw e;
    }
    s.caminho = 'lista';
    for (const v of lidos.filter((x) => Number(x.codigoVendedor) > 0)) {
      // Mantém o usuário ligado: a busca de alterações não relê /v1/usuarios.
      const { codusu, nome_usuario, email_usuario, ...resto } = linhaVendedor(v, undefined, origem);
      await this.prisma.erp_vendedores.upsert({
        where: { codvend: resto.codvend },
        create: { ...resto, codusu, nome_usuario, email_usuario },
        update: resto,
      });
      s.lidos++;
    }
    return true;
  }

  private async completa(origem: string, s: StatusVendedores) {
    const usuarios = new Map<number, UsuarioGw>();
    for await (const pag of this.gateway.paginar<UsuarioGw>('/v1/usuarios', 'usuarios')) {
      for (const u of pag) {
        const cod = Number(u.codigoVendedor);
        // Mais de um usuário por vendedor: fica o primeiro.
        if (cod > 0 && !usuarios.has(cod)) usuarios.set(cod, u);
      }
    }

    const linhas = new Map<number, Prisma.erp_vendedoresCreateInput>();
    const lista = await this.listaInteira();
    if (lista) {
      s.caminho = 'lista';
      for (const v of lista) {
        const cod = Number(v.codigoVendedor);
        if (cod > 0) linhas.set(cod, linhaVendedor(v, usuarios.get(cod), origem));
      }
    } else {
      s.caminho = 'usuarios';
      const conhecidos = await this.prisma.erp_vendedores.findMany({
        where: { origem, removido_no_erp: false },
        select: { codvend: true, nome: true, codemp: true, nome_empresa: true },
      });
      const anteriores = new Map(conhecidos.map((c) => [c.codvend, c]));
      const codigos = [...new Set([...usuarios.keys(), ...anteriores.keys()])].sort(
        (a, b) => a - b,
      );
      await this.emParalelo(codigos, async (cod) => {
        const u = usuarios.get(cod);
        try {
          const r = await this.gateway.get<{ vendedores?: VendedorGw | VendedorGw[] }>(
            `/v1/vendedores/${cod}`,
          );
          const v = Array.isArray(r?.vendedores) ? r.vendedores[0] : r?.vendedores;
          if (v) linhas.set(cod, linhaVendedor(v, u, origem));
        } catch (e) {
          if (e instanceof GatewayError && e.semRegistros) return;
          if (!(e instanceof GatewayError && e.status === 400)) throw e;
          const antes = anteriores.get(cod);
          linhas.set(cod, {
            codvend: cod,
            origem,
            nome: texto(u?.nomeVendedor, 120) ?? antes?.nome ?? `Vendedor ${cod}`,
            // A API não diz se está ativo: na dúvida, não libera acesso.
            ativo: false,
            codemp: inteiro(u?.codigoEmpresa) ?? antes?.codemp ?? null,
            nome_empresa: texto(u?.nomeEmpresa, 200) ?? antes?.nome_empresa ?? null,
            ...dadosUsuario(u),
            erro_leitura: ERRO_TIPO,
            removido_no_erp: false,
            sincronizado_em: new Date(),
          });
        }
      });
    }

    for (const l of linhas.values()) {
      await this.prisma.erp_vendedores.upsert({
        where: { codvend: l.codvend },
        create: l,
        update: l,
      });
      s.lidos++;
      if (l.erro_leitura) s.ilegiveis++;
    }

    const removidos = await this.prisma.erp_vendedores.updateMany({
      where: { origem, removido_no_erp: false, codvend: { notIn: [...linhas.keys()] } },
      data: { removido_no_erp: true, sincronizado_em: new Date() },
    });
    s.removidos = removidos.count;
    // Espelho de outro Gateway (outra empresa ou ambiente) não vale mais.
    await this.prisma.erp_vendedores.deleteMany({ where: { origem: { not: origem } } });
  }

  /** A lista inteira por `/v1/vendedores`; null se o Gateway der 400. */
  private async listaInteira(): Promise<VendedorGw[] | null> {
    const todos: VendedorGw[] = [];
    try {
      for await (const pag of this.gateway.paginar<VendedorGw>('/v1/vendedores', 'vendedores')) {
        todos.push(...pag);
      }
      return todos;
    } catch (e) {
      if (e instanceof GatewayError && e.status === 400) return null;
      throw e;
    }
  }

  private async emParalelo<T>(itens: T[], f: (x: T) => Promise<void>) {
    let i = 0;
    const trabalhador = async () => {
      while (i < itens.length) await f(itens[i++]);
    };
    await Promise.all(Array.from({ length: Math.min(PARALELO, itens.length) }, trabalhador));
  }

  /** Marco da última rodada, se for deste Gateway e a completa tiver menos de 1 dia. */
  private async marcoValido(origem: string): Promise<Date | null> {
    const linhas = await this.prisma.settings.findMany({
      where: {
        chave: { in: [VENDEDORES_GW.marco, VENDEDORES_GW.completa, VENDEDORES_GW.origem] },
      },
    });
    const v = (k: string) => linhas.find((l) => l.chave === k)?.valor ?? null;
    if (v(VENDEDORES_GW.origem) !== origem) return null;
    const marco = Date.parse(v(VENDEDORES_GW.marco) ?? '');
    const completa = Date.parse(v(VENDEDORES_GW.completa) ?? '');
    if (!marco || !completa) return null;
    if (Date.now() - completa > VALIDADE_COMPLETA_MS) return null;
    return new Date(marco);
  }

  private async ultimaGravada(): Promise<StatusVendedores> {
    try {
      const v = await this.lerChave(VENDEDORES_GW.ultima);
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
