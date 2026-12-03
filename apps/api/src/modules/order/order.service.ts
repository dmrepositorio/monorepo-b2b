import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GatewayTimeoutException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  FiltroPedidos,
  Pedido,
  PedidoItem,
  PixCobranca,
  SankhyaRepository,
} from '../sankhya/sankhya.repository';
import { SankhyaService } from '../sankhya/sankhya.service';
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

/**
 * TOP por quem montou o pedido.
 *
 * Vendedor (app e site): 1008 "ORCAMENTO DE VENDA - B2B", TOP criada pela
 * Social em 14/10/2026 para os pedidos que chegam por aqui. Como a 1000, não
 * mexe no estoque (ATUALEST = 'N'), e por isso o trigger do ERP preenche os
 * totais da Social (AD_VLRTOTCIMP e afins) sozinho — na 1002, que reserva
 * estoque, eles vinham vazios.
 * Cliente final (B2B, login por CNPJ): continua 1000.
 *
 * CODNAT e CODCENCUS são os que os pedidos reais das duas TOPs usam — não são
 * chute: saíram de `group by` sobre a TGFCAB.
 */
const TOP = { vendedor: 1008, empresa: 1000 } as const;

/**
 * Complemento lançado pelo portal: mesma TOP do vendedor (1008), definida
 * pela Social. O que o separa de um pedido comum é o AD_NUPEDPRI/AD_PEDCOMP.
 */
const TOP_COMPLEMENTO = 1008;
const CODNAT = 6010101;
const CODCENCUS = 1302007;

/** Cobrança que só sai depois de o pedido ser confirmado (TOP 1008). */
const PIX_AGUARDANDO_CONFIRMACAO = 'aguardando_confirmacao';

/**
 * Marca o pedido como rascunho vindo do app offline.
 *
 * Precisa de marcador porque `STATUSNOTA = 'A'` não distingue nada: a TOP 1000
 * já tem 96.588 pedidos nesse estado, ~24 mil por ano. Sem a marca, rascunho
 * abandonado entra no funil de vendas e na meta do vendedor.
 *
 * `AD_OFFLINE` foi escolhido por ser um campo que já existe na TGFCAB e está
 * 100% vazio. O candidato óbvio, `APROVADO`, não serve: está 'N' em 801.357 dos
 * 801.358 pedidos da TOP 1000 — é o padrão de todos.
 */
const MARCA_RASCUNHO = 'AD_OFFLINE';

/**
 * Botão de ação "Gerar Pix Banco Brasil" (TSIBTA 1078, Central de Notas).
 * É o que gerou as cobranças da `AD_TGSPIX` com QR do qrcodepix.bb.com.br.
 */
const BOTAO_GERAR_PIX = 1078;

/**
 * `AD_ORIGEM` — campo da Social que separa venda ativa de passiva.
 *
 * Ativa = o vendedor procurou o cliente. Passiva = o cliente comprou sozinho,
 * que é o caso do B2B. Ambos cadastrados no TDDOPC.
 *
 * ⚠️ Na TOP 1000 há 799.700 pedidos com '1' e **nenhum** com '2'. O B2B será o
 * primeiro a gravar 'Passiva', então relatórios que hoje filtram AD_ORIGEM='1'
 * vão deixar de enxergar essas vendas.
 */
const ORIGEM = { vendedor: '1', empresa: '2' } as const;

/// STATUSNOTA do Sankhya. Só três aparecem em pedido nesta base.
const STATUS: Record<string, string> = {
  A: 'Aberto',
  L: 'Liberado',
  P: 'Pendente',
};

