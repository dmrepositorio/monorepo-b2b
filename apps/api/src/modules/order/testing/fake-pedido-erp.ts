/**
 * Dublês em memória para os testes do pedido pela API Gateway (#14).
 *
 * Só os specs importam este arquivo. Não usa `jest` de propósito: ele entra
 * no `tsconfig.build.json` (não é *.spec.ts), e as chamadas ficam registradas
 * em `chamadas` para os testes conferirem.
 */
import { BadRequestException } from '@nestjs/common';
import { GatewayError } from '../../erp-gateway/gateway.client';
import type { EnderecoEntrega } from '../../sankhya/sankhya.repository';
import {
  CabecalhoErp,
  chavePreco,
  ContextoPreco,
  CorpoPedido,
  FiltroListaErp,
  ItemErp,
  ItemSimulado,
  NotaModelo,
  UnidadeErp,
} from '../pedido-erp.service';

type ProdutoFake = {
  codprod: number;
  descrprod: string;
  referencia: string | null;
  /** Unidade padrão (fator 1). */
  codvol: string;
  /** Preço na unidade padrão. Sem preço: o produto fica fora do mapa de `precos`. */
  preco: number | null;
  alternativas: { codvol: string; fator: number; multipvlr?: number }[];
};

type PedidoFake = {
  tipmov: string;
  cab: CabecalhoErp;
  itens: ItemErp[];
};

type MetodoFalhavel = 'incluir' | 'alterar' | 'precos' | 'simular' | 'cabecalho' | 'listar';

type Falha = { erro: () => Error; vezes: number; gravarAntes?: boolean };

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Fake do `PedidoErpService`: guarda cabeçalho e itens num Map, dá NUNOTA no
 * `incluir`, aplica o `alterar` (PUT substitui tudo) e responde listagem,
 * unidades, preço e simulação. A empresa "confirma" ou "fatura" pelos
 * helpers `confirmarNaEmpresa` e `faturar`.
 */
export class FakePedidoErp {
  pedidos = new Map<number, PedidoFake>();
  produtos = new Map<number, ProdutoFake>();
  proximoNunota = 5_000_000;
  modelo: NotaModelo = { nunota: 3369209, codemp: 1, codtipoper: 1000, codtipvenda: null };
  /** Produto não cadastrado vira um produto "UN" com este preço (null = sem preço). */
  precoPadrao: number | null = 100;
  /** Local e controle que o simulador devolve. */
  localPadrao = 101;
  /** Recusa do simulador por produto (mensagem do ERP). */
  recusas = new Map<number, string>();
  /** Chamado dentro do `incluir`, antes de gravar (concorrência). */
  antesDeIncluir: (() => Promise<void>) | null = null;

  chamadas = {
    incluir: [] as CorpoPedido[],
    alterar: [] as { nunota: number; corpo: CorpoPedido }[],
    precos: [] as { ctx: ContextoPreco; itens: { codprod: number; codvol: string; quantidade: number }[] }[],
    simular: [] as { ctx: ContextoPreco; codprod: number; qtdneg: number; vlrunit: number }[],
    recemGravado: 0,
  };

  private falhas = new Map<MetodoFalhavel, Falha[]>();

  reset() {
    this.pedidos.clear();
    this.produtos.clear();
    this.proximoNunota = 5_000_000;
    this.precoPadrao = 100;
    this.localPadrao = 101;
    this.recusas.clear();
    this.antesDeIncluir = null;
    this.falhas.clear();
    this.limparChamadas();
  }

  limparChamadas() {
    this.chamadas.incluir.length = 0;
    this.chamadas.alterar.length = 0;
    this.chamadas.precos.length = 0;
    this.chamadas.simular.length = 0;
    this.chamadas.recemGravado = 0;
  }

  /** Quantas gravações (POST + PUT) chegaram ao ERP. */
  get escritas() {
    return this.chamadas.incluir.length + this.chamadas.alterar.length;
  }

  // ---------------------------------------------------------------- cenário

  produto(
    codprod: number,
    p: Partial<Omit<ProdutoFake, 'codprod'>> = {},
  ): this {
    this.produtos.set(codprod, {
      codprod,
      descrprod: p.descrprod ?? `PRODUTO ${codprod}`,
      referencia: p.referencia ?? null,
      codvol: p.codvol ?? 'UN',
      preco: p.preco === undefined ? this.precoPadrao : p.preco,
      alternativas: p.alternativas ?? [],
    });
    return this;
  }

