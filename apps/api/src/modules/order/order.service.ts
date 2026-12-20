import { CODPARC_A_COMBINAR, CODPARC_RETIRADA } from '../carrier/opcoes-especiais';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GatewayTimeoutException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { Sessao } from '../../common/auth/session.decorator';
import { onlyDigits } from '../../common/utils/documento.util';
import {
  CreateOrderDto,
  CreateOrderItemDto,
  ORDER_UUID_REGEX,
} from './dto/create-order.dto';
import { SaveOrderItemDto } from './dto/order-item.dto';
import { unidadesPorProduto } from '../product/unidades';
import { SettingsService } from '../settings/settings.service';
import { GatewayError } from '../erp-gateway/gateway.client';
import { ClientesEntregaService } from '../erp-gateway/clientes-entrega.service';
import { NegotiationService } from '../negotiation/negotiation.service';
import { CatalogoConfigService } from '../catalogo-erp/catalogo-config.service';
import {
  CabecalhoErp,
  chavePreco,
  ContextoPreco,
  CorpoPedido,
  dataBr,
  horaBr,
  ItemErp,
  PedidoErpService,
} from './pedido-erp.service';

/**
 * Pedido do B2B no Sankhya, só pela API Gateway (#14).
 *
 * O pedido em montagem fica no aparelho (app: SQLite; loja: localStorage) e
 * só sobe no "Enviar": `POST /orders` grava no ERP pelo REST, onde ele entra
 * "a confirmar", e o `POST /orders/:nunota/confirmar` em seguida encerra a
 * edição no B2B. Quem confirma (ou cancela) no ERP é a empresa: o REST não
 * confirma, não consulta e não cancela pedido não confirmado.
 *
 * O que ia em campos AD_* da Social (origem, marca de rascunho, complemento)
 * fica em `order_submissions`.
 */

/// STATUSNOTA do Sankhya. Pedido do REST nasce 'A' (a confirmar).
const STATUS: Record<string, string> = {
  A: 'A confirmar',
  L: 'Confirmado',
  P: 'Pendente',
};

/// CIF_FOB do cabeçalho: quem paga o frete.
const CIF_FOB: Record<string, string> = {
  C: 'CIF (a empresa paga)',
  F: 'FOB (o cliente paga)',
  S: 'Sem frete',
  R: 'Retira',
};

/** Status de `mercadopago_orders` que bloqueiam edição/descarte in-place do rascunho (F1). */
const STATUS_MP_ORDER_BLOQUEIA_EDICAO = new Set([
  'aguardando_pagamento',
  'confirmando_erp',
  'erro_confirmacao_erp',
  'confirmado_erp',
  'confirmado_teste',
  'revisao_manual',
]);

/**
 * Status de `mercadopago_orders` que bloqueiam refazer o pedido via `POST /orders`
 * com revisão maior (B2B-31): só se já houver pagamento ativo/aprovado ou
 * confirmação em andamento/feita/revisão manual. `aguardando_pagamento` sem
 * cobrança ativa pode ser refeito.
 */
const STATUS_MP_ORDER_BLOQUEIA_REFAZER = new Set([
  'confirmando_erp',
  'erro_confirmacao_erp',
  'confirmado_erp',
  'confirmado_teste',
  'revisao_manual',
]);

/** Status de `mercadopago_payments` que bloqueiam edição/descarte do rascunho (F1). */
const STATUS_MP_PAYMENT_BLOQUEIA_EDICAO = [
  'creating',
  'pending',
  'in_process',
  'approved',
];

/** O POST passou do tempo: procura o pedido no ERP por mais um minuto. */
const TENTATIVAS_RECUPERAR = 6;
const ESPERA_RECUPERAR_MS = 10_000;

export type FiltroPedidos = { busca?: string; pagina?: number };

type Envio = {
  uuid: string;
  nunota: number | null;
  revisao: number;
  origem: string | null;
  codparc: number | null;
  codvend: number | null;
  nunota_principal: number | null;
  aguarda_complemento: boolean;
  enviado_em: Date | null;
};

type ItemAgrupado = CreateOrderItemDto & {
  codvol: string;
  fator: number;
  multiplicador: number;
};

@Injectable()
export class OrderService {
  private readonly logger = new Logger(OrderService.name);
  /** Trocável nos testes. */
  dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  constructor(
    private readonly erp: PedidoErpService,
    private readonly entrega: ClientesEntregaService,
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly negociacoes: NegotiationService,
    @Optional() private readonly catalogoConfig?: CatalogoConfigService,
  ) {}

