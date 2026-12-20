import { Injectable, Optional } from '@nestjs/common';
import type { CidadeRegiaoFrete, Local, RotaFreteErp } from '../carrier/calculo-frete';
import { GatewayClient } from './gateway.client';
import { LinhaLR, LoadRecordsService } from './load-records.service';

/**
 * Simulação de frete do próprio Sankhya (Central de Vendas » Simular frete),
 * pela API Gateway com o token OAuth, nunca por JSESSIONID. Calcula e não
 * grava (SimulacaoFrete.calcularMenoresPrecos do ERP 4.14). Precisa do
 * pedido no ERP: lê cliente, empresa, valor e peso da nota.
 */
export const SERVICO_SIMULAR_FRETE =
  '/gateway/v1/mgecom/service.sbr?serviceName=CACSP.simularFreteNota&outputType=json';

/** Uma transportadora da simulação do ERP, com a tabela de menor frete dela. */
export type FreteSimuladoErp = {
  codparc: number;
  nome: string;
  nucfr: number;
  tabela: string;
  vlrfrete: number;
  tempo: number;
  unidtempo: string | null;
  eventos: { codevento: number; descricao: string; valor: number; formula: string | null }[];
};

export type SimulacaoFreteErp =
  | { ok: true; fretes: FreteSimuladoErp[] }
  | { ok: false; erro: string };

type No = Record<string, unknown> | undefined;
const lista = (x: unknown): No[] => {
  const e = (x as { entities?: { entity?: unknown } } | undefined)?.entities?.entity;
  if (!e) return [];
  return (Array.isArray(e) ? e : [e]) as No[];
};
const txt = (n: No, campo: string): string | null => {
  const v = (n?.[campo] as { $?: unknown } | undefined)?.$;
  return v == null ? null : String(v);
};

/** Lê a resposta do `CACSP.simularFreteNota` (JSON do Gateway). */
export function lerSimulacaoFrete(resposta: {
  status?: string;
  statusMessage?: string;
  responseBody?: unknown;
}): SimulacaoFreteErp {
  if (resposta?.status !== '1') {
    return { ok: false, erro: (resposta?.statusMessage ?? 'resposta inválida do ERP').trim() };
  }
  const corpo = resposta.responseBody as { TABELA_FRETE?: unknown } | undefined;
  const fretes: FreteSimuladoErp[] = [];
  for (const t of lista(corpo?.TABELA_FRETE)) {
    const eventos = lista(t?.EVENTO_FRETE);
    const principal = eventos[0];
    for (const tr of lista(t?.TRANSPORTADORA)) {
      fretes.push({
        codparc: int(txt(tr, 'CODPARC')),
        nome: (txt(tr, 'NOMEPARC') ?? '').trim(),
        nucfr: int(txt(t, 'NUCFR')),
        tabela: (txt(t, 'DESCRCALCFRET') ?? '').trim(),
        vlrfrete: Math.round(Number(txt(t, 'VLRFRETE') ?? 0) * 100) / 100,
        tempo: Number(txt(principal, 'TEMPO') ?? 0) || 0,
        unidtempo: txt(principal, 'UNIDTEMPO'),
        eventos: eventos.map((e) => ({
          codevento: int(txt(e, 'CODEVENTO')),
          descricao: (txt(e, 'DESCREVENTO') ?? '').trim(),
          valor: Math.round(Number(txt(e, 'VLRCALCFRETE') ?? 0) * 100) / 100,
          formula: txt(e, 'FORMULA'),
        })),
      });
    }
  }
  fretes.sort((a, b) => a.vlrfrete - b.vlrfrete || a.codparc - b.codparc);
  return { ok: true, fretes };
}