/// CIF_FOB do cabeçalho: quem paga o frete.
const CIF_FOB: Record<string, string> = {
  C: 'CIF (a Social paga)',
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
 * Status de `mercadopago_orders` que bloqueiam refazer o rascunho via `POST /orders`
 * com revisão maior (B2B-31). Diferente de PATCH/DELETE no mesmo NUNOTA, refazer
 * cria um novo NUNOTA: só bloqueia se já houver pagamento ativo/aprovado ou pedido
 * em confirmação/confirmado/revisão manual (permite refazer `aguardando_pagamento`
 * sem nenhuma cobrança ativa, ex.: falha antes de gravar `POST /payments`).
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

@Injectable()
export class OrderService {
  private readonly logger = new Logger(OrderService.name);

  constructor(
    private readonly repo: SankhyaRepository,
    private readonly sankhya: SankhyaService,
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /**
   * Cria o pedido no ERP: cabeçalho e itens numa única chamada ao
   * CACSP.incluirNota, que é a forma documentada no Swagger da Sankhya
   * (http://swagger.sankhya.com.br/#/Pedidos/post_Pedidos).
   *
   * A chamada é única de propósito: o `INFORMARPRECO` mora em `nota.itens`, ao
   * lado de `item`. Mandando os itens à parte pelo incluirAlterarItemNota — como
   * era antes — não existe onde colocá-lo, e o ERP fica no comportamento padrão.
   *
   * Os impostos NÃO são enviados. A API antiga calculava ICMS/ST por conta e
   * mandava prontos; aqui o próprio CACSP calcula, que é a razão de usar o
   * serviço do ERP em vez de INSERT.
   *
   * Não confirma a nota: nasce em aberto e marcado como rascunho. Quem confirma
   * é o `confirmar()`, quando o vendedor decide enviar de verdade.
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
      // F4: bloqueia uso de CODTIPVENDA do Mercado Pago sem pagamento_online,
      // com a chave mercadopago_ativo ligada OU desligada.
      const codigosMp = await this.settings.codtipvendasMercadoPagoConfigurados();
      if (codigosMp.has(Number(dto.codtipvenda))) {
        throw new ConflictException(
          'Esta forma de pagamento exige pagamento online via Mercado Pago.',
        );
      }
    }

    const revisao = dto.revisao ?? 0;
    const anterior = await this.reservar(uuid);

    // Já existe pedido para este uuid. Reenvio de rede devolve o que existe;
    // revisão maior significa que o vendedor editou o rascunho offline, e aí o
    // pedido é refeito — é a única via que deixa o ERP precificar (ver
    // alterarQuantidade para o porquê de não dar para editar item a item).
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

      await this.descartarRascunho(anterior.nunota);
    }

    try {
      const { nunota, avisos, bloqueado } = await this.gravar(dto);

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
        data: { nunota, revisao, updated_at: new Date() },
      });

      return {
        ...(await this.montarResposta(nunota, false)),
        revisao,
        avisos,
        bloqueado,
        ...(dto.pagamento_online ? { teste: false } : {}),
      };
    } catch (erro) {
      // Solta a reserva: o pedido não existe, então o reenvio precisa poder
      // tentar de novo. Sem isso, um erro de cadastro (cliente sem conta de
      // cobrança, produto sem custo) travaria aquele uuid para sempre.
      await this.prisma.order_submissions
        .deleteMany({ where: { uuid, nunota: null } })
        .catch(() => undefined);
      throw erro;
    }
  }

  /**
   * T5: Cria um pedido sintético de teste SOMENTE no Postgres local, usando
   * NUNOTA negativo vindo da SEQUENCE `mercadopago_teste_nunota_seq` e preços
   * obtidos do ERP exclusivamente por LEITURA (`SNK_PRECO` + promoções).
   *
   * NUNCA chama `CACSP.incluirNota`, `CACSP.confirmarNota`, `saveRecord` nem
   * qualquer operação de escrita no ERP Sankhya.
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
      const codtab = await this.repo.findCodtabDoCliente(dto.codparc);
      const precos = await this.repo.findPrecosPromocao({
        codprods: agrupados.map((i) => i.codprod),
        codemp: dto.codemp,
        codtab,
        codparc: dto.codparc,
      });
      const precoPorProd = new Map(precos.map((p) => [Number(p.codprod), p]));

      const itensFormatados = agrupados.map((item, idx) => {
        const linha = precoPorProd.get(item.codprod);
        const tabela = Number(linha?.preco ?? 0);
        const promo = Number(linha?.preco_promo ?? 0);
        const emPromocao = tabela > 0 && promo > 0 && promo < tabela;
        const unitPadrao = emPromocao ? promo : tabela;

        if (!(unitPadrao > 0)) {
          throw new BadRequestException(
            `Produto ${item.codprod} sem preço disponível para este cliente.`,
          );
        }

        const valorUnitario =
          Math.round(unitPadrao * item.fator * item.multiplicador * 100) / 100;
        const valorTotal = Math.round(valorUnitario * item.quantidade * 100) / 100;
        const precoBase =
          Math.round(tabela * item.fator * item.multiplicador * 100) / 100;
        const descontoPercentual =
          emPromocao && tabela > 0
            ? Math.round((1 - promo / tabela) * 100 * 100) / 100
            : 0;

        return {
          sequencia: idx + 1,
          codprod: item.codprod,
          descrprod: null as string | null,
          referencia: null as string | null,
          quantidade: item.quantidade,
          valor_unitario: valorUnitario,
          valor_total: valorTotal,
          preco_base: precoBase,
          desconto_percentual: descontoPercentual,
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
        data: { nunota, revisao, updated_at: new Date() },
      });

      return {
        nunota,
        numnota: null,
        dtneg: this.hojeIso(),
        codparc: dto.codparc,
        nomeparc: null,
        cgc_cpf: null,
        valor,
        status: 'A',
        status_desc: STATUS.A,
        pendente: true,
        codtipoper: TOP.empresa,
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
   * F1: Bloqueia alteração ou descarte de rascunho enquanto houver pagamento
   * online `creating`, `pending`, `in_process` ou `approved`, ou linha em
   * `mercadopago_orders` em estado bloqueante (`aguardando_pagamento`,
   * `confirmando_erp`, `erro_confirmacao_erp`, `confirmado_erp`,
   * `confirmado_teste`, `revisao_manual`).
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
   * Valida se um rascunho anterior pode ser refeito via `POST /orders` com revisão maior.
   * Mantém o bloqueio (409) se houver qualquer cobrança ativa/aprovada ou confirmação
   * em andamento/concluída, mas permite refazer rascunhos em `aguardando_pagamento`
   * sem cobrança ativa (ex.: falha antes de gravar `POST /payments` ou troca para
   * fluxo tradicional após reload).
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
        updated_at: new Date(),
      },
    });
  }

  /**
   * Apaga o rascunho anterior antes de refazer.
   *
   * Só apaga se ainda for rascunho: pedido já confirmado é documento, e some
   * silenciosamente seria pior que recusar. Falha aqui não interrompe o
   * reenvio — pior caso sobra um rascunho órfão, que é visível na lista.
   */
  private async descartarRascunho(nunota: number) {
    if (nunota < 0) return;

    const pedido = await this.repo.findPedidoByNunota(nunota);

    if (pedido?.ad_offline !== 'S' || Boolean(pedido.dtfatur?.trim())) return;

    await this.sankhya
      .invoke('DatasetSP.removeRecord', {
        entityName: 'CabecalhoNota',
        standAlone: false,
        pks: [{ NUNOTA: String(nunota) }],
      })
      .catch(() => undefined);
  }

  /**
   * Pedido principal de um complemento, conferido antes de gravar: existe, é
   * do mesmo cliente, está marcado "Aguarda Complemento" e não virou nota.
   */
  async principal(nunota: number, codparc: number) {
    const p = await this.repo.findPedidoPrincipal(nunota);
    if (!p) {
      throw new BadRequestException(`Pedido principal ${nunota} não encontrado.`);
    }
    if (Number(p.codparc) !== Number(codparc)) {
      throw new BadRequestException(`O pedido principal ${nunota} é de outro cliente.`);
    }
    if (p.aguarda_complemento !== 'S') {
      throw new BadRequestException(
        `O pedido principal ${nunota} não está marcado como Aguarda Complemento.`,
      );
    }
    if (p.faturado === 'S') {
      throw new BadRequestException(
        `O pedido principal ${nunota} já foi faturado e não aceita complemento.`,
      );
    }
    return {
      nunota: Number(p.nunota),
      codcontato_entrega: p.codcontato_entrega ? Number(p.codcontato_entrega) : null,
      endereco_entrega: p.endereco_entrega,
      cidade_entrega: p.cidade_entrega,
      codparctransp: p.codparctransp ? Number(p.codparctransp) : null,
      nometransp: p.nometransp,
      codtipvenda: Number(p.codtipvenda),
      pagamento: p.descrtipvenda?.trim() || null,
    };
  }

  /**
   * Endereço de entrega do cliente, conferido antes de gravar: precisa ser
   * contato dele, com endereço, na UF do cadastro.
   */
  private async enderecoEntrega(codparc: number, codcontato: number) {
    const [endereco] = await this.repo.findEnderecosEntrega(codparc, codcontato);
    if (!endereco) {
      throw new BadRequestException('Endereço de entrega não encontrado para este cliente.');
    }
    const local = await this.repo.findUfDoParceiro(codparc);
    if (!local || endereco.uf !== local.uf) {
      throw new BadRequestException(
        `A entrega precisa ser em ${local?.uf ?? 'mesma UF do cliente'}, a UF do cliente.`,
      );
    }
    // Contato salvo pelo pessoal do ERP pode não ter documento, e o gatilho do
    // pedido recusaria com o pedido já criado. Completa com o do parceiro.
    if (!endereco.cnpj?.trim() && !endereco.cpf?.trim()) {
      await this.sankhya.saveRecord(
        'Contato',
        await this.repo.documentoParaContato(codparc),
        { CODPARC: codparc, CODCONTATO: codcontato },
      );
    }

    return { codcid: Number(endereco.codcid), coduf: local.coduf };
  }

  /** Grava cabeçalho + itens no ERP e devolve o NUNOTA. */
  private async gravar(dto: CreateOrderDto) {
    // Complemento herda do principal entrega (endereço e transportadora) e
    // forma de pagamento, e ignora o que vier do app: o campo fica travado.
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
      // Pagamento também: principal e complemento faturam na mesma condição.
      dto.codtipvenda = principal.codtipvenda;
    }

    if (!dto.codtipvenda) {
      throw new BadRequestException('Negociação inválida.');
    }

    if (!dto.pagamento_online) {
      const codigosMp = await this.settings.codtipvendasMercadoPagoConfigurados();
      if (codigosMp.has(Number(dto.codtipvenda))) {
        throw new ConflictException(
          'Esta forma de pagamento exige pagamento online via Mercado Pago.',
        );
      }
    }

    // Antes do incluirNota: endereço inválido não pode deixar pedido no ERP.
    // Entrega em endereço salvo exige a transportadora escolhida para aquela
    // cidade: a do cadastro do cliente pode nem atender, e o frete sairia
    // "Tabela não encontrada".
    if (dto.codcontato_entrega && !dto.codparctransp) {
      throw new BadRequestException(
        'Escolha a transportadora para a cidade do endereço de entrega.',
      );
    }
    const entrega = dto.codcontato_entrega
      ? await this.enderecoEntrega(dto.codparc, dto.codcontato_entrega)
      : null;

    const codtipoper = principal ? TOP_COMPLEMENTO : TOP[dto.origem ?? 'vendedor'];
    const top = await this.repo.findTopVigente(codtipoper);

    // A consulta é por max(): sem a TOP no ERP ela devolve uma linha com
    // DHALTER nulo, e o incluirNota sem DHTIPOPER estoura NPE no Sankhya.
    if (!top?.dhalter) {
      throw new BadRequestException(
        `Tipo de operação ${codtipoper} não está ativo no ERP.`,
      );
    }

    const agrupados = await this.agrupar(dto.itens);
    await this.conferirAjustes(dto, agrupados);

    const itens: Record<string, { $: string }>[] = [];

    for (const item of agrupados) {
      const dados = await this.repo.findDadosItem(item.codprod, dto.codemp, {
        nomeusu: this.sankhya.usuario,
        codvend: dto.codvend,
      });

      // Sem local liberado o ERP cairia no local padrão do produto, que é o
      // bloqueado, e devolveria o ORA-20101 cru para o vendedor.
      // Local liberado vazio também: o ERP o trocaria pelo bloqueado com saldo.
      const soNoBloqueado =
        Number(dados?.saldo_bloqueado ?? 0) > 0 &&
        Number(dados?.saldo_livre ?? 0) <= 0;
      if (
        !item.codlocal &&
        ((dados?.codlocal == null && Number(dados?.bloqueados) > 0) || soNoBloqueado)
      ) {
        throw new BadRequestException(
          `O produto ${item.codprod} só tem estoque em local bloqueado para vendedores. Remova-o do pedido ou fale com o estoque.`,
        );
      }

      itens.push(
        this.campos({
          NUNOTA: '',
          CODPROD: item.codprod,
          QTDNEG: item.quantidade,
          CODLOCALORIG: item.codlocal ?? dados?.codlocal ?? undefined,
          // Quantidade na unidade escolhida; o ERP converte para a padrão.
          CODVOL: item.codvol ?? dados?.codvol?.trim(),
          // 'False' deixa o desconto promocional vigente valer. Só faria
          // sentido 'True' se estivéssemos mandando preço — e não estamos.
          IGNOREDESCPROMOQTD: 'False',
        }),
      );
    }

    // Antes do incluirNota: se ele estourar o tempo, é a partir desta hora
    // que se procura o pedido que o ERP pode ter terminado de gravar.
    const desde = await this.repo.findAgoraDoBanco();

    const incluir = this.sankhya.invokeCom('CACSP.incluirNota', {
      nota: {
        cabecalho: this.campos({
          NUNOTA: '',
          DTNEG: this.hoje(),
          CODPARC: dto.codparc,
          CODEMP: dto.codemp,
          CODEMPNEGOC: dto.codemp,
          CODVEND: dto.codvend,
          CODTIPOPER: codtipoper,
          DHTIPOPER: top.dhalter,
          CODTIPVENDA: dto.codtipvenda,
          TIPMOV: 'P',
          CODNAT,
          CODCENCUS,
          TIPFRETE: dto.tipfrete ?? 'S',
        }),
        itens: {
          // Cru, não `{ $: valor }`: é atributo do bloco `itens`, não campo da
          // ItemNota. 'False' = o ERP resolve o preço pela tabela vigente do
          // cliente (TGFPAR.CODTAB -> TGFTAB -> NUTAB), em vez de aceitar o
          // nosso. Por isso VLRUNIT e PERCDESC não vão no item: com
          // INFORMARPRECO 'False' eles deixam de ser obrigatórios e mandá-los
          // só serviria para brigar com a tabela.
          INFORMARPRECO: 'False',
          item: itens,
        },
      },
    });

    let nunota: number;
    // Recuperado depois do timeout, a resposta do ERP se perdeu: sem os
    // avisos de liberação dela, o pedido aparece na lista como os outros.
    let cabecalho: Record<string, any> = {};
    try {
      cabecalho = await incluir;
      nunota = Number(cabecalho?.pk?.NUNOTA?.$ ?? cabecalho?.pk?.NUNOTA);
    } catch (erro) {
      if (!ehTimeout(erro)) throw erro;
      nunota = await this.recuperarAposTimeout({
        desde,
        codparc: dto.codparc,
        codvend: dto.codvend,
        codtipoper,
        itens: itens.length,
      });
    }

    if (!nunota) {
      throw new BadRequestException('O ERP não devolveu o número do pedido.');
    }

    // Preço combinado pelo vendedor: só depois do ERP precificar (ver
    // ajustarPrecos). Recusado aqui, o pedido recém-criado não pode ficar.
    let avisosPreco: string[];
    try {
      avisosPreco = await this.ajustarPrecos(nunota, agrupados);
    } catch (erro) {
      await this.sankhya
        .invoke('DatasetSP.removeRecord', {
          entityName: 'CabecalhoNota',
          standAlone: false,
          pks: [{ NUNOTA: String(nunota) }],
        })
        .catch(() => undefined);
      throw erro;
    }

    // Marca de rascunho e transportadora num saveRecord; o frete vem depois,
    // porque o ERP calcula a partir da transportadora já gravada.
    const campos: Record<string, string | number> = {
      [MARCA_RASCUNHO]: 'S',
      AD_ORIGEM: ORIGEM[dto.origem ?? 'vendedor'],
    };
    // "Observação Pedido [Social]": a que a equipe lê e valida no ERP
    // (AD_VALIDAOBS) antes de liberar.
    const observacao = dto.observacao?.trim();
    if (observacao) campos.AD_OBSPED = observacao;

    // Sem redespacho a confirmação cai em "EXIGIR INFORMAR TRANSPORTADORA".
    // O ERP escolhe a transportadora pelo cadastro do parceiro; o redespacho
    // recebe a mesma, como nos pedidos do app (3368890: 283 nos dois). Se o
    // cliente escolheu outra, ela vale nos dois campos — e vai aqui, depois
    // do incluirNota, porque ele preenche a do cadastro por cima. Sem
    // escolha e sem transportadora na nota, vale a Social do parceiro.
    const transporte = await this.repo.findTransporteByNunota(nunota);
    if (dto.codparctransp) {
      campos.CODPARCTRANSP = dto.codparctransp;
      campos.AD_CODPARCREDESPACHO = dto.codparctransp;
    } else {
      const naNota = Number(transporte?.codparctransp ?? 0);
      const transp =
        naNota > 0 ? naNota : await this.repo.findTranspSocial(dto.codparc);
      if (transp > 0 && !naNota) campos.CODPARCTRANSP = transp;
      if (transp > 0 && !Number(transporte?.redespacho ?? 0)) {
        campos.AD_CODPARCREDESPACHO = transp;
      }
    }

    // Endereço de entrega salvo (outra cidade, mesma UF): o pedido aponta o
    // contato, e a cidade dele vira a de destino — é a AD_CODCIDREDESPACHO que
    // a view FRETE_SOCIAL usa para calcular o frete.
    // O envio do complemento não desmarca o "Aguarda Complemento" do
    // principal: isso a logística faz à mão. Vários complementos por principal.
    if (principal) campos.AD_NUPEDPRI = principal.nunota;
    if (dto.aguarda_complemento) campos.AD_AGUARDCOMPL = 'S';

    if (entrega) {
      campos.CODCONTATOENTREGA = dto.codcontato_entrega!;
      campos.AD_CODCIDREDESPACHO = entrega.codcid;
      campos.CODCIDDESTINO = entrega.codcid;
      campos.CODUFDESTINO = entrega.coduf;
    } else {
      // Cidade de destino: o CACSP deixa vazia, e os pedidos do ERP levam a do
      // cliente. A view do frete cai na do parceiro, mas a conferência não.
      const cidade = Number(transporte?.cidade_parceiro ?? 0);
      if (!Number(transporte?.cidade ?? 0) && cidade > 0) {
        campos.AD_CODCIDREDESPACHO = cidade;
      }
    }

    await this.sankhya.saveRecord('CabecalhoNota', campos, { NUNOTA: nunota });
    await this.gravarFrete(nunota, dto.vlrfrete);

    // Marca de complemento por último e sozinha: gravada junto com o resto,
    // um gatilho do ERP a deixa vazia (medido no 3369063).
    if (principal) {
      await this.sankhya.saveRecord('CabecalhoNota', { AD_PEDCOMP: 'SIM' }, { NUNOTA: nunota });
    }

    return {
      nunota,
      // O ERP grava o pedido e AVISA que ele ficou retido — não é erro, e por
      // isso passa despercebido. Sem devolver isso, o vendedor sai da tela
      // achando que vendeu, quando o pedido depende de liberação de crédito.
      avisos: [...this.avisos(cabecalho), ...avisosPreco],
      bloqueado: !!cabecalho?.liberacoes,
    };
  }

  /**
   * Frete do pedido como o ERP calcula: lê a view `FRETE_SOCIAL` (a mesma do
   * botão "Validar Frete Social", `STP_FRETE_SOCIAL`) e grava os mesmos campos
   * que ele grava. O valor que o app manda é só a estimativa da tela.
   *
   * O valor vai pelo `CACSP.incluirAlterarCabecalhoNota` para SOMAR NA NOTA:
   * com TIPFRETE 'S' (incluso) é o que os pedidos feitos no ERP mostram —
   * VLRNOTA = itens + frete. Medido no 3368984: pelo saveRecord o VLRFRETE
   * ficava 100 e o VLRNOTA 1,73; pelo serviço do cabeçalho, 101,73.
   * Só soma quando o cliente paga (FOB); o CIF a Social paga, e fica
   * registrado sem entrar no total.
   *
   * Se a view não responder, cai no valor do app para o pedido não sair sem
   * frete nenhum.
   */
  private async gravarFrete(nunota: number, estimado?: number) {
    const frete = await this.repo.findFretePedido(nunota).catch(() => null);
    const valor = frete ? Number(frete.vlrfrete ?? 0) : Number(estimado ?? 0);
    const cifFob = frete?.cif_fob ?? null;

    if (frete) {
      await this.sankhya.saveRecord(
        'CabecalhoNota',
        {
          AD_FRTCALC: valor,
          ...(cifFob ? { CIF_FOB: cifFob } : {}),
          ...(frete.descrfrete ? { AD_DESCRCALCFRET: frete.descrfrete } : {}),
          // CIF: registra o valor sem recalcular a nota.
          ...(cifFob === 'C' ? { VLRFRETE: valor } : {}),
        },
        { NUNOTA: nunota },
      );
    }

    if (!valor || cifFob === 'C') return;

    await this.sankhya.invokeCom('CACSP.incluirAlterarCabecalhoNota', {
      nota: {
        cabecalho: this.campos({ NUNOTA: nunota, VLRFRETE: valor }),
      },
    });
  }

  /**
   * Reserva o uuid antes de chamar o ERP e devolve o pedido quando o envio já
   * aconteceu.
   *
   * A reserva vem primeiro porque a criação leva ~10s: se gravássemos o vínculo
   * só no fim, dois reenvios simultâneos passariam os dois pela consulta e
   * criariam dois pedidos. Com a unique, o segundo bate no conflito.
   */
  /**
   * O incluirNota estourou o tempo da API, mas o ERP pode ter seguido e
   * gravado o pedido. Devolver erro aqui soltava a reserva do uuid, e o
   * reenvio do app criava um segundo pedido. Procura o que o ERP gravou
   * (mesmo cliente, vendedor, TOP, usuário e quantidade de itens, alterado
   * depois da hora de antes da chamada) por mais um minuto.
   */
  private async recuperarAposTimeout(params: {
    desde: string;
    codparc: number;
    codvend: number;
    codtipoper: number;
    itens: number;
  }): Promise<number> {
    this.logger.warn(
      `incluirNota estourou o tempo (cliente ${params.codparc}); procurando o pedido no ERP`,
    );

    for (let tentativa = 0; tentativa < 6; tentativa++) {
      const nunota = await this.repo
        .findPedidoRecemGravado({ ...params, usuario: this.sankhya.usuario })
        .catch(() => null);
      if (nunota) {
        this.logger.warn(`Pedido ${nunota} encontrado no ERP depois do timeout`);
        return nunota;
      }
      await new Promise((r) => setTimeout(r, 10_000));
    }

    throw new GatewayTimeoutException(
      'O ERP demorou demais e o pedido não foi gravado. Envie de novo.',
    );
  }

  private async reservar(uuid: string) {
    try {
      await this.prisma.order_submissions.create({ data: { uuid } });
      return null;
    } catch {
      const envio = await this.prisma.order_submissions.findUnique({
        where: { uuid },
      });

      if (envio?.nunota) return envio;

      // Reservado e ainda sem NUNOTA: o primeiro envio está em andamento.
      // 409 e não erro de validação — o app deve tentar de novo, não desistir.
      throw new ConflictException(
        'Este pedido já está sendo enviado. Aguarde e consulte antes de reenviar.',
      );
    }
  }

  /**
   * Confere a unidade de cada item e soma as quantidades do mesmo produto.
   *
   * O gatilho TRG_COMPOUND_PRODREP_TGFITE recusa o pedido inteiro com "produto
   * repetido". Num rascunho editado ao longo de dias, o vendedor adicionar a
   * mesma peça duas vezes é questão de tempo — e ele só descobriria no envio.
   * O mesmo produto em unidades diferentes (2 CX + 3 PC) vira uma linha só, na
   * unidade padrão (23 PC).
   *
   * A unidade precisa ser a padrão ou uma alternativa vendável: o ERP aceitaria
   * qualquer volume cadastrado, até inativo, e converteria pelo fator dele.
   */
  private async agrupar(itens: CreateOrderItemDto[]) {
    const unidades = unidadesPorProduto(
      await this.repo.findUnidadesVenda({
        codprods: [...new Set(itens.map((i) => i.codprod))],
      }),
      // O múltiplo quem confere é o ERP, com a mensagem dele.
      () => null,
    );

    const porProduto = new Map<
      number,
      CreateOrderItemDto & { codvol: string; fator: number; multiplicador: number }
    >();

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

      // Preço ajustado é por unidade: somar linhas com preços diferentes, ou
      // em unidades diferentes, deixaria o ajuste sem sentido.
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
   * mesmo uuid — nada foi gravado agora. Sem isso o reenvio pareceria um pedido
   * novo e o vendedor acharia que vendeu duas vezes.
   */
  private async montarResposta(nunota: number, duplicado: boolean) {
    const pedido = await this.findByNunota(nunota);

    return { ...pedido, duplicado };
  }

  /**
   * Altera a quantidade de um item que já está no rascunho.
   *
   * Só quantidade, e só de item existente. **Incluir produto novo não passa por
   * aqui** — passa por um reenvio com revisão maior, que refaz o pedido pelo
   * `incluirNota`. O motivo é o preço:
   *
   * O `incluirAlterarItemNota` exige `VLRUNIT` e `VLRTOT` (medido: sem eles
   * recusa com "O campo 'Preço' deve ser informado.") e não tem
   * `INFORMARPRECO`, que só existe no bloco `itens` do incluirNota. Para um
   * item que já existe isso é inofensivo: reaproveitamos o preço que o próprio
   * ERP gravou. Para um produto novo, alguém teria que inventar o preço — e
   * quando tentei deduzir a tabela vigente cheguei a 130,4196 onde o ERP tinha
   * cobrado 126,507. Errado por fora é pior que não fazer.
   */
  async alterarQuantidade(nunota: number, dto: SaveOrderItemDto) {
    // F1: bloqueia alteração enquanto houver pagamento online em andamento ou aprovado.
    await this.exigirPedidoSemPagamentoOnlineBloqueante(nunota, 'alterado');
    if (nunota < 0) {
      throw new ConflictException('Pedidos de teste não podem ser alterados.');
    }
    await this.exigirRascunho(nunota);

    const item = await this.repo.findItemNota(nunota, dto.sequencia);

    if (!item) {
      throw new NotFoundException(
        `Item ${dto.sequencia} não existe neste pedido.`,
      );
    }

    // QTDNEG e VLRUNIT vão na unidade do item, como no incluirNota: o ERP
    // converte para a padrão. O VLRUNIT gravado já está na padrão.
    const fator = Number(item.fator) || 1;
    const preco = Number(item.vlrunit ?? 0) * fator;

    if (!preco) {
      throw new BadRequestException(
        'O item está sem preço no ERP. Reenvie o rascunho para recalcular.',
      );
    }

    // Desconto do item (ajuste do vendedor ou promoção) acompanha a
    // quantidade: mandar 0 aqui apagaria o desconto.
    const percdesc = Number(item.percdesc ?? 0);
    const gravar = (quantidade: number) =>
      this.gravarItem(nunota, dto.sequencia, item, quantidade, preco, percdesc);

    await gravar(dto.quantidade);

    // Item com preço aumentado: mais quantidade pode passar do teto da
    // negociação. Passou, volta a quantidade de antes.
    if (Number(item.vlrunit ?? 0) > Number(item.precobase ?? 0) + 0.00005) {
      try {
        await this.conferirValorMaximo(nunota);
      } catch (erro) {
        await gravar(Number(item.qtdneg ?? 0) / fator).catch(() => undefined);
        throw erro;
      }
    }

    return this.findByNunota(nunota);
  }

  /**
   * Regrava um item: quantidade e VLRUNIT na unidade dele (o ERP converte
   * para a padrão), desconto em percentual com o valor junto — só o
   * percentual, o ERP grava e não abate do total.
   */
  private async gravarItem(
    nunota: number,
    sequencia: number,
    item: { codprod: number; codvol: string | null },
    quantidade: number,
    vlrunit: number,
    percdesc: number,
  ) {
    const bruto = vlrunit * quantidade;

    await this.sankhya.invokeCom('CACSP.incluirAlterarItemNota', {
      nota: {
        // Cru, não `{ $: valor }`: embrulhado, o ERP responde
        // "É necessário informar o atributo 'NUNOTA'".
        NUNOTA: nunota,
        itens: {
          item: this.campos({
            NUNOTA: nunota,
            SEQUENCIA: sequencia,
            CODPROD: Number(item.codprod),
            CODVOL: item.codvol?.trim(),
            QTDNEG: quantidade,
            VLRUNIT: vlrunit,
            VLRTOT: Math.round(bruto * 100) / 100,
            VLRDESC: Math.round((bruto * percdesc) / 100 * 100) / 100,
            PERCDESC: percdesc,
          }),
        },
      },
    });
  }

  /**
   * Antes de gravar: preço ajustado é coisa do vendedor e não vale para
   * produto em promoção.
   */
  private async conferirAjustes(
    dto: CreateOrderDto,
    itens: { codprod: number; preco_ajustado?: number }[],
  ) {
    const ajustados = itens.filter((i) => i.preco_ajustado != null);
    if (ajustados.length === 0) return;

    if ((dto.origem ?? 'vendedor') !== 'vendedor') {
      throw new ForbiddenException('Só o vendedor pode ajustar o preço.');
    }

    const codtab = await this.repo.findCodtabDoCliente(dto.codparc);
    const precos = await this.repo.findPrecosPromocao({
      codprods: ajustados.map((i) => i.codprod),
      codemp: dto.codemp,
      codtab,
      codparc: dto.codparc,
    });

    // Mesmo critério do catálogo (ProductService.precos).
    const emPromocao = precos.find((p) => {
      const tabela = Number(p.preco ?? 0);
      const promo = Number(p.preco_promo ?? 0);
      return tabela > 0 && promo > 0 && promo < tabela;
    });
    if (emPromocao) {
      throw new BadRequestException(
        `O produto ${emPromocao.codprod} está em promoção: o preço não pode ser alterado.`,
      );
    }
  }

  /**
   * Aplica o preço combinado pelo vendedor, item a item, depois que o ERP
   * precificou.
   *
   * Não dá para mandar o preço já no incluirNota: o preço base muda por
   * cliente e negociação (tabela + juro), e VLRUNIT abaixo do PRECOBASE o
   * gatilho do item recusa na hora ("O desconto não pode exceder ao valor
   * mínimo"). Por isso:
   *  - acima do preço do ERP: VLRUNIT maior — o gatilho grava a diferença em
   *    AD_VLRUNITDIG, que é o excedente da comissão;
   *  - abaixo: VLRUNIT no preço do ERP e desconto percentual no item. Passando
   *    da taxa da negociação + tolerância, a confirmação abre a liberação do
   *    evento 25 e a equipe interna avalia — aqui só avisa.
   *
   * Medido em homologação (16899, produto 414, negociação 343): 6,00 sobre
   * 5,2363 gravou excedente 0,7637; 2% confirmou direto; 10% abriu o evento 25.
   */
  private async ajustarPrecos(
    nunota: number,
    itens: { codprod: number; preco_ajustado?: number }[],
  ): Promise<string[]> {
    const ajustados = itens.filter((i) => i.preco_ajustado != null);
    if (ajustados.length === 0) return [];

    const gravados = await this.repo.findItensByNunota(nunota);
    const avisos: string[] = [];
    let aumentou = false;
    let limite: number | null = null;

    for (const ajuste of ajustados) {
      const item = gravados.find((g) => Number(g.codprod) === ajuste.codprod);
      if (!item) continue;

      const fator = Number(item.fator) || 1;
      const base = Number(item.vlrunit ?? 0) * fator;
      const quantidade = Number(item.qtdneg ?? 0) / fator;
      const preco = ajuste.preco_ajustado!;

      if (!base || Math.abs(preco - base) < 0.005) continue;

      if (preco > base) {
        await this.gravarItem(nunota, item.sequencia, item, quantidade, preco, 0);
        aumentou = true;
        continue;
      }

      const percdesc = Math.round((1 - preco / base) * 100 * 10000) / 10000;
      await this.gravarItem(nunota, item.sequencia, item, quantidade, base, percdesc);

      if (limite === null) {
        const [negociacao, tolerancia] = await Promise.all([
          this.repo.findNegociacaoDoPedido(nunota),
          this.repo.findToleranciaDesconto(),
        ]);
        limite = Number(negociacao?.taxajuro ?? 0) + tolerancia;
      }
      if (Math.trunc(percdesc * 100) / 100 > limite) {
        avisos.push(
          `Desconto de ${formatarPercentual(percdesc)} no produto ${item.codprod} passa do ` +
            `limite da negociação (${formatarPercentual(limite)}): o ERP pede liberação na confirmação.`,
        );
      }
    }

    if (aumentou) await this.conferirValorMaximo(nunota);

    return avisos;
  }

  /**
   * Teto do aumento de preço: o total do pedido não passa do valor máximo da
   * negociação (TGFTPV.AD_VLRMAXVENDA, na versão gravada no pedido).
   */
  private async conferirValorMaximo(nunota: number) {
    const negociacao = await this.repo.findNegociacaoDoPedido(nunota);
    const maximo = Number(negociacao?.vlrmaxvenda ?? 0);
    const total = Number(negociacao?.vlrnota ?? 0);

    if (maximo > 0 && total > maximo) {
      throw new BadRequestException(
        `Com o preço ajustado o pedido fica em ${formatarReais(total)}, acima do ` +
          `máximo da negociação (${formatarReais(maximo)}).`,
      );
    }
  }

  /** Remove um item do rascunho. `CACSP.excluirItemNota` (`/ExcAltItemPedido`). */
  async removerItem(nunota: number, sequencia: number) {
    // F1: bloqueia remoção de item enquanto houver pagamento online em andamento ou aprovado.
    await this.exigirPedidoSemPagamentoOnlineBloqueante(nunota, 'alterado');
    if (nunota < 0) {
      throw new ConflictException('Pedidos de teste não podem ser alterados.');
    }
    await this.exigirRascunho(nunota);

    const itens = await this.repo.findItensByNunota(nunota);

    if (!itens.some((i) => Number(i.sequencia) === sequencia)) {
      throw new NotFoundException(`Item ${sequencia} não existe neste pedido.`);
    }

    await this.sankhya.invokeCom('CACSP.excluirItemNota', {
      nota: {
        itens: {
          item: this.campos({ NUNOTA: nunota, SEQUENCIA: sequencia }),
        },
      },
    });

    return this.findByNunota(nunota);
  }

  /**
   * Descarta um rascunho a pedido do vendedor.
   *
   * Diferente do `descartarRascunho`, que é interno e engole erro: aqui o
   * vendedor mandou apagar e precisa saber se apagou. Pedido já enviado é
   * documento e o `exigirRascunho` recusa.
   */
  async descartar(nunota: number) {
    // F1: bloqueia descarte enquanto houver pagamento online em andamento ou aprovado.
    await this.exigirPedidoSemPagamentoOnlineBloqueante(nunota, 'descartado');
    if (nunota < 0) {
      throw new ConflictException('Pedidos de teste não podem ser descartados.');
    }

    await this.exigirRascunho(nunota);

    await this.sankhya.invoke('DatasetSP.removeRecord', {
      entityName: 'CabecalhoNota',
      standAlone: false,
      pks: [{ NUNOTA: String(nunota) }],
    });

    // Solta o uuid: sem isso, um reenvio do mesmo rascunho cairia na reserva
    // e devolveria um pedido que não existe mais.
    await this.prisma.order_submissions
      .deleteMany({ where: { nunota } })
      .catch(() => undefined);

    return { nunota, excluido: true };
  }

  /**
   * Envia de verdade: confirma a nota e tira a marca de rascunho.
   *
   * O payload segue o que a API antiga já usava (SankhyaHttpService::confirmOrder);
   * `CACSP.confirmarNota` não está no Swagger público.
   */
  async confirmar(nunota: number) {
    if (nunota < 0) {
      throw new ConflictException(
        'Pedido com pagamento online só pode ser confirmado após aprovação no Mercado Pago.',
      );
    }

    // D4: pedido com pagamento online nunca pode ser confirmado por rota manual.
    const [pedidoOnline, pagamentoOnline] = await Promise.all([
      this.prisma.mercadopago_orders.findUnique({
        where: { nunota },
        select: { nunota: true },
      }),
      this.prisma.mercadopago_payments.findFirst({
        where: { nunota },
        select: { id: true },
      }),
    ]);
    if (pedidoOnline || pagamentoOnline) {
      throw new ConflictException(
        'Pedido com pagamento online só pode ser confirmado após aprovação no Mercado Pago.',
      );
    }

    const rascunho = await this.exigirRascunho(nunota);

    // F4: mesmo sem linha em mercadopago_orders, se o CODTIPVENDA do pedido
    // estiver entre os configurados para o Mercado Pago (com chave ligada OU
    // desligada), a confirmação manual é bloqueada com 409.
    const codigosMp = await this.settings.codtipvendasMercadoPagoConfigurados();
    if (
      rascunho.codtipvenda != null &&
      codigosMp.has(Number(rascunho.codtipvenda))
    ) {
      throw new ConflictException(
        'Pedido com forma de pagamento do Mercado Pago só pode ser confirmado após aprovação no Mercado Pago.',
      );
    }

    const itens = await this.repo.findItensByNunota(nunota);

    // Confirmar pedido vazio gera nota de valor zero — e o cabeçalho fica lá.
    if (itens.length === 0) {
      throw new BadRequestException(
        'O pedido não tem itens. Inclua ao menos um antes de enviar.',
      );
    }

    // Pedido de vendedor (1008) fica só incluído: quem confirma é o ERP.
    // Enviar aqui é tirar a marca de rascunho. Sem confirmar, o botão do Pix
    // da 1008 não gera a cobrança — ela sai pelo ERP após a confirmação.
    if (Number(rascunho.codtipoper) === TOP.vendedor) {
      await this.sankhya.saveRecord(
        'CabecalhoNota',
        { [MARCA_RASCUNHO]: '' },
        { NUNOTA: nunota },
      );
      return { ...(await this.findByNunota(nunota)), pix: null };
    }

    // Negociação Pix: a ordem depende da TOP. Na 1002 o ERP recusa confirmar
    // sem a cobrança (regra 209), então ela vem antes; na 1008 o botão do Pix
    // recusa pedido não confirmado, então vem depois — gerarPix devolve
    // "aguardando_confirmacao" e a cobrança sai após o confirmarNota.
    const exigePix = await this.repo.pedidoExigePix(nunota);
    let pix = exigePix ? await this.gerarPix(nunota) : null;

    await this.sankhya.invokeCom('CACSP.confirmarNota', {
      nota: {
        NUNOTA: { $: String(nunota) },
        confirmacaoCentralNota: 'true',
        ehPedidoWeb: 'false',
        atualizaPrecoItemPedCompra: 'false',
        txProperties: {
          prop: [{ name: 'br.com.utiliza.dtneg.servidor', value: 'false' }],
        },
      },
    });

    // Só depois de confirmado: se a confirmação falhar, o pedido continua
    // rascunho e o vendedor consegue voltar nele.
    await this.sankhya.saveRecord(
      'CabecalhoNota',
      { [MARCA_RASCUNHO]: '' },
      { NUNOTA: nunota },
    );

    // Pedido já confirmado: falha no Pix vira aviso, não erro — senão o
    // vendedor reenviaria um pedido que já está no ERP.
    const avisos: string[] = [];
    if (pix?.situacao === PIX_AGUARDANDO_CONFIRMACAO) {
      try {
        pix = await this.gerarPix(nunota);
      } catch (err) {
        pix = null;
        avisos.push(
          `Pedido confirmado, mas o Pix não foi gerado: ${
            err instanceof Error ? err.message : 'erro no ERP'
          }. Gere a cobrança pelo ERP.`,
        );
      }
    }

    const pedido = await this.findByNunota(nunota);
    return avisos.length ? { ...pedido, pix, avisos } : { ...pedido, pix };
  }

  /**
   * Confirmação interna exclusiva para pedidos com pagamento online aprovado
   * no Mercado Pago (D1/D4). Não possui rota HTTP — só o módulo Mercado Pago
   * chama este método depois de confirmar `status === 'approved'` na API do MP.
   */
  async confirmarPagamentoOnline(nunota: number) {
    if (nunota < 0) {
      throw new BadRequestException(
        'Pedidos de teste não são confirmados no ERP.',
      );
    }

    const pedidoAtual = await this.repo.findPedidoByNunota(nunota);
    if (!pedidoAtual) {
      throw new NotFoundException('Pedido não encontrado');
    }

    const jaConfirmadaNoErp =
      pedidoAtual.statusnota === 'L' || Boolean(pedidoAtual.dtfatur?.trim());

    // F6 / Idempotência no ERP: se já deixou de ser rascunho, não reenvia
    // confirmarNota nem saveRecord.
    if (pedidoAtual.ad_offline !== 'S') {
      return {
        nunota,
        ja_confirmado: true,
        pedido: await this.findByNunota(nunota),
      };
    }

    // F6: Se o confirmarNota anterior já confirmou a nota (STATUSNOTA = 'L' ou
    // faturada) e só o saveRecord de AD_OFFLINE falhou, NÃO chama confirmarNota
    // de novo — apenas remove a marca AD_OFFLINE.
    if (jaConfirmadaNoErp) {
      await this.sankhya.saveRecord(
        'CabecalhoNota',
        { [MARCA_RASCUNHO]: '' },
        { NUNOTA: nunota },
      );
      return {
        nunota,
        ja_confirmado: true,
        pedido: await this.findByNunota(nunota),
      };
    }

    const itens = await this.repo.findItensByNunota(nunota);
    if (itens.length === 0) {
      throw new BadRequestException(
        'O pedido não tem itens. Inclua ao menos um antes de enviar.',
      );
    }

    await this.sankhya.invokeCom('CACSP.confirmarNota', {
      nota: {
        NUNOTA: { $: String(nunota) },
        confirmacaoCentralNota: 'true',
        ehPedidoWeb: 'false',
        atualizaPrecoItemPedCompra: 'false',
        txProperties: {
          prop: [{ name: 'br.com.utiliza.dtneg.servidor', value: 'false' }],
        },
      },
    });

    await this.sankhya.saveRecord(
      'CabecalhoNota',
      { [MARCA_RASCUNHO]: '' },
      { NUNOTA: nunota },
    );

    return {
      nunota,
      ja_confirmado: false,
      pedido: await this.findByNunota(nunota),
    };
  }

  /**
   * Gera a cobrança Pix do pedido pelo botão do ERP ("Gerar Pix Banco Brasil").
   *
   * Tem que vir antes do `confirmar`: nas negociações Pix a regra do ERP
   * (`STP_VALIDAR_PAGPIX_SOCIAL`) recusa confirmar pedido sem cobrança. O
   * Banco do Brasil, as credenciais e o QR ficam todos no Sankhya; aqui só
   * se dispara o botão e lê o que ele gravou na `AD_TGSPIX`.
   *
   * Cobrança ainda válida é devolvida em vez de gerar outra: o cliente que
   * recarrega a tela não pode abrir um segundo Pix para o mesmo pedido.
   */
  async gerarPix(nunota: number) {
    const atual = await this.repo.findPix(nunota);
    if (atual && this.situacaoPix(atual) !== 'expirado') {
      return { ...atual, situacao: this.situacaoPix(atual) };
    }

    try {
      await this.sankhya.executarBotao(BOTAO_GERAR_PIX, nunota);
    } catch (err) {
      // TOP 1008: o botão só gera para pedido confirmado. Quem chama antes de
      // confirmar (o app instalado faz isso) recebe a cobrança pendente; o
      // confirmar gera a de verdade e a devolve.
      if (err instanceof Error && /n[ãa]o (est[áa] )?confirmado/i.test(err.message)) {
        const pedido = await this.repo.findPedidoByNunota(nunota);
        return {
          nunota,
          valor: Number(pedido?.vlrnota ?? 0),
          copia_e_cola: null,
          expira_em: null,
          pago_em: null,
          situacao: PIX_AGUARDANDO_CONFIRMACAO,
        };
      }
      throw err;
    }

    const nova = await this.repo.findPix(nunota);
    if (!nova?.copia_e_cola) {
      throw new BadRequestException(
        'O ERP não gerou a cobrança Pix deste pedido. Tente de novo ou escolha outra forma de pagamento.',
      );
    }

    return { ...nova, situacao: this.situacaoPix(nova) };
  }

  /** Situação da cobrança, para o site acompanhar o pagamento. */
  async consultarPix(nunota: number) {
    const pix = await this.repo.findPix(nunota);
    if (!pix) throw new NotFoundException('Este pedido não tem cobrança Pix.');
    return { ...pix, situacao: this.situacaoPix(pix) };
  }

  /**
   * 'Q' é o pago que a regra de liberação do ERP aceita. Sem QR é linha que o
   * botão não completou; com QR vencido o banco já não aceita o pagamento.
   */
  private situacaoPix(pix: PixCobranca): 'pago' | 'aguardando' | 'expirado' {
    if (pix.status === 'Q') return 'pago';
    if (!pix.copia_e_cola || pix.status === 'E') return 'expirado';
    if (pix.expira_em && new Date(pix.expira_em).getTime() < Date.now()) {
      return 'expirado';
    }
    return 'aguardando';
  }

  /**
   * Carrega o pedido e recusa se ele não for mais rascunho.
   *
   * Sem essa trava dá para alterar item de pedido já confirmado — que é o que o
   * gatilho de alteração pós-faturamento existe para impedir, com mensagem bem
   * menos clara.
   */
  private async exigirRascunho(nunota: number) {
    const pedido = await this.repo.findPedidoByNunota(nunota);

    if (!pedido) throw new NotFoundException('Pedido não encontrado');

    if (pedido.ad_offline !== 'S' || Boolean(pedido.dtfatur?.trim())) {
      throw new BadRequestException(
        'Este pedido já foi enviado e não pode mais ser alterado.',
      );
    }

    return pedido;
  }

  /** `avisos.aviso` vem como objeto quando é um só e como lista quando é mais. */
  private avisos(resposta: Record<string, any>): string[] {
    const bruto = resposta?.avisos?.aviso;
    if (!bruto) return [];

    const lista = Array.isArray(bruto) ? bruto : [bruto];

    return lista
      .map((a) => String(a?.$ ?? a).trim())
      .filter((a) => a.length > 0);
  }

  /** O Sankhya espera cada campo como `{ $: valor }`. */
  private campos(valores: Record<string, string | number | undefined>) {
    const saida: Record<string, { $: string }> = {};
    for (const [nome, valor] of Object.entries(valores)) {
      if (valor === null || valor === undefined) continue;
      saida[nome] = { $: String(valor) };
    }
    return saida;
  }

  private hoje() {
    const agora = new Date();
    const dia = String(agora.getDate()).padStart(2, '0');
    const mes = String(agora.getMonth() + 1).padStart(2, '0');
    return `${dia}/${mes}/${agora.getFullYear()}`;
  }

  private hojeIso() {
    const agora = new Date();
    const dia = String(agora.getDate()).padStart(2, '0');
    const mes = String(agora.getMonth() + 1).padStart(2, '0');
    return `${agora.getFullYear()}-${mes}-${dia}`;
  }

  async findBySeller(codvend: number, limit?: number, filtro?: FiltroPedidos) {
    const pedidos = await this.repo.findPedidosBySeller(codvend, limit, filtro);
    return pedidos.map((p) => this.format(p));
  }

  async findByCustomer(codparc: number, limit?: number, filtro?: FiltroPedidos) {
    const pedidos = await this.repo.findPedidosByCustomer(codparc, limit, filtro);
    return pedidos.map((p) => this.format(p));
  }

  /** Rascunhos que já subiram — é o que traz os pedidos de volta após reinstalar. */
  async findRascunhos(
    filtro: { codvend?: number; codparc?: number },
    limit?: number,
  ) {
    const pedidos = await this.repo.findRascunhos(filtro, limit);
    return pedidos.map((p) => this.format(p));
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
        codtipoper: TOP.empresa,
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

    const pedido = await this.repo.findPedidoByNunota(nunota);

    if (!pedido) throw new NotFoundException('Pedido não encontrado');

    const itens = await this.repo.findItensByNunota(nunota);

    return {
      ...this.format(pedido),
      ...this.formatCabecalho(pedido),
      itens: itens.map((i) => this.formatItem(i)),
    };
  }

  private format(pedido: Pedido) {
    return {
      nunota: Number(pedido.nunota),
      // NUMNOTA 0 = ainda não faturado; devolver 0 confundiria na tela.
      numnota: Number(pedido.numnota) || null,
      dtneg: pedido.dtneg,
      codparc: pedido.codparc,
      nomeparc: pedido.nomeparc,
      cgc_cpf: pedido.cgc_cpf ?? null,
      valor: Number(pedido.vlrnota ?? 0),
      status: pedido.statusnota,
      status_desc: STATUS[pedido.statusnota ?? ''] ?? pedido.statusnota,
      pendente: pedido.pendente === 'S',
      codtipoper: pedido.codtipoper,
      codemp: pedido.codemp,
      codvend: pedido.codvend,
      // O app usa isso para saber se ainda dá para editar e para separar a
      // lista de "rascunhos" da de "enviados".
      rascunho: pedido.ad_offline === 'S' && !pedido.dtfatur?.trim(),
      // Nulo no detalhe, onde `itens` já vem inteiro; preenchido na listagem.
      qtd_itens:
        pedido.qtd_itens === undefined || pedido.qtd_itens === null
          ? null
          : Number(pedido.qtd_itens),
    };
  }

  /** Frete, pagamento e transportadora: só o detalhe consulta. */
  private formatCabecalho(pedido: Pedido) {
    const parceiro = (codparc?: number | null, nome?: string | null) =>
      Number(codparc) > 0
        ? { codparc: Number(codparc), nome: nome?.trim() ?? null }
        : null;

    return {
      frete: {
        valor: Number(pedido.vlrfrete ?? 0),
        cif_fob: pedido.cif_fob ?? null,
        cif_fob_desc: CIF_FOB[pedido.cif_fob ?? ''] ?? null,
        tipfrete: pedido.tipfrete ?? null,
      },
      pagamento: pedido.codtipvenda
        ? {
            codtipvenda: Number(pedido.codtipvenda),
            descricao: pedido.descrtipvenda?.trim() ?? null,
          }
        : null,
      transportadora: parceiro(pedido.codparctransp, pedido.nometransp),
      redespacho: parceiro(pedido.codparcredespacho, pedido.nomeredespacho),
      desconto: Number(pedido.vlrdesctot ?? 0),
      observacao: pedido.observacao?.trim() || null,
    };
  }

  private formatItem(item: PedidoItem) {
    const fator = Number(item.fator) || 1;
    const quantidade = Number(item.qtdneg ?? 0) / fator;
    const liquido = Number(item.vlrtot ?? 0) - Number(item.vlrdesc ?? 0);

    return {
      sequencia: Number(item.sequencia),
      codprod: Number(item.codprod),
      descrprod: item.descrprod,
      referencia: item.referencia?.trim() ?? null,
      // O ERP grava quantidade e preço na unidade padrão; aqui voltam para a
      // unidade em que o item foi vendido (2 CX, não 20 PC).
      quantidade,
      // Líquido: preço combinado pelo vendedor ou com a promoção já abatida.
      valor_unitario: quantidade
        ? Math.round((liquido / quantidade) * 100) / 100
        : 0,
      valor_total: Math.round(liquido * 100) / 100,
      /** Preço do ERP para o item (tabela do cliente + juro da negociação). */
      preco_base:
        Math.round(Number(item.precobase ?? item.vlrunit ?? 0) * fator * 100) / 100,
      desconto_percentual: Math.round(Number(item.percdesc ?? 0) * 100) / 100,
      unidade: item.codvol?.trim() ?? null,
    };
  }
}

function formatarPercentual(valor: number) {
  return `${(Math.trunc(valor * 100) / 100).toLocaleString('pt-BR')}%`;
}

function formatarReais(valor: number) {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** Timeout do axios na chamada ao ERP (a API desistiu, o ERP talvez não). */
function ehTimeout(erro: unknown): boolean {
  if (erro instanceof GatewayTimeoutException) return true;
  const e = erro as { code?: string; message?: string } | null;
  return e?.code === 'ECONNABORTED' || e?.code === 'ETIMEDOUT' || /timeout/i.test(e?.message ?? '');
}