  /**
   * Grava o pedido no ERP pelo REST e devolve no formato do detalhe.
   *
   * Idempotência por `uuid`/`revisao` (`order_submissions`): reenvio com a
   * mesma revisão devolve o que existe (`duplicado`); revisão maior altera o
   * mesmo pedido (PUT) enquanto ele ainda não foi enviado nem confirmado, e
   * cria outro depois disso.
   */
  async create(
    dto: CreateOrderDto,
    exigirDono: (nunota: number) => Promise<void>,
    usuario?: Sessao,
  ) {
    const uuid = typeof dto.uuid === 'string' ? dto.uuid.toLowerCase() : '';
    if (!uuid || !ORDER_UUID_REGEX.test(uuid)) {
      throw new BadRequestException({
        uuid: ['uuid deve ser um UUID válido (RFC 4122) ou formato legado do app'],
      });
    }
    let codtipvendaOnline: number | null = null;
    if (dto.pagamento_online) {
      if (dto.nunota_principal) {
        throw new BadRequestException(
          'Pedido complemento não suporta pagamento online.',
        );
      }

      const config = await this.settings.credenciaisMercadoPago();
      if (!config.ativo) {
        throw new ConflictException('meio de pagamento indisponível');
      }

      if (config.modo === 'teste') {
        const cnpjSessao = onlyDigits(usuario?.documento ?? '');
        if (
          !config.cnpj_teste ||
          cnpjSessao !== config.cnpj_teste ||
          !config.meios_disponiveis[dto.pagamento_online]
        ) {
          throw new ConflictException('meio de pagamento indisponível');
        }
        return this.criarPedidoTeste(dto, exigirDono, uuid);
      }

      // Modo produção: T2 (409 enquanto não liberado) + D5 (CODTIPVENDA obrigatório).
      codtipvendaOnline = await this.settings.codtipvendaMercadoPago(
        dto.pagamento_online,
      );
      if (!codtipvendaOnline) {
        throw new ConflictException('meio de pagamento indisponível');
      }
      // Ignora qualquer codtipvenda enviado no corpo quando pagamento_online é usado (D4).
      dto.codtipvenda = codtipvendaOnline;
    } else if (dto.codtipvenda != null) {
      // F4: CODTIPVENDA do Mercado Pago só com pagamento_online.
      const codigosMp = await this.settings.codtipvendasMercadoPagoConfigurados();
      if (codigosMp.has(Number(dto.codtipvenda))) {
        throw new ConflictException(
          'Esta forma de pagamento exige pagamento online via Mercado Pago.',
        );
      }
    }

    const revisao = dto.revisao ?? 0;
    const anterior = await this.reservar(uuid);

    // Pedido que ainda pode ser alterado no lugar (PUT). Depois de enviado ou
    // confirmado pela empresa, a revisão maior vira pedido novo.
    let alterarNo: number | null = null;

    if (anterior?.nunota) {
      await exigirDono(anterior.nunota);

      if (revisao <= anterior.revisao) {
        return {
          ...(await this.montarResposta(anterior.nunota, true)),
          revisao: anterior.revisao,
          ...(dto.pagamento_online ? { teste: anterior.nunota < 0 } : {}),
        };
      }

      const anteriorEraOnline = await this.exigirPodeRefazerRascunhoOnline(
        anterior.nunota,
      );

      if (anteriorEraOnline) {
        await this.cancelarPedidoOnlineSemPagamento(anterior.nunota);
      }

      if (anterior.nunota > 0 && (await this.editavel(anterior))) {
        alterarNo = anterior.nunota;
      }
    }

    try {
      const { nunota, avisos, extras } = await this.gravar(dto, uuid, alterarNo);

      if (dto.pagamento_online && codtipvendaOnline) {
        await this.registrarPedidoPagamentoOnline(
          nunota,
          dto.codparc,
          dto.pagamento_online,
          codtipvendaOnline,
        );
      }

      await this.prisma.order_submissions.update({
        where: { uuid },
        data: {
          nunota,
          revisao,
          origem: dto.origem ?? 'vendedor',
          codparc: dto.codparc,
          codvend: dto.codvend,
          nunota_principal: extras.nunota_principal,
          aguarda_complemento: !!dto.aguarda_complemento,
          enviado_em: null,
          updated_at: new Date(),
        },
      });

      return {
        ...(await this.montarResposta(nunota, false)),
        revisao,
        avisos,
        // O REST não devolve as liberações do ERP: a empresa vê na confirmação.
        bloqueado: false,
        ...(dto.pagamento_online ? { teste: false } : {}),
      };
    } catch (erro) {
      // Solta a reserva: o pedido não existe, então o reenvio precisa poder
      // tentar de novo.
      await this.prisma.order_submissions
        .deleteMany({ where: { uuid, nunota: null } })
        .catch(() => undefined);
      throw erro;
    }
  }

  /**
   * T5: pedido sintético de teste SOMENTE no Postgres local, com NUNOTA
   * negativo da SEQUENCE `mercadopago_teste_nunota_seq` e preço do ERP só por
   * LEITURA (preço contextualizado). Nada é gravado no ERP.
   */
  private async criarPedidoTeste(
    dto: CreateOrderDto,
    exigirDono: (nunota: number) => Promise<void>,
    uuid: string,
  ) {
    const metodo = dto.pagamento_online!;
    const revisao = dto.revisao ?? 0;

    const anterior = await this.reservar(uuid);
    if (anterior?.nunota) {
      await exigirDono(anterior.nunota);
      if (revisao <= anterior.revisao) {
        return {
          ...(await this.findByNunota(anterior.nunota)),
          duplicado: true,
          revisao: anterior.revisao,
          avisos: [],
          bloqueado: false,
          teste: true,
        };
      }
      const anteriorEraOnline = await this.exigirPodeRefazerRascunhoOnline(
        anterior.nunota,
      );
      if (anteriorEraOnline) {
        await this.cancelarPedidoOnlineSemPagamento(anterior.nunota);
      }
    }

    try {
      const agrupados = await this.agrupar(dto.itens);
      const modelo = await this.erp.notaModelo();
      const ctx: ContextoPreco = {
        codemp: dto.codemp,
        codparc: dto.codparc,
        codvend: dto.codvend,
        codtipvenda: Number(dto.codtipvenda) || modelo.codtipvenda || 0,
      };
      const precos = await this.erp.precos(
        ctx,
        agrupados.map((i) => ({ codprod: i.codprod, codvol: i.codvol, quantidade: i.quantidade })),
      );

      const itensFormatados = agrupados.map((item, idx) => {
        const valorUnitario = precos.get(chavePreco(item.codprod, item.codvol)) ?? 0;
        if (!(valorUnitario > 0)) {
          throw new BadRequestException(
            `Produto ${item.codprod} sem preço disponível para este cliente.`,
          );
        }
        const unit = Math.round(valorUnitario * 100) / 100;
        return {
          sequencia: idx + 1,
          codprod: item.codprod,
          descrprod: null as string | null,
          referencia: null as string | null,
          quantidade: item.quantidade,
          valor_unitario: unit,
          valor_total: Math.round(unit * item.quantidade * 100) / 100,
          preco_base: unit,
          desconto_percentual: 0,
          unidade: item.codvol,
        };
      });

      const valor =
        Math.round(
          itensFormatados.reduce((acc, i) => acc + i.valor_total, 0) * 100,
        ) / 100;

      if (!(valor > 0)) {
        throw new BadRequestException(
          'O pedido de teste não possui valor válido para pagamento.',
        );
      }

      const seqRows = await this.prisma.$queryRawUnsafe<
        Array<{ nextval: bigint | number | string }>
      >(`SELECT nextval('mercadopago_teste_nunota_seq') AS nextval`);
      const seqVal = Number(seqRows?.[0]?.nextval ?? 0);
      if (!Number.isInteger(seqVal) || seqVal < 1) {
        throw new BadRequestException(
          'Não foi possível gerar identificador para o pedido de teste.',
        );
      }
      const nunota = -seqVal;

      const observacao = dto.observacao?.trim() || null;

      await this.prisma.mercadopago_orders.create({
        data: {
          nunota,
          codparc: dto.codparc,
          metodo,
          codtipvenda: 0,
          status: 'aguardando_pagamento',
        },
      });

      await this.prisma.mercadopago_test_orders.create({
        data: {
          nunota,
          codparc: dto.codparc,
          codemp: dto.codemp,
          codvend: dto.codvend,
          valor,
          observacao,
          itens: itensFormatados as unknown as Prisma.InputJsonValue,
        },
      });

      await this.prisma.order_submissions.update({
        where: { uuid },
        data: {
          nunota,
          revisao,
          origem: dto.origem ?? 'empresa',
          codparc: dto.codparc,
          codvend: dto.codvend,
          updated_at: new Date(),
        },
      });

      return {
        nunota,
        numnota: null,
        dtneg: new Date().toISOString().slice(0, 10),
        codparc: dto.codparc,
        nomeparc: null,
        cgc_cpf: null,
        valor,
        status: 'A',
        status_desc: STATUS.A,
        pendente: true,
        codtipoper: modelo.codtipoper,
        codemp: dto.codemp,
        codvend: dto.codvend,
        rascunho: true,
        qtd_itens: itensFormatados.length,
        frete: {
          valor: 0,
          cif_fob: null,
          cif_fob_desc: null,
          tipfrete: dto.tipfrete ?? 'S',
        },
        pagamento: null,
        transportadora: null,
        redespacho: null,
        desconto: 0,
        observacao,
        itens: itensFormatados,
        duplicado: false,
        revisao,
        avisos: [],
        bloqueado: false,
        teste: true,
      };
    } catch (erro) {
      await this.prisma.order_submissions
        .deleteMany({ where: { uuid, nunota: null } })
        .catch(() => undefined);
      throw erro;
    }
  }

