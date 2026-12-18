import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { GatewayClient, GatewayError } from '../erp-gateway/gateway.client';
import { notaModeloGateway } from '../erp-gateway/gateway-config.store';
import {
  LinhaLR,
  LoadRecordsService,
  ParametroLR,
} from '../erp-gateway/load-records.service';

/**
 * Pedido no Sankhya pela API Gateway (OAuth), sem JSESSIONID.
 *
 * - Grava e altera pelo REST `/v1/vendas/pedidos` (entra "a confirmar"; quem
 *   confirma ou cancela é a empresa, no ERP).
 * - Lê pelo `CRUDServiceProvider.loadRecords`: o REST só consulta pedido já
 *   confirmado (409 nos outros).
 * - Preço pelo `/v1/precos/contextualizado` e validação de cada item pelo
 *   `CentralVendaRapidaSP.simularValoresNota`, que só simula: roda as regras
 *   do ERP (preço abaixo do custo, local bloqueado) e devolve local e controle
 *   sem gravar nada.
 *
 * Medido no sandbox (17/12/2026): o ERP calcula os impostos e gera as
 * parcelas pela negociação quando não vão no corpo; o item em unidade
 * alternativa (1 CX) fica com QTDNEG na padrão (10) e CODVOL da escolhida.
 */

const SIMULAR =
  '/gateway/v1/mgecom/service.sbr?serviceName=CentralVendaRapidaSP.simularValoresNota&outputType=json';

/** O REST aceita até 50 produtos por consulta de preço. */
const PRECOS_POR_CHAMADA = 50;
/** Simulações em paralelo: cada uma leva ~0,5 s. */
const SIMULACOES_PARALELAS = 4;
/** Nota modelo muda pouco: relida a cada 10 minutos. */
const VALIDADE_MODELO_MS = 10 * 60_000;

export type CabecalhoErp = {
  nunota: number;
  numnota: number | null;
  /** AAAA-MM-DD */
  dtneg: string | null;
  codparc: number | null;
  nomeparc: string | null;
  cgc_cpf: string | null;
  vlrnota: number;
  statusnota: string | null;
  pendente: string | null;
  codtipoper: number | null;
  codemp: number | null;
  codvend: number | null;
  codtipvenda: number | null;
  descrtipvenda: string | null;
  vlrfrete: number;
  cif_fob: string | null;
  tipfrete: string | null;
  codparctransp: number | null;
  nometransp: string | null;
  vlrdesctot: number;
  observacao: string | null;
  dtfatur: string | null;
  codcontatoentrega: number | null;
};

export type ItemErp = {
  sequencia: number;
  codprod: number;
  descrprod: string | null;
  referencia: string | null;
  /** Na unidade padrão do produto. */
  qtdneg: number;
  codvol: string | null;
  /** Unidade padrão do produto (a de QTDNEG e VLRUNIT). */
  codvol_padrao: string | null;
  /** Por unidade padrão. */
  vlrunit: number;
  vlrtot: number;
  vlrdesc: number;
  percdesc: number;
  codlocal: number | null;
  controle: string | null;
};

export type UnidadeErp = {
  codprod: number;
  codvol: string;
  descrvol: string | null;
  fator: number;
  multipvlr: number;
};

export type NotaModelo = {
  nunota: number;
  codemp: number;
  codtipoper: number;
  codtipvenda: number | null;
};

export type ContextoPreco = {
  codemp: number;
  codparc: number;
  codvend: number;
  codtipvenda: number;
};

export type ItemSimulado = { codlocal: number | null; controle: string };

export type CorpoPedido = {
  data: string;
  hora: string;
  codparc: number;
  codvend: number;
  codtipvenda: number;
  observacao?: string | null;
  tipfrete?: string | null;
  cif_fob?: string | null;
  vlrfrete?: number | null;
  codparctransp?: number | null;
  entrega?: { codcontato: number; codcid: number; coduf: number } | null;
  itens: {
    codprod: number;
    codvol: string;
    quantidade: number;
    valor_unitario: number;
    valor_desconto: number;
    codlocal: number;
    controle: string;
  }[];
};