  /** Pedido que já está no ERP (gravado antes, por outro caminho, etc.). */
  semear(
    cab: Partial<CabecalhoErp> & { nunota: number },
    itens: Partial<ItemErp>[] = [],
    opcoes: { tipmov?: string } = {},
  ): this {
    const completo: CabecalhoErp = {
      numnota: null,
      dtneg: '2026-12-17',
      codparc: null,
      nomeparc: null,
      cgc_cpf: null,
      vlrnota: 0,
      statusnota: 'A',
      pendente: 'S',
      codtipoper: this.modelo.codtipoper,
      codemp: 1,
      codvend: null,
      codtipvenda: 60,
      descrtipvenda: null,
      vlrfrete: 0,
      cif_fob: null,
      tipfrete: null,
      codparctransp: null,
      nometransp: null,
      vlrdesctot: 0,
      observacao: null,
      dtfatur: null,
      codcontatoentrega: null,
      ...cab,
    };
    const lista: ItemErp[] = itens.map((i, idx) => {
      const qtdneg = i.qtdneg ?? 1;
      const vlrunit = i.vlrunit ?? 100;
      return {
        sequencia: i.sequencia ?? idx + 1,
        codprod: i.codprod ?? 1,
        descrprod: i.descrprod ?? `PRODUTO ${i.codprod ?? 1}`,
        referencia: i.referencia ?? null,
        qtdneg,
        codvol: i.codvol ?? 'UN',
        codvol_padrao: i.codvol_padrao ?? i.codvol ?? 'UN',
        vlrunit,
        vlrtot: i.vlrtot ?? r2(qtdneg * vlrunit),
        vlrdesc: i.vlrdesc ?? 0,
        percdesc: i.percdesc ?? 0,
        codlocal: i.codlocal ?? this.localPadrao,
        controle: i.controle ?? ' ',
      };
    });
    if (cab.vlrnota === undefined) {
      completo.vlrnota = r2(lista.reduce((s, i) => s + i.vlrtot - i.vlrdesc, 0));
    }
    this.pedidos.set(cab.nunota, { tipmov: opcoes.tipmov ?? 'P', cab: completo, itens: lista });
    return this;
  }

  /** A empresa confirmou no ERP (STATUSNOTA 'L'). */
  confirmarNaEmpresa(nunota: number) {
    const p = this.exigir(nunota);
    p.cab.statusnota = 'L';
  }

  faturar(nunota: number, dtfatur = '17/12/2026') {
    const p = this.exigir(nunota);
    p.cab.dtfatur = dtfatur;
    p.cab.pendente = 'N';
  }

  /**
   * Próximas `vezes` chamadas do método falham com o erro. Com
   * `gravarAntes` (só `incluir`), o ERP grava e a resposta se perde
   * (timeout do POST).
   */
  falhar(
    metodo: MetodoFalhavel,
    erro: Error | (() => Error),
    opcoes: { vezes?: number; gravarAntes?: boolean } = {},
  ): this {
    const lista = this.falhas.get(metodo) ?? [];
    lista.push({
      erro: typeof erro === 'function' ? erro : () => erro,
      vezes: opcoes.vezes ?? 1,
      gravarAntes: opcoes.gravarAntes,
    });
    this.falhas.set(metodo, lista);
    return this;
  }

  /** Timeout do POST: o ERP grava o pedido, mas a resposta não chega. */
  timeoutAposGravar(): this {
    return this.falhar('incluir', () => new GatewayError(0, null, null, 'timeout'), {
      gravarAntes: true,
    });
  }

  // ------------------------------------------------ contrato do PedidoErpService

  async notaModelo(): Promise<NotaModelo> {
    return { ...this.modelo };
  }

  async cabecalho(nunota: number): Promise<CabecalhoErp | null> {
    this.talvezFalhar('cabecalho');
    const p = this.pedidos.get(nunota);
    return p && p.tipmov === 'P' ? { ...p.cab } : null;
  }

  async itens(nunota: number): Promise<ItemErp[]> {
    const p = this.pedidos.get(nunota);
    return p ? p.itens.map((i) => ({ ...i })) : [];
  }

  async qtdItens(nunotas: number[]): Promise<Map<number, number>> {
    const mapa = new Map<number, number>();
    for (const n of nunotas) {
      const p = this.pedidos.get(n);
      if (p?.itens.length) mapa.set(n, p.itens.length);
    }
    return mapa;
  }

  async listar(f: FiltroListaErp): Promise<CabecalhoErp[]> {
    this.talvezFalhar('listar');
    const pagina = Math.max(1, f.pagina ?? 1);
    return [...this.pedidos.values()]
      .filter((p) => p.tipmov === 'P')
      .map((p) => p.cab)
      .filter((c) => !f.codvend || c.codvend === f.codvend)
      .filter((c) => !f.codparc || c.codparc === f.codparc)
      .filter((c) => !f.nunotas || f.nunotas.includes(c.nunota))
      .sort((a, b) => b.nunota - a.nunota)
      .slice((pagina - 1) * f.limite, pagina * f.limite)
      .map((c) => ({ ...c }));
  }