  /**
   * F1: Bloqueia alteração ou descarte enquanto houver pagamento online
   * `creating`, `pending`, `in_process` ou `approved`, ou linha em
   * `mercadopago_orders` em estado bloqueante.
   */
  private async exigirPedidoSemPagamentoOnlineBloqueante(
    nunota: number,
    acao: 'alterado' | 'descartado',
  ) {
    const [pedidoOnline, pagamentoAtivo] = await Promise.all([
      this.prisma.mercadopago_orders.findUnique({
        where: { nunota },
        select: {
          status: true,
          confirmado_erp_em: true,
          mp_payment_id_aprovado: true,
        },
      }),
      this.prisma.mercadopago_payments.findFirst({
        where: {
          nunota,
          status: { in: STATUS_MP_PAYMENT_BLOQUEIA_EDICAO },
        },
        select: { id: true, status: true },
      }),
    ]);

    const orderBloqueia =
      pedidoOnline !== null &&
      (pedidoOnline.confirmado_erp_em !== null ||
        pedidoOnline.mp_payment_id_aprovado !== null ||
        STATUS_MP_ORDER_BLOQUEIA_EDICAO.has(pedidoOnline.status));

    if (pagamentoAtivo || orderBloqueia) {
      throw new ConflictException(
        `Este pedido possui pagamento online em andamento ou aprovado e não pode ser ${acao}.`,
      );
    }
  }

  /**
   * Valida se o pedido anterior pode ser refeito via `POST /orders` com
   * revisão maior. Devolve se ele era de pagamento online.
   */
  private async exigirPodeRefazerRascunhoOnline(nunota: number): Promise<boolean> {
    const [pedidoOnline, pagamentoAtivo] = await Promise.all([
      this.prisma.mercadopago_orders.findUnique({
        where: { nunota },
        select: {
          status: true,
          confirmado_erp_em: true,
          mp_payment_id_aprovado: true,
        },
      }),
      this.prisma.mercadopago_payments.findFirst({
        where: {
          nunota,
          status: { in: STATUS_MP_PAYMENT_BLOQUEIA_EDICAO },
        },
        select: { id: true, status: true },
      }),
    ]);

    const orderBloqueia =
      pedidoOnline !== null &&
      (pedidoOnline.confirmado_erp_em !== null ||
        pedidoOnline.mp_payment_id_aprovado !== null ||
        STATUS_MP_ORDER_BLOQUEIA_REFAZER.has(pedidoOnline.status));

    if (pagamentoAtivo || orderBloqueia) {
      throw new ConflictException(
        'Este pedido possui pagamento online em andamento ou aprovado e não pode ser alterado.',
      );
    }

    return pedidoOnline !== null;
  }

  private async cancelarPedidoOnlineSemPagamento(nunota: number) {
    if (typeof this.prisma.mercadopago_orders?.updateMany !== 'function') return;
    await this.prisma.mercadopago_orders
      .updateMany({
        where: {
          nunota,
          status: 'aguardando_pagamento',
          confirmado_erp_em: null,
          mp_payment_id_aprovado: null,
        },
        data: {
          status: 'cancelado',
          updated_at: new Date(),
        },
      })
      .catch(() => undefined);
  }

  private async registrarPedidoPagamentoOnline(
    nunota: number,
    codparc: number,
    metodo: 'cartao' | 'pix' | 'boleto',
    codtipvenda: number,
  ) {
    await this.prisma.mercadopago_orders.upsert({
      where: { nunota },
      create: {
        nunota,
        codparc,
        metodo,
        codtipvenda,
        status: 'aguardando_pagamento',
      },
      update: {
        metodo,
        codtipvenda,
        // Alterado no lugar (revisão maior): a cobrança anterior foi cancelada.
        status: 'aguardando_pagamento',
        updated_at: new Date(),
      },
    });
  }

  /**
   * Pedido principal de um complemento, conferido antes de gravar: foi enviado
   * pelo B2B marcado "Aguarda Complemento", é do mesmo cliente e não foi
   * atendido.
   */
  async principal(nunota: number, codparc: number) {
    const [envio, p] = await Promise.all([
      this.envioDe(nunota),
      this.erp.cabecalho(nunota),
    ]);
    if (!p) {
      throw new BadRequestException(`Pedido principal ${nunota} não encontrado.`);
    }
    if (Number(p.codparc) !== Number(codparc)) {
      throw new BadRequestException(`O pedido principal ${nunota} é de outro cliente.`);
    }
    if (!envio?.aguarda_complemento) {
      throw new BadRequestException(
        `O pedido principal ${nunota} não está marcado como Aguarda Complemento.`,
      );
    }
    if (p.dtfatur || p.pendente === 'N') {
      throw new BadRequestException(
        `O pedido principal ${nunota} já foi faturado e não aceita complemento.`,
      );
    }
    const endereco = p.codcontatoentrega
      ? (await this.entrega.enderecos(Number(p.codparc), p.codcontatoentrega))[0]
      : null;
    return {
      nunota: p.nunota,
      codcontato_entrega: p.codcontatoentrega,
      endereco_entrega: endereco
        ? [endereco.logradouro, endereco.numero].filter(Boolean).join(', ') || null
        : null,
      cidade_entrega: endereco
        ? [endereco.cidade, endereco.uf].filter(Boolean).join(' - ') || null
        : null,
      codparctransp: p.codparctransp,
      nometransp: p.nometransp,
      codtipvenda: Number(p.codtipvenda),
      pagamento: p.descrtipvenda,
    };
  }