export type FiltroListaErp = {
  codvend?: number;
  codparc?: number;
  busca?: string;
  pagina?: number;
  limite: number;
  /** Só estes NUNOTA (ex.: aguardando pagamento online). */
  nunotas?: number[];
};

const CAMPOS_CAB = [
  'NUNOTA',
  'NUMNOTA',
  'DTNEG',
  'CODPARC',
  'VLRNOTA',
  'STATUSNOTA',
  'PENDENTE',
  'CODTIPOPER',
  'CODEMP',
  'CODVEND',
  'CODTIPVENDA',
  'VLRFRETE',
  'CIF_FOB',
  'TIPFRETE',
  'CODPARCTRANSP',
  'VLRDESCTOT',
  'OBSERVACAO',
  'DTFATUR',
  'CODCONTATOENTREGA',
].join(',');

const LIGADAS_CAB = {
  Parceiro: 'NOMEPARC,CGC_CPF',
  TipoNegociacao: 'DESCRTIPVENDA',
  Transportadora: 'NOMEPARC',
};

const num = (v: string | null | undefined): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const int = (v: string | null | undefined): number | null => {
  const n = Number(v);
  return v != null && v !== '' && Number.isInteger(n) && n !== 0 ? n : null;
};
const texto = (v: string | null | undefined): string | null => v?.trim() || null;

/** dd/mm/aaaa[ hh:mm:ss] → aaaa-mm-dd. */
export function isoDeBr(v: string | null | undefined): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(v ?? '');
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/**
 * Mensagem do ERP sem o ruído técnico: "ORA-20101: ... ORA-06512 ..." vira o
 * texto do meio; "- Consulte o server.log ..." sai.
 */