/**
 * "Tabelas para cálculo de frete" do Sankhya (Comercial » Arquivo »
 * Cadastros), só leitura, por `loadRecords` com campos nativos:
 *
 * | Tabela  | Entidade                   |
 * |---------|----------------------------|
 * | TGFCFR  | TabelaCalculoFrete         |
 * | TGFCFP  | TransportadoraCalculoFrete |
 * | TGFCFRC | RegiaoCalculoFrete         |
 * | TGFCFC  | CidadeRegiaoFrete          |
 * | TGFRCF  | RotaCalculoFrete (+ EventoVeiculo/TSIEVE) |
 *
 * Tudo fica em memória por 10 minutos; erro não fica guardado. As rotas de
 * um destino são lidas com o mesmo filtro da simulação de frete do ERP
 * (queSimulacaoFrete.sql), para não ler as ~4 mil rotas a cada pedido.
 */

export type TabelaFreteErp = {
  nucfr: number;
  descricao: string;
  observacao: string | null;
  criterio_rateio: string | null;
  servico_correios: string | null;
};

export type TransportadoraFreteErp = {
  nucfr: number;
  codparc: number;
  nome: string | null;
  ativo: boolean;
};

export type RegiaoFreteErp = { nucfr: number; codreg: number; nome: string | null };

export type CadastroFreteErp = {
  tabelas: TabelaFreteErp[];
  transportadoras: TransportadoraFreteErp[];
  regioes: RegiaoFreteErp[];
  cidadesRegiao: CidadeRegiaoFrete[];
};

export const FRETE_VALIDADE_MS = 10 * 60 * 1000;
const MAX = 20_000;
/** Destinos guardados ao mesmo tempo (cliente/cidade); passou disso, recomeça. */
const MAX_DESTINOS = 500;
/** Cidades por consulta: os códigos vão no texto do IN. */
const CIDADES_POR_CONSULTA = 300;

const CAMPOS_ROTA =
  'NUCFR,CODEVENTO,UFORIG,UFDEST,CODCIDORIG,CODCIDDEST,CODPARCORIG,CODPARCDEST,CODREGORIG,CODREGDEST,' +
  'OBRIGATORIO,DISTANCIA,VIA,FORMULA,UNIDTEMPO,VALOR,PERCENTUAL,VLRMIN,TEMPO';

const cepDe = (v: string | null | undefined) => {
  const d = (v ?? '').replace(/\D/g, '');
  return d.length === 8 ? d : null;
};

const int = (v: string | null | undefined) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
};
const num = (v: string | null | undefined) => {
  const n = Number(v);
  return v != null && v !== '' && Number.isFinite(n) ? n : 0;
};
const texto = (v: string | null | undefined) => v?.trim() || null;

export function paraRota(l: LinhaLR): RotaFreteErp {
  return {
    nucfr: int(l.NUCFR),
    codevento: int(l.CODEVENTO),
    descrevento: texto(l.EventoVeiculo_DESCREVENTO),
    uforig: int(l.UFORIG),
    ufdest: int(l.UFDEST),
    codcidorig: int(l.CODCIDORIG),
    codciddest: int(l.CODCIDDEST),
    codparcorig: int(l.CODPARCORIG),
    codparcdest: int(l.CODPARCDEST),
    codregorig: int(l.CODREGORIG),
    codregdest: int(l.CODREGDEST),
    obrigatorio: l.OBRIGATORIO === 'S',
    distancia: num(l.DISTANCIA),
    via: texto(l.VIA),
    formula: texto(l.FORMULA),
    unidtempo: texto(l.UNIDTEMPO),
    valor: l.VALOR == null || l.VALOR === '' ? null : num(l.VALOR),
    percentual: num(l.PERCENTUAL),
    vlrmin: num(l.VLRMIN),
    tempo: num(l.TEMPO),
  };
}

type Guardado<T> = { valor: T; vence: number };

@Injectable()
export class FreteErpService {
  private guardados = new Map<string, Guardado<unknown>>();
  private cidades = new Map<number, Guardado<{ uf: number; nome: string }>>();
  private emAndamento = new Map<string, Promise<unknown>>();
  agora = () => Date.now();

  constructor(
    private readonly lr: LoadRecordsService,
    @Optional() private readonly gateway?: GatewayClient,
  ) {}