  /**
   * Endereço de entrega do cliente, conferido antes de gravar: precisa ser
   * contato dele, com endereço, na UF do cadastro.
   */
  private async enderecoEntrega(codparc: number, codcontato: number) {
    const [endereco] = await this.entrega.enderecos(codparc, codcontato);
    if (!endereco) {
      throw new BadRequestException('Endereço de entrega não encontrado para este cliente.');
    }
    const local = await this.entrega.ufDoParceiro(codparc);
    if (!local || endereco.uf !== local.uf) {
      throw new BadRequestException(
        `A entrega precisa ser em ${local?.uf ?? 'mesma UF do cliente'}, a UF do cliente.`,
      );
    }
    return { codcontato, codcid: Number(endereco.codcid), coduf: local.coduf };
  }

  /**
   * Local de estoque por produto: o de maior saldo (estoque - reservado) no
   * espelho da empresa, só entre os locais que vendem (catálogo).
   */
  private async localComSaldo(codemp: number, codprods: number[]): Promise<Map<number, number>> {
    const locais = (await this.catalogoConfig?.locaisVenda()) ?? null;
    const linhas = await this.prisma.erp_estoque.findMany({
      where: {
        codemp,
        codprod: { in: codprods },
        ...(locais ? { codlocal: { in: locais } } : {}),
      },
      select: { codprod: true, codlocal: true, estoque: true, reservado: true },
    });
    const melhor = new Map<number, { codlocal: number; saldo: number }>();
    for (const l of linhas) {
      const saldo = Number(l.estoque) - Number(l.reservado);
      const atual = melhor.get(l.codprod);
      if (!atual || saldo > atual.saldo) melhor.set(l.codprod, { codlocal: l.codlocal, saldo });
    }
    return new Map([...melhor].map(([codprod, v]) => [codprod, v.codlocal]));
  }

  /**
   * Monta e grava o pedido (POST, ou PUT em `alterarNo`).
   *
   * Preço: o do ERP para o cliente (preço contextualizado, na unidade
   * escolhida). Preço ajustado pelo vendedor vai como preço maior ou como
   * desconto no item. Cada item passa pelo simulador do ERP antes, que recusa
   * com a mensagem do ERP e diz o local e o controle.
   */
  private async gravar(dto: CreateOrderDto, uuid: string, alterarNo: number | null) {
    // Complemento herda do principal entrega, transportadora e negociação.
    const principal = dto.nunota_principal
      ? await this.principal(dto.nunota_principal, dto.codparc)
      : null;
    if (principal) {
      if (dto.aguarda_complemento) {
        throw new BadRequestException(
          'Complemento não marca "Aguarda Complemento": isso fica no pedido principal.',
        );
      }
      dto.codcontato_entrega = principal.codcontato_entrega ?? undefined;
      dto.codparctransp = principal.codparctransp ?? dto.codparctransp;
      dto.codtipvenda = principal.codtipvenda;
    }

    if (!dto.codtipvenda) {
      throw new BadRequestException('Negociação inválida.');
    }
    // Grupo de autorização (GRUPOAUTOR): o ERP recusaria com CORE_E01861.
    await this.negociacoes.exigirAutorizada(dto.codparc, Number(dto.codtipvenda));

    if (!dto.pagamento_online) {
      const codigosMp = await this.settings.codtipvendasMercadoPagoConfigurados();
      if (codigosMp.has(Number(dto.codtipvenda))) {
        throw new ConflictException(
          'Esta forma de pagamento exige pagamento online via Mercado Pago.',
        );
      }
    }

    // Entrega em endereço salvo exige a transportadora escolhida para aquela cidade.
    if (dto.codcontato_entrega && !dto.codparctransp) {
      throw new BadRequestException(
        'Escolha a transportadora para a cidade do endereço de entrega.',
      );
    }
    const entrega = dto.codcontato_entrega
      ? await this.enderecoEntrega(dto.codparc, dto.codcontato_entrega)
      : null;

    const agrupados = await this.agrupar(dto.itens);
    if ((dto.origem ?? 'vendedor') !== 'vendedor' && agrupados.some((i) => i.preco_ajustado != null)) {
      throw new ForbiddenException('Só o vendedor pode ajustar o preço.');
    }

    const ctx: ContextoPreco = {
      codemp: dto.codemp,
      codparc: dto.codparc,
      codvend: dto.codvend,
      codtipvenda: Number(dto.codtipvenda),
    };
    const precos = await this.erp.precos(
      ctx,
      agrupados.map((i) => ({ codprod: i.codprod, codvol: i.codvol, quantidade: i.quantidade })),
    );

    const avisos: string[] = [];
    const itens = agrupados.map((item) => {
      const base = precos.get(chavePreco(item.codprod, item.codvol)) ?? 0;
      if (!(base > 0)) {
        throw new BadRequestException(
          `Produto ${item.codprod} sem preço para este cliente nesta negociação.`,
        );
      }
      let valorUnitario = base;
      let desconto = 0;
      const ajuste = item.preco_ajustado;
      if (ajuste != null && Math.abs(ajuste - base) >= 0.005) {
        if (ajuste > base) {
          valorUnitario = ajuste;
        } else {
          desconto = Math.round((base - ajuste) * item.quantidade * 100) / 100;
          const percentual = (1 - ajuste / base) * 100;
          avisos.push(
            `Desconto de ${formatarPercentual(percentual)} no produto ${item.codprod}: ` +
              'a empresa confere na confirmação.',
          );
        }
      }
      return { item, valorUnitario, desconto };
    });

    const simulados = await this.erp.simularTodos(
      ctx,
      itens.map(({ item, valorUnitario, desconto }) => {
        const qtdneg = item.quantidade * item.fator;
        const total = valorUnitario * item.quantidade - desconto;
        return { codprod: item.codprod, qtdneg, vlrunit: qtdneg ? total / qtdneg : 0 };
      }),
    );

    // Sem local no item nem no ERP (TOP e produto sem local padrão): usa o
    // local com mais saldo no espelho, entre os locais que vendem.
    const semLocal = itens
      .filter(({ item }, i) => !item.codlocal && !simulados[i].codlocal)
      .map(({ item }) => item.codprod);
    const localEspelho = semLocal.length
      ? await this.localComSaldo(dto.codemp, semLocal)
      : new Map<number, number>();

    const corpo: CorpoPedido = {
      data: dataBr(new Date()),
      hora: horaBr(new Date()),
      codparc: dto.codparc,
      codvend: dto.codvend,
      codtipvenda: Number(dto.codtipvenda),
      observacao: this.observacao(dto, uuid, principal?.nunota ?? null),
      tipfrete: dto.tipfrete ?? null,
      ...this.freteDoPedido(dto),
      entrega,
      itens: itens.map(({ item, valorUnitario, desconto }, i) => {
        const codlocal =
          item.codlocal ?? simulados[i].codlocal ?? localEspelho.get(item.codprod) ?? null;
        if (!codlocal) {
          throw new BadRequestException(
            `O ERP não indicou o local de estoque do produto ${item.codprod}.`,
          );
        }
        return {
          codprod: item.codprod,
          codvol: item.codvol,
          quantidade: item.quantidade,
          valor_unitario: Math.round(valorUnitario * 10000) / 10000,
          valor_desconto: desconto,
          codlocal,
          controle: simulados[i].controle,
        };
      }),
    };

    let nunota: number;
    if (alterarNo) {
      await this.erp.alterar(alterarNo, corpo);
      nunota = alterarNo;
    } else {
      const desde = new Date(Date.now() - 60_000);
      try {
        nunota = await this.erp.incluir(corpo);
      } catch (erro) {
        if (!(erro instanceof GatewayError) || erro.status !== 0) throw erro;
        nunota = await this.recuperarAposTimeout({
          desde,
          codparc: dto.codparc,
          codvend: dto.codvend,
          marca: marcaB2b(uuid),
        });
      }
    }

    return { nunota, avisos, extras: { nunota_principal: principal?.nunota ?? null } };
  }