export function mensagemErp(bruta: string | null | undefined): string {
  let m = String(bruta ?? '').replace(/^Erro na API Gateway:\s*/, '');
  const ora = /ORA-20\d{3}:\s*([\s\S]*?)(?:\n?ORA-\d{5}|$)/.exec(m);
  if (ora) m = ora[1];
  m = m
    .replace(/\s*-\s*Consulte o server\.log[^]*$/i, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return m || 'O ERP recusou a operação.';
}

function paraCabecalho(l: LinhaLR): CabecalhoErp {
  return {
    nunota: num(l.NUNOTA),
    numnota: int(l.NUMNOTA),
    dtneg: isoDeBr(l.DTNEG),
    codparc: int(l.CODPARC),
    nomeparc: texto(l.Parceiro_NOMEPARC),
    cgc_cpf: texto(l.Parceiro_CGC_CPF),
    vlrnota: num(l.VLRNOTA),
    statusnota: texto(l.STATUSNOTA),
    pendente: texto(l.PENDENTE),
    codtipoper: int(l.CODTIPOPER),
    codemp: int(l.CODEMP),
    codvend: int(l.CODVEND),
    codtipvenda: int(l.CODTIPVENDA),
    descrtipvenda: texto(l.TipoNegociacao_DESCRTIPVENDA),
    vlrfrete: num(l.VLRFRETE),
    cif_fob: texto(l.CIF_FOB),
    tipfrete: texto(l.TIPFRETE),
    codparctransp: int(l.CODPARCTRANSP),
    nometransp: texto(l.Transportadora_NOMEPARC),
    vlrdesctot: num(l.VLRDESCTOT),
    observacao: texto(l.OBSERVACAO),
    dtfatur: texto(l.DTFATUR),
    codcontatoentrega: int(l.CODCONTATOENTREGA),
  };
}

@Injectable()
export class PedidoErpService {
  private readonly logger = new Logger(PedidoErpService.name);
  private modelo: { valor: NotaModelo; vence: number } | null = null;
  agora = () => Date.now();

  constructor(
    private readonly gw: GatewayClient,
    private readonly lr: LoadRecordsService,
  ) {}

  /** Nota modelo do pedido (cartão do Gateway no painel), com TOP e empresa. */
  async notaModelo(): Promise<NotaModelo> {
    const nunota = notaModeloGateway();
    if (!nunota) {
      throw new ServiceUnavailableException(
        'Pedido indisponível: falta a nota modelo no cartão da API Gateway (Configurações).',
      );
    }
    if (this.modelo?.valor.nunota === nunota && this.modelo.vence > this.agora()) {
      return this.modelo.valor;
    }
    const l = await this.lr.primeiro({
      entidade: 'CabecalhoNota',
      campos: 'NUNOTA,CODEMP,CODTIPOPER,CODTIPVENDA',
      expressao: 'this.NUNOTA = ?',
      parametros: [{ valor: nunota, tipo: 'I' }],
      ordem: 'this.NUNOTA',
    });
    if (!l) {
      throw new ServiceUnavailableException(
        `Pedido indisponível: a nota modelo ${nunota} não existe no ERP.`,
      );
    }
    const valor = {
      nunota,
      codemp: num(l.CODEMP),
      codtipoper: num(l.CODTIPOPER),
      codtipvenda: int(l.CODTIPVENDA),
    };
    this.modelo = { valor, vence: this.agora() + VALIDADE_MODELO_MS };
    return valor;
  }

  async cabecalho(nunota: number): Promise<CabecalhoErp | null> {
    const l = await this.lr.primeiro({
      entidade: 'CabecalhoNota',
      campos: CAMPOS_CAB,
      ligadas: LIGADAS_CAB,
      expressao: `this.NUNOTA = ? AND this.TIPMOV = 'P'`,
      parametros: [{ valor: nunota, tipo: 'I' }],
      ordem: 'this.NUNOTA',
    });
    return l ? paraCabecalho(l) : null;
  }

  async itens(nunota: number): Promise<ItemErp[]> {
    const linhas: LinhaLR[] = [];
    for (let p = 0; ; p++) {
      const r = await this.lr.pagina(
        {
          entidade: 'ItemNota',
          campos:
            'SEQUENCIA,CODPROD,QTDNEG,CODVOL,VLRUNIT,VLRTOT,VLRDESC,PERCDESC,CODLOCALORIG,CONTROLE',
          ligadas: { Produto: 'DESCRPROD,REFERENCIA,CODVOL' },
          expressao: 'this.NUNOTA = ?',
          parametros: [{ valor: nunota, tipo: 'I' }],
          ordem: 'this.SEQUENCIA',
        },
        p,
      );
      linhas.push(...r.linhas);
      if (!r.temMais) break;
    }
    return linhas.map((l) => ({
      sequencia: num(l.SEQUENCIA),
      codprod: num(l.CODPROD),
      descrprod: texto(l.Produto_DESCRPROD),
      referencia: texto(l.Produto_REFERENCIA),
      qtdneg: num(l.QTDNEG),
      codvol: texto(l.CODVOL),
      codvol_padrao: texto(l.Produto_CODVOL),
      vlrunit: num(l.VLRUNIT),
      vlrtot: num(l.VLRTOT),
      vlrdesc: num(l.VLRDESC),
      percdesc: num(l.PERCDESC),
      codlocal: int(l.CODLOCALORIG),
      controle: l.CONTROLE ?? null,
    }));
  }

  /** Quantas linhas tem cada pedido (para a lista, sem abrir o pedido). */
  async qtdItens(nunotas: number[]): Promise<Map<number, number>> {
    const mapa = new Map<number, number>();
    if (!nunotas.length) return mapa;
    const lista = nunotas.map((n) => Math.trunc(n)).join(',');
    for (let p = 0; ; p++) {
      const r = await this.lr.pagina(
        {
          entidade: 'ItemNota',
          campos: 'NUNOTA,SEQUENCIA',
          // Inteiros já validados: a lista vai no texto (IN não aceita parâmetro).
          expressao: `this.NUNOTA IN (${lista})`,
          ordem: 'this.NUNOTA, this.SEQUENCIA',
        },
        p,
      );
      for (const l of r.linhas) {
        const n = num(l.NUNOTA);
        mapa.set(n, (mapa.get(n) ?? 0) + 1);
      }
      if (!r.temMais) break;
    }
    return mapa;
  }

  /** Pedidos (TIPMOV P) do vendedor ou do cliente, mais novos primeiro. */
  async listar(f: FiltroListaErp): Promise<CabecalhoErp[]> {
    const e: string[] = [`this.TIPMOV = 'P'`];
    const p: ParametroLR[] = [];
    if (f.codvend) {
      e.push('this.CODVEND = ?');
      p.push({ valor: f.codvend, tipo: 'I' });
    }
    if (f.codparc) {
      e.push('this.CODPARC = ?');
      p.push({ valor: f.codparc, tipo: 'I' });
    }
    if (f.nunotas) {
      const validos = f.nunotas.filter((n) => Number.isInteger(n) && n > 0);
      if (!validos.length) return [];
      e.push(`this.NUNOTA IN (${validos.join(',')})`);
    }
    const busca = f.busca?.trim() ?? '';
    if (busca) {
      const dig = busca.replace(/\D/g, '');
      if (/^[\d.\-/\s]+$/.test(busca) && dig) {
        if (dig.length <= 10) {
          e.push(
            '(this.NUNOTA = ? OR this.NUMNOTA = ? OR this.CODPARC IN (SELECT P.CODPARC FROM TGFPAR P WHERE P.CGC_CPF LIKE ?))',
          );
          p.push(
            { valor: Number(dig), tipo: 'I' },
            { valor: Number(dig), tipo: 'I' },
            { valor: `%${dig}%`, tipo: 'S' },
          );
        } else {
          e.push('this.CODPARC IN (SELECT P.CODPARC FROM TGFPAR P WHERE P.CGC_CPF LIKE ?)');
          p.push({ valor: `%${dig}%`, tipo: 'S' });
        }
      } else {
        e.push(
          `this.CODPARC IN (SELECT P.CODPARC FROM TGFPAR P WHERE UPPER(P.NOMEPARC || ' ' || NVL(P.RAZAOSOCIAL, '')) LIKE ?)`,
        );
        p.push({ valor: `%${busca.toUpperCase()}%`, tipo: 'S' });
      }
    }
    const pagina = Math.max(1, f.pagina ?? 1);
    const { linhas } = await this.lr.faixa(
      {
        entidade: 'CabecalhoNota',
        campos: CAMPOS_CAB,
        ligadas: LIGADAS_CAB,
        expressao: e.join(' AND '),
        parametros: p,
        ordem: 'this.DTNEG DESC, this.NUNOTA DESC',
      },
      (pagina - 1) * f.limite,
      f.limite,
    );
    return linhas.map(paraCabecalho);
  }

  /** Unidade padrão (fator 1) e alternativas ativas de cada produto. */
  async unidades(codprods: number[]): Promise<UnidadeErp[]> {
    const ids = [...new Set(codprods)].filter((n) => Number.isInteger(n) && n > 0);
    if (!ids.length) return [];
    const lista = ids.join(',');
    const ler = async (c: Parameters<LoadRecordsService['pagina']>[0]) => {
      const todas: LinhaLR[] = [];
      for (let p = 0; ; p++) {
        const r = await this.lr.pagina(c, p);
        todas.push(...r.linhas);
        if (!r.temMais) break;
      }
      return todas;
    };
    const [padroes, alternativas] = await Promise.all([
      ler({
        entidade: 'Produto',
        campos: 'CODPROD,CODVOL',
        ligadas: { Volume: 'DESCRVOL' },
        expressao: `this.CODPROD IN (${lista})`,
        ordem: 'this.CODPROD',
      }),
      ler({
        entidade: 'VolumeAlternativo',
        campos: 'CODPROD,CODVOL,QUANTIDADE,MULTIPVLR,DIVIDEMULTIPLICA,CONTROLE',
        ligadas: { Volume: 'DESCRVOL' },
        expressao: `this.CODPROD IN (${lista}) AND this.ATIVO = 'S' AND this.QUANTIDADE > 1`,
        ordem: 'this.CODPROD',
      }),
    ]);
    const padraoDe = new Map(padroes.map((l) => [num(l.CODPROD), texto(l.CODVOL)]));
    const res: UnidadeErp[] = [];
    for (const l of padroes) {
      const codvol = texto(l.CODVOL);
      if (!codvol) continue;
      res.push({
        codprod: num(l.CODPROD),
        codvol,
        descrvol: texto(l.Volume_DESCRVOL),
        fator: 1,
        multipvlr: 1,
      });
    }
    for (const l of alternativas) {
      const codprod = num(l.CODPROD);
      const codvol = texto(l.CODVOL);
      const fator = num(l.QUANTIDADE);
      // Mesmas regras da consulta antiga: só multiplica, sem controle, fator
      // inteiro e diferente da padrão.
      if (
        !codvol ||
        codvol === padraoDe.get(codprod) ||
        (l.DIVIDEMULTIPLICA ?? 'M') !== 'M' ||
        (l.CONTROLE ?? '').trim() !== '' ||
        !Number.isInteger(fator)
      ) {
        continue;
      }
      res.push({
        codprod,
        codvol,
        descrvol: texto(l.Volume_DESCRVOL),
        fator,
        multipvlr: num(l.MULTIPVLR) > 0 ? num(l.MULTIPVLR) : 1,
      });
    }
    return res;
  }

  /**
   * Preço do ERP para o cliente, por produto e unidade (o REST devolve na
   * unidade pedida). Produto sem preço fica fora do mapa.
   */
  async precos(
    ctx: ContextoPreco,
    itens: { codprod: number; codvol: string; quantidade: number }[],
  ): Promise<Map<string, number>> {
    const modelo = await this.notaModelo();
    const mapa = new Map<string, number>();
    const consultar = async (lote: typeof itens) => {
      const r = await this.gw.post<{
        produtos?: { codigoProduto: number; unidade: string; valor: number }[];
        precos?: { codigoProduto: number; unidade: string; valor: number }[];
      }>('/v1/precos/contextualizado', {
        codigoEmpresa: ctx.codemp,
        codigoCliente: ctx.codparc,
        codigoVendedor: ctx.codvend,
        codigoTipoOperacao: modelo.codtipoper,
        codigoTipoNegociacao: ctx.codtipvenda,
        data: dataBr(new Date()),
        produtos: lote.map((i) => ({
          codigoProduto: i.codprod,
          codigoLocalEstoque: 0,
          controle: ' ',
          unidade: i.codvol,
          quantidade: i.quantidade,
        })),
      });
      for (const p of r?.produtos ?? r?.precos ?? []) {
        const chave = chavePreco(Number(p.codigoProduto), String(p.unidade ?? '').trim());
        const valor = Number(p.valor);
        if (valor > 0 && !mapa.has(chave)) mapa.set(chave, valor);
      }
    };
    for (let i = 0; i < itens.length; i += PRECOS_POR_CHAMADA) {
      const lote = itens.slice(i, i + PRECOS_POR_CHAMADA);
      try {
        await consultar(lote);
      } catch (e) {
        // Um produto sem preço derruba o lote inteiro: refaz um a um para
        // saber qual é.
        if (!(e instanceof GatewayError) || e.status !== 400 || lote.length === 1) {
          if (e instanceof GatewayError && e.status === 400) continue;
          throw e;
        }
        for (const item of lote) {
          await consultar([item]).catch((erro) => {
            if (!(erro instanceof GatewayError) || erro.status !== 400) throw erro;
          });
        }
      }
    }
    return mapa;
  }

  /**
   * Valida o item no ERP sem gravar (simularValoresNota): roda as regras do
   * ERP e devolve o local e o controle que ele usaria. Quantidade e preço na
   * unidade padrão.
   */
  async simular(
    ctx: ContextoPreco,
    item: { codprod: number; qtdneg: number; vlrunit: number },
  ): Promise<ItemSimulado> {
    const modelo = await this.notaModelo();
    const r = await this.gw.servico<{
      status?: string;
      statusMessage?: string;
      responseBody?: { itens?: { codLocal?: number; controle?: string }[] };
    }>(SIMULAR, {
      serviceName: 'CentralVendaRapidaSP.simularValoresNota',
      requestBody: {
        cabecalho: {
          nuNotaModelo: modelo.nunota,
          codTipOper: modelo.codtipoper,
          codParc: ctx.codparc,
          codEmp: ctx.codemp,
          codVend: ctx.codvend,
          codTipVend: ctx.codtipvenda,
        },
        item: {
          codProd: item.codprod,
          qtdNeg: item.qtdneg,
          vlrUnit: item.vlrunit,
          vlrTot: Math.round(item.qtdneg * item.vlrunit * 100) / 100,
        },
      },
    });
    if (r?.status !== '1') {
      throw new BadRequestException(
        `Produto ${item.codprod}: ${mensagemErp(r?.statusMessage)}`,
      );
    }
    const it = r.responseBody?.itens?.[0];
    return { codlocal: Number(it?.codLocal) || null, controle: it?.controle ?? ' ' };
  }

  /** Simula vários itens com até 4 em paralelo; a primeira recusa interrompe. */
  async simularTodos(
    ctx: ContextoPreco,
    itens: { codprod: number; qtdneg: number; vlrunit: number }[],
  ): Promise<ItemSimulado[]> {
    const res: ItemSimulado[] = new Array(itens.length);
    let proximo = 0;
    const trabalhador = async () => {
      while (proximo < itens.length) {
        const i = proximo++;
        res[i] = await this.simular(ctx, itens[i]);
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(SIMULACOES_PARALELAS, itens.length) }, trabalhador),
    );
    return res;
  }

  /** Inclui o pedido ("a confirmar") e devolve o NUNOTA. */
  async incluir(corpo: CorpoPedido): Promise<number> {
    const modelo = await this.notaModelo();
    const enviar = () =>
      this.gw.post<{ retorno?: { codigoPedido?: string | number } }>('/v1/vendas/pedidos', {
        notaModelo: modelo.nunota,
        ...this.corpoRest(corpo),
      });
    const r = await this.erroLegivel(async () => {
      try {
        return await enviar();
      } catch (e) {
        // O ERP recusa dois pedidos do mesmo cliente e vendedor com a mesma
        // data e hora (até o segundo): espera o próximo segundo e tenta de novo.
        if (!(e instanceof GatewayError) || !/j[áa] existe um registro de venda/i.test(e.detalhe ?? e.message)) {
          throw e;
        }
        await this.gw.dormir(1100);
        corpo.hora = horaBr(new Date());
        return enviar();
      }
    });
    const nunota = Number(r?.retorno?.codigoPedido);
    if (!Number.isInteger(nunota) || nunota <= 0) {
      throw new BadRequestException('O ERP não devolveu o número do pedido.');
    }
    return nunota;
  }

  /** Substitui cabeçalho, itens e parcelas de um pedido ainda não confirmado. */
  async alterar(nunota: number, corpo: CorpoPedido): Promise<void> {
    await this.erroLegivel(() =>
      this.gw.put(`/v1/vendas/pedidos/${nunota}`, this.corpoRest(corpo)),
    );
  }

  /**
   * O POST passou do tempo, mas o ERP pode ter gravado: procura o pedido do
   * mesmo cliente e vendedor, com a mesma observação, alterado depois de
   * `desde`.
   */
  async recemGravado(p: {
    desde: Date;
    codparc: number;
    codvend: number;
    marca: string;
  }): Promise<number | null> {
    const l = await this.lr.primeiro({
      entidade: 'CabecalhoNota',
      campos: 'NUNOTA',
      expressao: `this.TIPMOV = 'P' AND this.CODPARC = ? AND this.CODVEND = ? AND this.DTALTER >= TO_DATE(?, 'DD/MM/YYYY HH24:MI:SS') AND this.OBSERVACAO LIKE ?`,
      parametros: [
        { valor: p.codparc, tipo: 'I' },
        { valor: p.codvend, tipo: 'I' },
        { valor: dataHoraBr(p.desde), tipo: 'S' },
        { valor: `%${p.marca}%`, tipo: 'S' },
      ],
      ordem: 'this.NUNOTA DESC',
    });
    return l ? int(l.NUNOTA) : null;
  }

  private corpoRest(c: CorpoPedido) {
    const valorTotal =
      Math.round(c.itens.reduce((s, i) => s + i.quantidade * i.valor_unitario, 0) * 100) /
      100;
    return {
      data: c.data,
      hora: c.hora,
      codigoCliente: c.codparc,
      codigoVendedor: c.codvend,
      // Colunas do dicionário: o REST aceita no cabeçalho (medido no sandbox).
      CODTIPVENDA: c.codtipvenda,
      ...(c.observacao ? { observacao: c.observacao } : {}),
      ...(c.tipfrete ? { TIPFRETE: c.tipfrete } : {}),
      ...(c.cif_fob ? { CIF_FOB: c.cif_fob } : {}),
      ...(c.vlrfrete && c.vlrfrete > 0 ? { valorFrete: c.vlrfrete } : {}),
      ...(c.codparctransp ? { CODPARCTRANSP: c.codparctransp } : {}),
      ...(c.entrega
        ? {
            CODCONTATOENTREGA: c.entrega.codcontato,
            CODCIDDESTINO: c.entrega.codcid,
            CODUFDESTINO: c.entrega.coduf,
          }
        : {}),
      valorTotal,
      itens: c.itens.map((i, idx) => ({
        sequencia: idx + 1,
        codigoProduto: i.codprod,
        unidade: i.codvol,
        quantidade: i.quantidade,
        valorUnitario: i.valor_unitario,
        ...(i.valor_desconto > 0 ? { valorDesconto: i.valor_desconto } : {}),
        codigoLocalEstoque: i.codlocal,
        controle: i.controle || ' ',
      })),
    };
  }

  private async erroLegivel<T>(f: () => Promise<T>): Promise<T> {
    try {
      return await f();
    } catch (e) {
      if (
        e instanceof GatewayError &&
        e.status >= 400 &&
        e.status < 500 &&
        e.status !== 401 &&
        e.status !== 403
      ) {
        this.logger.warn(`Pedido recusado pelo ERP: ${e.status} ${e.detalhe ?? e.message}`);
        throw new BadRequestException(mensagemErp(e.detalhe ?? e.message));
      }
      throw e;
    }
  }
}

export function chavePreco(codprod: number, codvol: string) {
  return `${codprod}|${codvol.trim().toUpperCase()}`;
}

const dois = (n: number) => String(n).padStart(2, '0');

/** dd/mm/aaaa no fuso de Brasília. */
export function dataBr(d: Date): string {
  const [a, m, dia] = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
  })
    .format(d)
    .split('-');
  return `${dia}/${m}/${a}`;
}

/**
 * HH:mm:ss no fuso de Brasília. Com segundos: o ERP recusa dois pedidos do
 * mesmo cliente e vendedor na mesma data e hora (medido no sandbox).
 */
export function horaBr(d: Date): string {
  return dataHoraBr(d).slice(11);
}

function dataHoraBr(d: Date): string {
  const [h, m, s] = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
    .format(d)
    .split(':');
  return `${dataBr(d)} ${dois(Number(h) % 24)}:${m}:${s}`;
}