  /** Frete pelo simulador do próprio Sankhya para um pedido já no ERP. */
  async simularNota(nunota: number): Promise<SimulacaoFreteErp> {
    if (!this.gateway) return { ok: false, erro: 'API Gateway não configurada.' };
    try {
      const r = await this.gateway.servico<{
        status?: string;
        statusMessage?: string;
        responseBody?: unknown;
      }>(SERVICO_SIMULAR_FRETE, {
        serviceName: 'CACSP.simularFreteNota',
        requestBody: { nota: { NUNOTA: String(nunota) } },
      });
      return lerSimulacaoFrete(r);
    } catch (e) {
      return { ok: false, erro: (e as Error).message };
    }
  }

  /** Cliente do pedido no ERP (null se não existe). */
  async parceiroDaNota(nunota: number): Promise<number | null> {
    const l = await this.lr.primeiro({
      entidade: 'CabecalhoNota',
      campos: 'NUNOTA,CODPARC',
      expressao: 'this.NUNOTA = ?',
      parametros: [{ valor: nunota, tipo: 'I' }],
      ordem: 'this.NUNOTA',
    });
    return l ? int(l.CODPARC) || null : null;
  }

  /** Tabelas, transportadoras (com nome e se estão ativas), regiões e cidades. */
  cadastro(): Promise<CadastroFreteErp> {
    return this.memo('cadastro', async () => {
      const [tabelas, transp, parceiros, regioes, cidades] = await Promise.all([
        this.todas({
          entidade: 'TabelaCalculoFrete',
          campos: 'NUCFR,DESCRCALCFRET,OBSERVACAO,CRITERIORATFRETE,SERVICOECT',
          expressao: '1 = 1',
          ordem: 'this.NUCFR',
        }),
        this.todas({
          entidade: 'TransportadoraCalculoFrete',
          campos: 'NUCFR,CODPARC',
          expressao: '1 = 1',
          ordem: 'this.NUCFR, this.CODPARC',
        }),
        this.todas({
          entidade: 'Parceiro',
          campos: 'CODPARC,NOMEPARC,ATIVO',
          expressao: 'this.CODPARC IN (SELECT CFP.CODPARC FROM TGFCFP CFP)',
          ordem: 'this.CODPARC',
        }),
        this.todas({
          entidade: 'RegiaoCalculoFrete',
          campos: 'NUCFR,CODREG,NOMEREG',
          expressao: '1 = 1',
          ordem: 'this.NUCFR, this.CODREG',
        }),
        this.todas({
          entidade: 'CidadeRegiaoFrete',
          campos: 'NUCFR,CODREG,CODCID',
          expressao: '1 = 1',
          ordem: 'this.NUCFR, this.CODREG, this.CODCID',
        }),
      ]);
      const nomes = new Map(
        parceiros.map((p) => [int(p.CODPARC), { nome: texto(p.NOMEPARC), ativo: p.ATIVO === 'S' }]),
      );
      return {
        tabelas: tabelas.map((t) => ({
          nucfr: int(t.NUCFR),
          descricao: t.DESCRCALCFRET?.trim() ?? '',
          observacao: texto(t.OBSERVACAO),
          criterio_rateio: texto(t.CRITERIORATFRETE),
          servico_correios: texto(t.SERVICOECT),
        })),
        transportadoras: transp.map((t) => {
          const p = nomes.get(int(t.CODPARC));
          return {
            nucfr: int(t.NUCFR),
            codparc: int(t.CODPARC),
            nome: p?.nome ?? null,
            ativo: p?.ativo ?? false,
          };
        }),
        regioes: regioes.map((r) => ({
          nucfr: int(r.NUCFR),
          codreg: int(r.CODREG),
          nome: texto(r.NOMEREG),
        })),
        cidadesRegiao: cidades.map((c) => ({
          nucfr: int(c.NUCFR),
          codreg: int(c.CODREG),
          codcid: int(c.CODCID),
        })),
      };
    });
  }

  /** Todas as rotas (tela do painel e carga offline). */
  rotas(): Promise<RotaFreteErp[]> {
    return this.memo('rotas', async () =>
      (
        await this.todas({
          entidade: 'RotaCalculoFrete',
          campos: CAMPOS_ROTA,
          ligadas: { EventoVeiculo: 'DESCREVENTO' },
          expressao: '1 = 1',
          ordem: 'this.NUCFR, this.CODEVENTO',
        })
      ).map(paraRota),
    );
  }