  /**
   * Observação do pedido no ERP: a do vendedor/cliente e, numa linha, a marca
   * do B2B (origem e uuid), o complemento e o "aguarda complemento" — o que
   * antes ia nos campos AD_* e a empresa precisa ver ao confirmar.
   */
  /**
   * Frete do cabeçalho. Retirar no local: sem transportadora e sem frete,
   * CIF_FOB 'D' (por conta do destinatário, modFrete 4 na NF-e). Frete a
   * combinar: sem transportadora e sem valor; a empresa fecha no ERP antes de
   * confirmar (a observação avisa). Senão, o frete informado é o que o
   * cliente paga (o app mostrou e somou no total).
   */
  private freteDoPedido(dto: CreateOrderDto) {
    if (dto.codparctransp === CODPARC_RETIRADA) {
      return { cif_fob: 'D', vlrfrete: null, codparctransp: null };
    }
    if (dto.codparctransp === CODPARC_A_COMBINAR) {
      return { cif_fob: null, vlrfrete: null, codparctransp: null };
    }
    return {
      cif_fob: dto.vlrfrete && dto.vlrfrete > 0 ? 'F' : null,
      vlrfrete: dto.vlrfrete ?? null,
      codparctransp: dto.codparctransp ?? null,
    };
  }

  private observacao(dto: CreateOrderDto, uuid: string, principal: number | null) {
    const partes = [
      `${marcaB2b(uuid)} ${dto.origem === 'empresa' ? 'cliente' : 'vendedor'}`,
      principal ? `Complemento do pedido ${principal}` : null,
      dto.aguarda_complemento ? 'Aguarda complemento' : null,
      dto.codparctransp === CODPARC_RETIRADA ? 'Retirar no local' : null,
      dto.codparctransp === CODPARC_A_COMBINAR ? 'Frete a combinar' : null,
    ].filter(Boolean);
    const texto = dto.observacao?.trim();
    const linha = `[${partes.join(' · ')}]`;
    return (texto ? `${texto}\n${linha}` : linha).slice(0, 3990);
  }

  /**
   * O POST passou do tempo, mas o ERP pode ter seguido e gravado. Devolver
   * erro aqui soltaria a reserva do uuid, e o reenvio criaria um segundo
   * pedido. Procura pela marca do B2B na observação por mais um minuto.
   */
  private async recuperarAposTimeout(p: {
    desde: Date;
    codparc: number;
    codvend: number;
    marca: string;
  }): Promise<number> {
    this.logger.warn(`POST do pedido sem resposta (cliente ${p.codparc}); procurando no ERP`);
    for (let tentativa = 0; tentativa < TENTATIVAS_RECUPERAR; tentativa++) {
      const nunota = await this.erp.recemGravado(p).catch(() => null);
      if (nunota) {
        this.logger.warn(`Pedido ${nunota} encontrado no ERP depois do timeout`);
        return nunota;
      }
      await this.dormir(ESPERA_RECUPERAR_MS);
    }
    throw new GatewayTimeoutException(
      'O ERP demorou demais e o pedido não foi gravado. Envie de novo.',
    );
  }

  /**
   * Reserva o uuid antes de chamar o ERP e devolve o envio quando ele já
   * aconteceu. Com a unique, o segundo de dois reenvios simultâneos bate no
   * conflito.
   */
  private async reservar(uuid: string): Promise<Envio | null> {
    try {
      await this.prisma.order_submissions.create({ data: { uuid } });
      return null;
    } catch {
      const envio = (await this.prisma.order_submissions.findUnique({
        where: { uuid },
      })) as Envio | null;

      if (envio?.nunota) return envio;

      throw new ConflictException(
        'Este pedido já está sendo enviado. Aguarde e consulte antes de reenviar.',
      );
    }
  }

  private async envioDe(nunota: number): Promise<Envio | null> {
    return (await this.prisma.order_submissions.findFirst({
      where: { nunota },
      orderBy: { updated_at: 'desc' },
    })) as Envio | null;
  }

  /** Ainda dá para alterar no lugar: enviado pelo B2B, não encerrado, "a confirmar" no ERP. */
  private async editavel(envio: Envio, cab?: CabecalhoErp | null): Promise<boolean> {
    if (!envio.nunota || envio.nunota < 0 || envio.enviado_em) return false;
    const c = cab === undefined ? await this.erp.cabecalho(envio.nunota) : cab;
    return !!c && c.statusnota === 'A' && !c.dtfatur;
  }