  async unidades(codprods: number[]): Promise<UnidadeErp[]> {
    const res: UnidadeErp[] = [];
    for (const codprod of [...new Set(codprods)]) {
      const p = this.produtoDe(codprod);
      res.push({ codprod, codvol: p.codvol, descrvol: null, fator: 1, multipvlr: 1 });
      for (const a of p.alternativas) {
        res.push({
          codprod,
          codvol: a.codvol,
          descrvol: null,
          fator: a.fator,
          multipvlr: a.multipvlr ?? 1,
        });
      }
    }
    return res;
  }

  /** Preço na unidade pedida, como o REST: padrão × fator × MULTIPVLR. */
  async precos(
    ctx: ContextoPreco,
    itens: { codprod: number; codvol: string; quantidade: number }[],
  ): Promise<Map<string, number>> {
    this.chamadas.precos.push({ ctx, itens: itens.map((i) => ({ ...i })) });
    this.talvezFalhar('precos');
    const mapa = new Map<string, number>();
    for (const i of itens) {
      const p = this.produtoDe(i.codprod);
      if (!(p.preco && p.preco > 0)) continue;
      const alt = p.alternativas.find((a) => a.codvol === i.codvol);
      const valor = alt ? p.preco * alt.fator * (alt.multipvlr ?? 1) : p.preco;
      mapa.set(chavePreco(i.codprod, i.codvol), r2(valor));
    }
    return mapa;
  }

  async simular(
    ctx: ContextoPreco,
    item: { codprod: number; qtdneg: number; vlrunit: number },
  ): Promise<ItemSimulado> {
    this.chamadas.simular.push({ ctx, ...item });
    this.talvezFalhar('simular');
    const recusa = this.recusas.get(item.codprod);
    if (recusa) {
      throw new BadRequestException(`Produto ${item.codprod}: ${recusa}`);
    }
    return { codlocal: this.localPadrao, controle: ' ' };
  }

  async simularTodos(
    ctx: ContextoPreco,
    itens: { codprod: number; qtdneg: number; vlrunit: number }[],
  ): Promise<ItemSimulado[]> {
    const res: ItemSimulado[] = [];
    for (const i of itens) res.push(await this.simular(ctx, i));
    return res;
  }

  async incluir(corpo: CorpoPedido): Promise<number> {
    this.chamadas.incluir.push(clonar(corpo));
    if (this.antesDeIncluir) {
      const hook = this.antesDeIncluir;
      this.antesDeIncluir = null;
      await hook();
    }
    const falha = this.proximaFalha('incluir');
    if (falha && !falha.gravarAntes) throw falha.erro();
    const nunota = ++this.proximoNunota;
    this.pedidos.set(nunota, {
      tipmov: 'P',
      cab: this.cabecalhoDe(nunota, corpo),
      itens: this.itensDe(corpo),
    });
    if (falha) throw falha.erro();
    return nunota;
  }

  async alterar(nunota: number, corpo: CorpoPedido): Promise<void> {
    this.chamadas.alterar.push({ nunota, corpo: clonar(corpo) });
    this.talvezFalhar('alterar');
    const p = this.pedidos.get(nunota);
    if (!p || p.cab.statusnota !== 'A' || p.cab.dtfatur) {
      // O REST só altera pedido "a confirmar".
      throw new BadRequestException(`Pedido ${nunota} não pode ser alterado.`);
    }
    const anterior = p.cab;
    p.cab = {
      ...this.cabecalhoDe(nunota, corpo),
      dtneg: anterior.dtneg,
      codemp: anterior.codemp,
      codcontatoentrega: corpo.entrega?.codcontato ?? anterior.codcontatoentrega,
    };
    p.itens = this.itensDe(corpo);
  }

  async recemGravado(p: {
    desde: Date;
    codparc: number;
    codvend: number;
    marca: string;
  }): Promise<number | null> {
    this.chamadas.recemGravado++;
    const achado = [...this.pedidos.entries()]
      .filter(
        ([, x]) =>
          x.tipmov === 'P' &&
          x.cab.codparc === p.codparc &&
          x.cab.codvend === p.codvend &&
          (x.cab.observacao ?? '').includes(p.marca),
      )
      .sort(([a], [b]) => b - a)[0];
    return achado ? achado[0] : null;
  }

  // ---------------------------------------------------------------- interno