  /**
   * Rotas que servem para a origem e o destino, com o filtro da simulação
   * de frete do ERP (cada campo 0 ou o do local; região pela TGFCFC).
   */
  rotasPara(origem: Local, destino: Local): Promise<RotaFreteErp[]> {
    const chave = `rotas:${origem.codparc}:${origem.codcid}:${origem.coduf}>${destino.codparc}:${destino.codcid}:${destino.coduf}`;
    if (this.guardados.size > MAX_DESTINOS) this.limparDestinos();
    return this.memo(chave, async () =>
      (
        await this.todas({
          entidade: 'RotaCalculoFrete',
          campos: CAMPOS_ROTA,
          ligadas: { EventoVeiculo: 'DESCREVENTO' },
          expressao: `this.CODPARCDEST IN (0, ?) AND this.UFDEST IN (0, ?) AND this.CODCIDDEST IN (0, ?)
            AND (this.CODREGDEST = 0 OR EXISTS (SELECT 1 FROM TGFCFC C WHERE C.NUCFR = this.NUCFR AND C.CODREG = this.CODREGDEST AND C.CODCID = ?))
            AND this.CODPARCORIG IN (0, ?) AND this.UFORIG IN (0, ?) AND this.CODCIDORIG IN (0, ?)
            AND (this.CODREGORIG = 0 OR EXISTS (SELECT 1 FROM TGFCFC C WHERE C.NUCFR = this.NUCFR AND C.CODREG = this.CODREGORIG AND C.CODCID = ?))`,
          parametros: [
            { valor: destino.codparc, tipo: 'I' },
            { valor: destino.coduf, tipo: 'I' },
            { valor: destino.codcid, tipo: 'I' },
            { valor: destino.codcid, tipo: 'I' },
            { valor: origem.codparc, tipo: 'I' },
            { valor: origem.coduf, tipo: 'I' },
            { valor: origem.codcid, tipo: 'I' },
            { valor: origem.codcid, tipo: 'I' },
          ],
          ordem: 'this.NUCFR, this.CODEVENTO',
        })
      ).map(paraRota),
    );
  }

  /** Origem da venda: a cidade da empresa (parceiro de origem 0, como no ERP). */
  origemEmpresa(codemp: number): Promise<Local | null> {
    return this.memo(`empresa:${codemp}`, async () => {
      const l = await this.lr.primeiro({
        entidade: 'Empresa',
        campos: 'CODEMP,CODCID',
        ligadas: { Cidade: 'UF' },
        expressao: 'this.CODEMP = ?',
        parametros: [{ valor: codemp, tipo: 'I' }],
        ordem: 'this.CODEMP',
      });
      if (!l || !int(l.CODCID)) return null;
      return { codparc: 0, codcid: int(l.CODCID), coduf: int(l.Cidade_UF) };
    });
  }

  /**
   * Empresa vendedora: nome e CEP do cadastro (TSIEMP), origem dos
   * conectores de pacote (Melhor Envio, SuperFrete).
   */
  empresaOrigem(codemp: number): Promise<{ codemp: number; nome: string; cep: string | null } | null> {
    return this.memo(`empresa-cep:${codemp}`, async () => {
      const l = await this.lr.primeiro({
        entidade: 'Empresa',
        campos: 'CODEMP,NOMEFANTASIA,RAZAOSOCIAL,CEP',
        expressao: 'this.CODEMP = ?',
        parametros: [{ valor: codemp, tipo: 'I' }],
        ordem: 'this.CODEMP',
      });
      if (!l) return null;
      const cep = String(l.CEP ?? '').replace(/\D/g, '');
      return {
        codemp: int(l.CODEMP),
        nome: String(l.NOMEFANTASIA || l.RAZAOSOCIAL || '').trim(),
        cep: cep.length === 8 ? cep : null,
      };
    });
  }