  /**
   * Confere a unidade de cada item e soma as quantidades do mesmo produto
   * (o mesmo produto em unidades diferentes vira uma linha na padrão). A
   * unidade precisa ser a padrão ou uma alternativa ativa.
   */
  private async agrupar(itens: CreateOrderItemDto[]): Promise<ItemAgrupado[]> {
    const unidades = unidadesPorProduto(
      await this.erp.unidades([...new Set(itens.map((i) => i.codprod))]),
      // O múltiplo quem confere é o ERP, com a mensagem dele.
      () => null,
    );

    const porProduto = new Map<number, ItemAgrupado>();

    for (const item of itens) {
      const lista = unidades.get(item.codprod) ?? [];
      const padrao = lista.find((u) => u.padrao);
      const pedida = item.codvol?.trim().toUpperCase();
      const unidade = pedida ? lista.find((u) => u.codvol === pedida) : padrao;

      if (!padrao) {
        throw new BadRequestException(`Produto ${item.codprod} não encontrado.`);
      }
      if (!unidade) {
        throw new BadRequestException(
          `Unidade ${pedida} não é vendida para o produto ${item.codprod}.`,
        );
      }

      const atual = porProduto.get(item.codprod);

      const comPreco = item.preco_ajustado != null || atual?.preco_ajustado != null;
      if (
        atual &&
        comPreco &&
        (atual.preco_ajustado !== item.preco_ajustado || atual.codvol !== unidade.codvol)
      ) {
        throw new BadRequestException(
          `O produto ${item.codprod} aparece mais de uma vez com preço ajustado. Deixe uma linha só.`,
        );
      }

      if (!atual) {
        porProduto.set(item.codprod, {
          ...item,
          codvol: unidade.codvol,
          fator: unidade.fator,
          multiplicador: unidade.multiplicador,
        });
      } else if (atual.codvol === unidade.codvol) {
        atual.quantidade += item.quantidade;
      } else {
        atual.quantidade =
          atual.quantidade * atual.fator + item.quantidade * unidade.fator;
        atual.codvol = padrao.codvol;
        atual.fator = 1;
        atual.multiplicador = padrao.multiplicador;
      }
    }

    return [...porProduto.values()];
  }

  /**
   * `duplicado` diz ao app que este NUNOTA veio de um envio anterior com o
   * mesmo uuid — nada foi gravado agora.
   */
  private async montarResposta(nunota: number, duplicado: boolean) {
    const pedido = await this.findByNunota(nunota);
    return { ...pedido, duplicado };
  }

  /** Carrega o pedido e recusa se ele não puder mais ser alterado pelo B2B. */
  private async exigirEditavel(nunota: number) {
    const [envio, cab] = await Promise.all([this.envioDe(nunota), this.erp.cabecalho(nunota)]);
    if (!cab) throw new NotFoundException('Pedido não encontrado');
    if (!envio || !(await this.editavel(envio, cab))) {
      throw new BadRequestException(
        'Este pedido já foi enviado e não pode mais ser alterado.',
      );
    }
    return { envio, cab };
  }

  /**
   * Regrava o pedido com os itens atuais (PUT substitui tudo). Usa preço,
   * local e controle que o ERP já gravou.
   */
  private async regravar(cab: CabecalhoErp, itens: ItemErp[]) {
    const fatores = await this.fatores(itens);
    const corpo: CorpoPedido = {
      data: dataBr(new Date()),
      hora: horaBr(new Date()),
      codparc: Number(cab.codparc),
      codvend: Number(cab.codvend),
      codtipvenda: Number(cab.codtipvenda),
      observacao: cab.observacao,
      tipfrete: cab.tipfrete,
      cif_fob: cab.cif_fob,
      vlrfrete: cab.vlrfrete,
      codparctransp: cab.codparctransp,
      entrega: null,
      itens: itens.map((i) => {
        const fator = fatores.get(i) ?? 1;
        return {
          codprod: i.codprod,
          codvol: i.codvol ?? i.codvol_padrao ?? '',
          quantidade: i.qtdneg / fator,
          valor_unitario: Math.round(i.vlrunit * fator * 10000) / 10000,
          valor_desconto: i.vlrdesc,
          codlocal: Number(i.codlocal),
          controle: i.controle ?? ' ',
        };
      }),
    };
    await this.erp.alterar(cab.nunota, corpo);
  }

  /** Altera a quantidade de um item do pedido ainda editável. */
  async alterarQuantidade(nunota: number, dto: SaveOrderItemDto) {
    await this.exigirPedidoSemPagamentoOnlineBloqueante(nunota, 'alterado');
    if (nunota < 0) {
      throw new ConflictException('Pedidos de teste não podem ser alterados.');
    }
    const { cab } = await this.exigirEditavel(nunota);
    const itens = await this.erp.itens(nunota);
    const item = itens.find((i) => i.sequencia === dto.sequencia);
    if (!item) {
      throw new NotFoundException(`Item ${dto.sequencia} não existe neste pedido.`);
    }
    const fator = (await this.fatores([item])).get(item) ?? 1;
    const anterior = item.qtdneg;
    item.qtdneg = dto.quantidade * fator;
    // Desconto em valor acompanha a quantidade.
    item.vlrdesc = anterior ? Math.round((item.vlrdesc / anterior) * item.qtdneg * 100) / 100 : 0;
    await this.regravar(cab, itens);
    return this.findByNunota(nunota);
  }

  /** Remove um item do pedido ainda editável. */
  async removerItem(nunota: number, sequencia: number) {
    await this.exigirPedidoSemPagamentoOnlineBloqueante(nunota, 'alterado');
    if (nunota < 0) {
      throw new ConflictException('Pedidos de teste não podem ser alterados.');
    }
    const { cab } = await this.exigirEditavel(nunota);
    const itens = await this.erp.itens(nunota);
    if (!itens.some((i) => i.sequencia === sequencia)) {
      throw new NotFoundException(`Item ${sequencia} não existe neste pedido.`);
    }
    const restantes = itens.filter((i) => i.sequencia !== sequencia);
    if (!restantes.length) {
      throw new BadRequestException(
        'O pedido ficaria sem itens. Peça o cancelamento à empresa.',
      );
    }
    await this.regravar(cab, restantes);
    return this.findByNunota(nunota);
  }