  private produtoDe(codprod: number): ProdutoFake {
    return (
      this.produtos.get(codprod) ?? {
        codprod,
        descrprod: `PRODUTO ${codprod}`,
        referencia: null,
        codvol: 'UN',
        preco: this.precoPadrao,
        alternativas: [],
      }
    );
  }

  private exigir(nunota: number) {
    const p = this.pedidos.get(nunota);
    if (!p) throw new Error(`FakePedidoErp: pedido ${nunota} não existe`);
    return p;
  }

  private proximaFalha(metodo: MetodoFalhavel): Falha | null {
    const lista = this.falhas.get(metodo);
    const f = lista?.[0];
    if (!f) return null;
    f.vezes--;
    if (f.vezes <= 0) lista!.shift();
    return f;
  }

  private talvezFalhar(metodo: MetodoFalhavel) {
    const f = this.proximaFalha(metodo);
    if (f) throw f.erro();
  }

  private cabecalhoDe(nunota: number, c: CorpoPedido): CabecalhoErp {
    const itens = this.itensDe(c);
    const vlrfrete = c.vlrfrete && c.vlrfrete > 0 ? c.vlrfrete : 0;
    return {
      nunota,
      numnota: null,
      dtneg: '2026-12-17',
      codparc: c.codparc,
      nomeparc: `CLIENTE ${c.codparc}`,
      cgc_cpf: null,
      vlrnota: r2(itens.reduce((s, i) => s + i.vlrtot - i.vlrdesc, 0) + vlrfrete),
      statusnota: 'A',
      pendente: 'S',
      codtipoper: this.modelo.codtipoper,
      codemp: this.modelo.codemp,
      codvend: c.codvend,
      codtipvenda: c.codtipvenda,
      descrtipvenda: null,
      vlrfrete,
      cif_fob: c.cif_fob ?? null,
      tipfrete: c.tipfrete ?? null,
      codparctransp: c.codparctransp ?? null,
      nometransp: null,
      vlrdesctot: r2(itens.reduce((s, i) => s + i.vlrdesc, 0)),
      observacao: c.observacao ?? null,
      dtfatur: null,
      codcontatoentrega: c.entrega?.codcontato ?? null,
    };
  }

  /** Como o ERP grava: QTDNEG e VLRUNIT na unidade padrão, CODVOL o escolhido. */
  private itensDe(c: CorpoPedido): ItemErp[] {
    return c.itens.map((i, idx) => {
      const p = this.produtoDe(i.codprod);
      const alt = p.alternativas.find((a) => a.codvol === i.codvol);
      const fator = alt ? alt.fator : 1;
      const qtdneg = i.quantidade * fator;
      const vlrunit = i.valor_unitario / fator;
      const vlrtot = r2(qtdneg * vlrunit);
      return {
        sequencia: idx + 1,
        codprod: i.codprod,
        descrprod: p.descrprod,
        referencia: p.referencia,
        qtdneg,
        codvol: i.codvol,
        codvol_padrao: p.codvol,
        vlrunit,
        vlrtot,
        vlrdesc: i.valor_desconto,
        percdesc: vlrtot ? r2((i.valor_desconto / vlrtot) * 100) : 0,
        codlocal: i.codlocal,
        controle: i.controle,
      };
    });
  }
}

function clonar<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/**
 * Fake do `ClientesErpService` para a posse (AcessoService) e o pagador
 * (Mercado Pago). `emUso()` true: a posse sai de `pedido()`/`daCarteira()`,
 * lidos do fake do ERP e da carteira informada.
 */
export function fakeClientesErp(opcoes: {
  erp?: FakePedidoErp;
  /** codparc → codvend dono da carteira. */
  carteira?: Map<number, number>;
  clientes?: Map<number, Record<string, unknown>>;
  emUso?: boolean;
}) {
  const chamadas = { pedido: [] as number[], daCarteira: [] as [number, number][] };
  return {
    chamadas,
    emUso: () => opcoes.emUso ?? true,
    async pedido(nunota: number) {
      chamadas.pedido.push(nunota);
      const c = opcoes.erp ? await opcoes.erp.cabecalho(nunota) : null;
      return c ? { codvend: c.codvend, codparc: c.codparc } : null;
    },
    async daCarteira(codparc: number, codvend: number) {
      chamadas.daCarteira.push([codparc, codvend]);
      return opcoes.carteira?.get(Number(codparc)) === Number(codvend);
    },
    async porCodigo(codparc: number) {
      return (opcoes.clientes?.get(Number(codparc)) as any) ?? null;
    },
  };
}