  /**
   * Destino do cliente como no ERP: a "Cód. Cidade Entrega" do complemento
   * do parceiro, senão a cidade do cadastro; e a transportadora preferencial
   * (ComplementoParc.CODPARCTRANSP).
   */
  async destinoParceiro(
    codparc: number,
  ): Promise<(Local & { codparctransp: number | null; cep: string | null }) | null> {
    const l = await this.lr.primeiro({
      entidade: 'Parceiro',
      campos: 'CODPARC,CODCID,CEP',
      ligadas: { Cidade: 'UF', ComplementoParc: 'CODCIDENTREGA,CODPARCTRANSP,CEPENTREGA' },
      expressao: 'this.CODPARC = ?',
      parametros: [{ valor: codparc, tipo: 'I' }],
      ordem: 'this.CODPARC',
    });
    if (!l) return null;
    const entrega = int(l.ComplementoParc_CODCIDENTREGA);
    const codcid = entrega || int(l.CODCID);
    if (!codcid) return null;
    const coduf = entrega && entrega !== int(l.CODCID) ? await this.ufDaCidade(entrega) : int(l.Cidade_UF);
    return {
      codparc,
      codcid,
      coduf,
      codparctransp: int(l.ComplementoParc_CODPARCTRANSP) || null,
      // CEP de entrega do complemento, senão o do cadastro (como o ERP).
      cep: cepDe(l.ComplementoParc_CEPENTREGA) ?? cepDe(l.CEP),
    };
  }

  /**
   * UF (código) e nome de cada cidade, guardados por 10 minutos. Os códigos
   * vão no texto do IN, em lotes, só inteiros positivos (vêm das rotas).
   */
  async ufsDasCidades(codcids: number[]): Promise<Map<number, { uf: number; nome: string }>> {
    const validos = [...new Set(codcids)].filter((c) => Number.isInteger(c) && c > 0);
    const faltam = validos.filter((c) => {
      const g = this.cidades.get(c);
      return !g || g.vence <= this.agora();
    });
    for (let i = 0; i < faltam.length; i += CIDADES_POR_CONSULTA) {
      const lote = faltam.slice(i, i + CIDADES_POR_CONSULTA);
      const linhas = await this.todas({
        entidade: 'Cidade',
        campos: 'CODCID,NOMECID,UF',
        expressao: `this.CODCID IN (${lote.join(',')})`,
        ordem: 'this.CODCID',
      });
      const vence = this.agora() + FRETE_VALIDADE_MS;
      for (const l of linhas) {
        this.cidades.set(int(l.CODCID), { valor: { uf: int(l.UF), nome: l.NOMECID?.trim() ?? '' }, vence });
      }
    }
    const out = new Map<number, { uf: number; nome: string }>();
    for (const c of validos) {
      const x = this.cidades.get(c);
      if (x) out.set(c, x.valor);
    }
    return out;
  }

  private async ufDaCidade(codcid: number): Promise<number> {
    const l = await this.lr.primeiro({
      entidade: 'Cidade',
      campos: 'CODCID,UF',
      expressao: 'this.CODCID = ?',
      parametros: [{ valor: codcid, tipo: 'I' }],
      ordem: 'this.CODCID',
    });
    return int(l?.UF);
  }

  private async todas(c: Parameters<LoadRecordsService['faixa']>[0]): Promise<LinhaLR[]> {
    return (await this.lr.faixa(c, 0, MAX)).linhas;
  }

  private limparDestinos() {
    for (const k of this.guardados.keys()) if (k.startsWith('rotas:')) this.guardados.delete(k);
  }

  /** Guarda por 10 minutos; leitura em andamento é compartilhada; erro não fica. */
  private async memo<T>(chave: string, f: () => Promise<T>): Promise<T> {
    const g = this.guardados.get(chave) as Guardado<T> | undefined;
    if (g && g.vence > this.agora()) return g.valor;
    const atual = this.emAndamento.get(chave) as Promise<T> | undefined;
    if (atual) return atual;
    const p = f()
      .then((valor) => {
        this.guardados.set(chave, { valor, vence: this.agora() + FRETE_VALIDADE_MS });
        return valor;
      })
      .finally(() => this.emAndamento.delete(chave));
    this.emAndamento.set(chave, p);
    return p;
  }
}