  /**
   * Descartar pedido já gravado no ERP não é possível pela API Gateway: o REST
   * só cancela pedido confirmado. Quem cancela é a empresa, no ERP.
   */
  async descartar(nunota: number) {
    await this.exigirPedidoSemPagamentoOnlineBloqueante(nunota, 'descartado');
    if (nunota < 0) {
      throw new ConflictException('Pedidos de teste não podem ser descartados.');
    }
    throw new ConflictException(
      `O pedido ${nunota} já está no ERP aguardando a empresa. Peça o cancelamento a ela.`,
    );
  }

  /**
   * Encerra a edição no B2B: o pedido segue "a confirmar" no ERP, e quem
   * confirma é a empresa. Não chama o ERP.
   */
  async confirmar(nunota: number) {
    if (nunota < 0) {
      throw new ConflictException(
        'Pedido com pagamento online só pode ser confirmado após aprovação no Mercado Pago.',
      );
    }

    // Tentativa online cancelada (o pedido foi refeito no mesmo NUNOTA como
    // pagamento comum) não trava; cobrança ativa ou aprovada, sim.
    const [pedidoOnline, pagamentoOnline] = await Promise.all([
      this.prisma.mercadopago_orders.findUnique({
        where: { nunota },
        select: { status: true },
      }),
      this.prisma.mercadopago_payments.findFirst({
        where: { nunota, status: { in: STATUS_MP_PAYMENT_BLOQUEIA_EDICAO } },
        select: { id: true },
      }),
    ]);
    if ((pedidoOnline && pedidoOnline.status !== 'cancelado') || pagamentoOnline) {
      throw new ConflictException(
        'Pedido com pagamento online só pode ser confirmado após aprovação no Mercado Pago.',
      );
    }

    const { cab } = await this.exigirEditavel(nunota);

    const codigosMp = await this.settings.codtipvendasMercadoPagoConfigurados();
    if (cab.codtipvenda != null && codigosMp.has(Number(cab.codtipvenda))) {
      throw new ConflictException(
        'Pedido com forma de pagamento do Mercado Pago só pode ser confirmado após aprovação no Mercado Pago.',
      );
    }

    const itens = await this.erp.itens(nunota);
    if (itens.length === 0) {
      throw new BadRequestException(
        'O pedido não tem itens. Inclua ao menos um antes de enviar.',
      );
    }

    await this.marcarEnviado(nunota);
    return { ...(await this.findByNunota(nunota)), pix: null };
  }

  /**
   * Pagamento online aprovado no Mercado Pago (sem rota HTTP: só o módulo do
   * Mercado Pago chama). Encerra a edição no B2B; a confirmação no ERP é da
   * empresa, que vê o pagamento aprovado. Idempotente.
   */
  async confirmarPagamentoOnline(nunota: number) {
    if (nunota < 0) {
      throw new BadRequestException(
        'Pedidos de teste não são confirmados no ERP.',
      );
    }

    const cab = await this.erp.cabecalho(nunota);
    if (!cab) {
      throw new NotFoundException('Pedido não encontrado');
    }

    const envio = await this.envioDe(nunota);
    const jaEnviado = !!envio?.enviado_em;
    if (!jaEnviado) await this.marcarEnviado(nunota);

    return {
      nunota,
      ja_confirmado: jaEnviado || cab.statusnota !== 'A' || !!cab.dtfatur,
      pedido: await this.findByNunota(nunota),
    };
  }

  /**
   * Resumo do pedido no ERP para o pagamento online: dono, negociação, valor
   * e se ainda aguarda o pagamento (não encerrado no B2B e "a confirmar").
   */
  async resumoPagamento(nunota: number): Promise<{
    codparc: number | null;
    codtipvenda: number | null;
    vlrnota: number;
    aguardando: boolean;
  } | null> {
    const [envio, cab] = await Promise.all([this.envioDe(nunota), this.erp.cabecalho(nunota)]);
    if (!cab) return null;
    return {
      codparc: cab.codparc,
      codtipvenda: cab.codtipvenda,
      vlrnota: cab.vlrnota,
      aguardando: !!envio && (await this.editavel(envio, cab)),
    };
  }

  private async marcarEnviado(nunota: number) {
    await this.prisma.order_submissions.updateMany({
      where: { nunota, enviado_em: null },
      data: { enviado_em: new Date(), updated_at: new Date() },
    });
  }

  /** Pix pelo ERP (botão da Social) não existe na API Gateway: o Pix é pelo Mercado Pago. */
  async gerarPix(_nunota: number): Promise<never> {
    throw new ConflictException(
      'Pix pelo ERP indisponível. Use o pagamento online (Mercado Pago).',
    );
  }

  async consultarPix(_nunota: number): Promise<never> {
    throw new NotFoundException('Este pedido não tem cobrança Pix.');
  }

  async findBySeller(codvend: number, limit?: number, filtro?: FiltroPedidos) {
    return this.listar({ codvend }, limit, filtro);
  }

  async findByCustomer(codparc: number, limit?: number, filtro?: FiltroPedidos) {
    return this.listar({ codparc }, limit, filtro);
  }

  /** Pedidos enviados ao ERP que ainda podem ser alterados no B2B. */
  async findRascunhos(
    filtro: { codvend?: number; codparc?: number },
    limit?: number,
  ) {
    const envios = await this.prisma.order_submissions.findMany({
      where: {
        enviado_em: null,
        nunota: { gt: 0 },
        ...(filtro.codvend ? { codvend: filtro.codvend } : {}),
        ...(filtro.codparc ? { codparc: filtro.codparc } : {}),
      },
      orderBy: { updated_at: 'desc' },
      take: Math.min(limit ?? 50, 200),
      select: { nunota: true },
    });
    const nunotas = envios.map((e) => Number(e.nunota));
    if (!nunotas.length) return [];
    const cabs = (
      await this.erp.listar({ nunotas, limite: nunotas.length, ...filtro })
    ).filter((c) => c.statusnota === 'A' && !c.dtfatur);
    const qtd = await this.erp.qtdItens(cabs.map((c) => c.nunota));
    return cabs.map((c) => this.format(c, true, qtd.get(c.nunota) ?? 0));
  }