/** Fake do `ClientesEntregaService`: endereços por cliente e a UF do cadastro. */
export function fakeEntrega(
  enderecos = new Map<number, EnderecoEntrega[]>(),
  ufs = new Map<number, { codcid: number; coduf: number; uf: string }>(),
) {
  return {
    enderecos: async (codparc: number, codcontato?: number) =>
      (enderecos.get(codparc) ?? []).filter(
        (e) => codcontato == null || e.codcontato === codcontato,
      ),
    ufDoParceiro: async (codparc: number) => ufs.get(codparc) ?? null,
  };
}

export type EnvioRow = {
  id: bigint;
  uuid: string;
  nunota: number | null;
  revisao: number;
  origem: string | null;
  codparc: number | null;
  codvend: number | null;
  nunota_principal: number | null;
  aguarda_complemento: boolean;
  enviado_em: Date | null;
  created_at: Date;
  updated_at: Date;
};

/**
 * `order_submissions` em memória, com a UNIQUE(uuid) e os filtros que o
 * OrderService usa (nunota, enviado_em null, gt/in, codvend/codparc).
 */
export function criarTabelaEnvios() {
  const porUuid = new Map<string, EnvioRow>();
  let seq = 1n;
  let relogio = 0;
  // updated_at estritamente crescente: o findFirst ordena por ele.
  const agora = () => new Date(Date.UTC(2026, 11, 17) + ++relogio);

  const casa = (row: EnvioRow, where: any = {}): boolean => {
    if (where.uuid !== undefined && row.uuid !== where.uuid) return false;
    if (where.enviado_em === null && row.enviado_em !== null) return false;
    if (where.codvend !== undefined && row.codvend !== where.codvend) return false;
    if (where.codparc !== undefined && row.codparc !== where.codparc) return false;
    const n = where.nunota;
    if (n !== undefined) {
      if (n === null || typeof n === 'number') {
        if (row.nunota !== n) return false;
      } else {
        if (n.in && !n.in.includes(row.nunota)) return false;
        if (n.gt !== undefined && !(row.nunota != null && row.nunota > n.gt)) return false;
      }
    }
    return true;
  };

  const tabela = {
    linhas: porUuid,
    reset() {
      porUuid.clear();
      seq = 1n;
    },
    size: () => porUuid.size,
    porNunota: (nunota: number) => [...porUuid.values()].find((r) => r.nunota === nunota),
    /** Linha já existente (pedido enviado antes deste teste). */
    semear(row: Partial<EnvioRow> & { uuid: string }) {
      const t = agora();
      porUuid.set(row.uuid, {
        id: seq++,
        nunota: null,
        revisao: 0,
        origem: null,
        codparc: null,
        codvend: null,
        nunota_principal: null,
        aguarda_complemento: false,
        enviado_em: null,
        created_at: t,
        updated_at: t,
        ...row,
      });
    },
    async create({ data }: { data: { uuid: string } }) {
      if (porUuid.has(data.uuid)) {
        throw Object.assign(new Error('Unique constraint failed on the fields: (`uuid`)'), {
          code: 'P2002',
        });
      }
      tabela.semear({ uuid: data.uuid });
      return { ...porUuid.get(data.uuid)! };
    },
    async findUnique({ where }: { where: { uuid: string } }) {
      const r = porUuid.get(where.uuid);
      return r ? { ...r } : null;
    },
    async findFirst({ where }: { where: any }) {
      const r = [...porUuid.values()]
        .filter((x) => casa(x, where))
        .sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime())[0];
      return r ? { ...r } : null;
    },
    async findMany({ where, take }: { where?: any; take?: number }) {
      return [...porUuid.values()]
        .filter((x) => casa(x, where))
        .sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime())
        .slice(0, take ?? undefined)
        .map((x) => ({ ...x }));
    },
    async update({ where, data }: { where: { uuid: string }; data: Partial<EnvioRow> }) {
      const r = porUuid.get(where.uuid);
      if (!r) throw new Error(`order_submissions não encontrada: ${where.uuid}`);
      Object.assign(r, data, { updated_at: agora() });
      return { ...r };
    },
    async updateMany({ where, data }: { where: any; data: Partial<EnvioRow> }) {
      let count = 0;
      for (const r of porUuid.values()) {
        if (!casa(r, where)) continue;
        Object.assign(r, data, { updated_at: agora() });
        count++;
      }
      return { count };
    },
    async deleteMany({ where }: { where: any }) {
      let count = 0;
      for (const [k, r] of [...porUuid.entries()]) {
        if (!casa(r, where)) continue;
        porUuid.delete(k);
        count++;
      }
      return { count };
    },
  };
  return tabela;
}