  private async listar(
    dono: { codvend?: number; codparc?: number },
    limit?: number,
    filtro?: FiltroPedidos,
  ) {
    const cabs = await this.erp.listar({
      ...dono,
      busca: filtro?.busca,
      pagina: filtro?.pagina,
      limite: Math.min(Math.max(limit ?? 50, 1), 200),
    });
    if (!cabs.length) return [];
    const nunotas = cabs.map((c) => c.nunota);
    const [qtd, envios] = await Promise.all([
      this.erp.qtdItens(nunotas),
      this.prisma.order_submissions.findMany({
        where: { nunota: { in: nunotas }, enviado_em: null },
        select: { nunota: true },
      }),
    ]);
    const abertos = new Set(envios.map((e) => Number(e.nunota)));
    return cabs.map((c) =>
      this.format(c, abertos.has(c.nunota) && c.statusnota === 'A' && !c.dtfatur, qtd.get(c.nunota) ?? 0),
    );
  }

  async findByNunota(nunota: number) {
    if (nunota < 0) {
      const [teste, online] = await Promise.all([
        this.prisma.mercadopago_test_orders.findUnique({ where: { nunota } }),
        this.prisma.mercadopago_orders.findUnique({ where: { nunota } }),
      ]);
      if (!teste || !online) {
        throw new NotFoundException('Pedido não encontrado');
      }
      const itens = Array.isArray(teste.itens) ? teste.itens : [];
      const confirmadoTeste = online.status === 'confirmado_teste';
      return {
        nunota: teste.nunota,
        numnota: null,
        dtneg: teste.created_at.toISOString().slice(0, 10),
        codparc: teste.codparc,
        nomeparc: null,
        cgc_cpf: null,
        valor: Number(teste.valor),
        status: confirmadoTeste ? 'L' : 'A',
        status_desc: confirmadoTeste ? STATUS.L : STATUS.A,
        pendente: !confirmadoTeste,
        codtipoper: null,
        codemp: teste.codemp,
        codvend: teste.codvend,
        rascunho: !confirmadoTeste,
        qtd_itens: itens.length,
        frete: { valor: 0, cif_fob: null, cif_fob_desc: null, tipfrete: 'S' },
        pagamento: null,
        transportadora: null,
        redespacho: null,
        desconto: 0,
        observacao: teste.observacao ?? null,
        itens,
        teste: true,
      };
    }

    const [cab, envio] = await Promise.all([this.erp.cabecalho(nunota), this.envioDe(nunota)]);
    if (!cab) throw new NotFoundException('Pedido não encontrado');

    const itens = await this.erp.itens(nunota);
    const fatores = await this.fatores(itens);
    const rascunho = !!envio && (await this.editavel(envio, cab));

    return {
      ...this.format(cab, rascunho, null),
      ...this.formatCabecalho(cab),
      itens: itens.map((i) => this.formatItem(i, fatores.get(i) ?? 1)),
    };
  }

  /** Fator de conversão de cada item vendido em unidade alternativa. */
  private async fatores(itens: ItemErp[]): Promise<Map<ItemErp, number>> {
    const mapa = new Map<ItemErp, number>();
    const alternativos = itens.filter(
      (i) => i.codvol && i.codvol_padrao && i.codvol !== i.codvol_padrao,
    );
    if (!alternativos.length) return mapa;
    const unidades = await this.erp.unidades(alternativos.map((i) => i.codprod));
    for (const i of alternativos) {
      const u = unidades.find((x) => x.codprod === i.codprod && x.codvol === i.codvol);
      if (u) mapa.set(i, u.fator);
    }
    return mapa;
  }

  private format(c: CabecalhoErp, rascunho: boolean, qtdItens: number | null) {
    return {
      nunota: c.nunota,
      // NUMNOTA 0 = ainda não faturado.
      numnota: c.numnota || null,
      dtneg: c.dtneg,
      codparc: c.codparc,
      nomeparc: c.nomeparc,
      cgc_cpf: c.cgc_cpf,
      valor: c.vlrnota,
      status: c.statusnota,
      status_desc: STATUS[c.statusnota ?? ''] ?? c.statusnota,
      pendente: c.pendente === 'S',
      codtipoper: c.codtipoper,
      codemp: c.codemp,
      codvend: c.codvend,
      // Enviado ao ERP pelo B2B e ainda alterável (não encerrado nem confirmado).
      rascunho,
      // Nulo no detalhe, onde `itens` já vem inteiro; preenchido na listagem.
      qtd_itens: qtdItens,
    };
  }

  /** Frete, pagamento e transportadora: só o detalhe mostra. */
  private formatCabecalho(c: CabecalhoErp) {
    return {
      frete: {
        valor: c.vlrfrete,
        cif_fob: c.cif_fob,
        cif_fob_desc: CIF_FOB[c.cif_fob ?? ''] ?? null,
        tipfrete: c.tipfrete,
      },
      pagamento: c.codtipvenda
        ? { codtipvenda: c.codtipvenda, descricao: c.descrtipvenda }
        : null,
      transportadora: c.codparctransp
        ? { codparc: c.codparctransp, nome: c.nometransp }
        : null,
      // Redespacho era campo AD_* da Social: não existe no ERP padrão.
      redespacho: null,
      desconto: c.vlrdesctot,
      observacao: c.observacao,
    };
  }

  private formatItem(item: ItemErp, fator: number) {
    const quantidade = item.qtdneg / fator;
    const liquido = item.vlrtot - item.vlrdesc;

    return {
      sequencia: item.sequencia,
      codprod: item.codprod,
      descrprod: item.descrprod,
      referencia: item.referencia,
      // O ERP grava quantidade e preço na unidade padrão; aqui voltam para a
      // unidade em que o item foi vendido (2 CX, não 20 PC).
      quantidade,
      valor_unitario: quantidade ? Math.round((liquido / quantidade) * 100) / 100 : 0,
      valor_total: Math.round(liquido * 100) / 100,
      preco_base: Math.round(item.vlrunit * fator * 100) / 100,
      desconto_percentual: Math.round(item.percdesc * 100) / 100,
      unidade: item.codvol,
    };
  }
}

/** Marca do B2B na observação: acha o pedido depois de um timeout. */
function marcaB2b(uuid: string) {
  return `B2B ${uuid.replace(/[^0-9a-f]/gi, '').slice(0, 12)}`;
}

function formatarPercentual(valor: number) {
  // Arredonda antes de truncar: (1 - 90/100) * 100 dá 9,999...
  return `${(Math.trunc(Math.round(valor * 1e6) / 1e4) / 100).toLocaleString('pt-BR')}%`;
}
