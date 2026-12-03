import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AcessoService } from '../../common/auth/acesso.service';
import type { Sessao } from '../../common/auth/session.decorator';
import { isCnpj, onlyDigits } from '../../common/utils/documento.util';
import { SankhyaRepository } from '../sankhya/sankhya.repository';
import { SettingsService } from '../settings/settings.service';
import type { MeioPagamentoMercadoPago } from '../settings/settings.catalog';
import { OrderService } from '../order/order.service';
import {
  MercadoPagoClient,
  MercadoPagoCreatePaymentPayload,
  MercadoPagoPayerPayload,
  MercadoPagoPaymentResponse,
  sanitizarRespostaMercadoPago,
} from './mercadopago.client';
import { verifyMercadoPagoSignature } from './mercadopago-signature.util';
import { CriarPagamentoMercadoPagoDto } from './dto/criar-pagamento.dto';

const EMAIL_BASICO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UF_VALIDA = /^[A-Z]{2}$/;
const STATUS_ESTORNO = new Set(['refunded', 'charged_back']);

/** TOP usada para pedidos feitos diretamente pela empresa (B2B CNPJ; nunca 1008). */
const TOP_EMPRESA = 1000;

/** F2: Status de `mercadopago_orders` que barram nova tentativa de cobrança. */
const STATUS_ORDER_BLOQUEIA_NOVO_PAGAMENTO = new Set([
  'confirmando_erp',
  'erro_confirmacao_erp',
  'confirmado_erp',
  'confirmado_teste',
  'revisao_manual',
]);

/** F7: Status de pagamento em andamento que impedem abrir nova cobrança concorrente. */
const STATUS_PAGAMENTO_PENDENTE_ATIVO = new Set([
  'creating',
  'pending',
  'in_process',
]);

/** F5: Marcador de falha por timeout/rede para reaproveitar `idempotency_key`. */
const STATUS_DETAIL_TIMEOUT_REDE = 'timeout_rede';

/** Prazo máximo (10 min) para uma tentativa ficar em 'creating' antes de virar 'timeout_rede'. */
export const PRAZO_CREATING_MS = 10 * 60 * 1000;

export type WebhookMercadoPagoInput = {
  xSignature?: string;
  xRequestId?: string;
  queryDataId?: string;
  queryType?: string;
  body: Record<string, unknown>;
};

@Injectable()
export class MercadoPagoService {
  private readonly logger = new Logger(MercadoPagoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: SankhyaRepository,
    private readonly settings: SettingsService,
    private readonly orderService: OrderService,
    private readonly acesso: AcessoService,
    private readonly mpClient: MercadoPagoClient,
  ) {}

  /**
   * Disponibilidade dos meios de pagamento e `public_key` para empresas logadas.
   * Nunca retorna `access_token` nem `webhook_secret`.
   *
   * Regras T1-T4, T6-T7:
   * - `ativo === false`: tudo false, `public_key: null`, `teste: false`.
   * - `modo === 'teste'`: só devolve meios true + `teste_public_key` + `teste: true`
   *   se o CNPJ da sessão coincidir com `mercadopago_cnpj_teste` e as 3
   *   credenciais de teste estiverem preenchidas; qualquer outra empresa recebe
   *   tudo false e `teste: false` (não revela que existe modo teste).
   * - `modo === 'producao'`: bloqueado enquanto `modoProducaoLiberado()` for false.
   */
  async configuracaoPublica(usuario?: Sessao) {
    const config = await this.settings.credenciaisMercadoPago();
    const indisponivel = {
      public_key: null as string | null,
      meios: { cartao: false, pix: false, boleto: false },
      teste: false,
    };

    if (!config.ativo) {
      return indisponivel;
    }

    if (config.modo === 'teste') {
      const cnpjSessao = onlyDigits(usuario?.documento ?? '');
      const empresaAutorizada = Boolean(
        config.cnpj_teste && cnpjSessao === config.cnpj_teste,
      );
      const meiosTesteOk =
        empresaAutorizada &&
        config.meios_disponiveis.cartao &&
        config.meios_disponiveis.pix &&
        config.meios_disponiveis.boleto;

      if (!meiosTesteOk) {
        return indisponivel;
      }

      return {
        public_key: config.teste_public_key,
        meios: config.meios_disponiveis,
        teste: true,
      };
    }

    // Modo produção (T2: indisponível em runtime até liberação explícita).
    if (!this.settings.modoProducaoLiberado()) {
      return indisponivel;
    }

    return {
      public_key: config.public_key,
      meios: config.meios_disponiveis,
      teste: false,
    };
  }

  /**
   * Cria uma cobrança no Mercado Pago sobre um pedido já registrado em
   * `mercadopago_orders` (criado via `POST /orders` com `pagamento_online`).
   *
   * Regras aplicadas:
   * - T1/T2/T3/T4/T5/T6: chave geral, modo teste/produção, credenciais de teste
   *   separadas, restrição ao CNPJ de teste, NUNOTA negativo sem escrita no ERP.
   * - F1: confere `transaction_amount` (centavos) e `external_reference` == nunota
   *   antes de confirmar.
   * - F2: bloqueia novo pagamento após aprovação ou `erro_confirmacao_erp`; em
   *   falha do ERP no cartão aprovado devolve resposta segura sem convidar a pagar
   *   de novo.
   * - F3: exige `mercadopago_orders` pré-existente com o mesmo método, `codtipvenda`
   *   igual ao da setting e TOP do cliente (1000, nunca 1008); remove upsert.
   * - F5: antes de nova cobrança consulta o MP por `external_reference` e, após
   *   timeout/erro de rede, reaproveita a mesma `idempotency_key` para o mesmo
   *   nunota+metodo+valor.
   * - F7: recusa nova tentativa (409 devolvendo o pagamento pendente válido)
   *   enquanto existir cobrança `creating`/`pending`/`in_process` não expirada.
   */
  async criarPagamento(dto: CriarPagamentoMercadoPagoDto, usuario: Sessao) {
    const { codparc, cnpj } = this.acesso.exigirEmpresaComCnpj(usuario);

    const config = await this.settings.credenciaisMercadoPago();
    if (!config.ativo) {
      throw new ConflictException('meio de pagamento indisponível');
    }

    const ehModoTeste = config.modo === 'teste';
    let accessToken: string | null = null;
    let codtipvendaEsperado: number | null = null;

    if (ehModoTeste) {
      const autorizadoTeste = Boolean(
        config.cnpj_teste &&
          cnpj === config.cnpj_teste &&
          config.meios_disponiveis[dto.metodo] &&
          config.teste_access_token,
      );
      if (!autorizadoTeste) {
        throw new ConflictException('meio de pagamento indisponível');
      }
      accessToken = config.teste_access_token;
    } else {
      if (!this.settings.modoProducaoLiberado()) {
        throw new ConflictException('meio de pagamento indisponível');
      }
      codtipvendaEsperado = this.codtipvendaParaMeio(config, dto.metodo);
      if (
        !config.meios_disponiveis[dto.metodo] ||
        !config.access_token ||
        !codtipvendaEsperado
      ) {
        throw new ConflictException('meio de pagamento indisponível');
      }
      accessToken = config.access_token;
    }

    if (dto.metodo === 'cartao') {
      if (!dto.token?.trim()) {
        throw new BadRequestException('Informe o token do cartão.');
      }
      if (!dto.payment_method_id?.trim()) {
        throw new BadRequestException('Informe o método de pagamento do cartão.');
      }
    }

    // D2 / T5: só pode pagar pedido da própria empresa (positivo no ERP; negativo em mercadopago_orders).
    await this.acesso.exigirPedido(usuario, dto.nunota);

    // F3: exige mercadopago_orders pré-existente (criada em POST /orders com pagamento_online)
    // com o MESMO método e compatível com o modo ativo.
    const pedidoOnline = await this.prisma.mercadopago_orders.findUnique({
      where: { nunota: dto.nunota },
    });
    if (!pedidoOnline) {
      throw new ConflictException('pedido não aceita este pagamento');
    }
    if (pedidoOnline.codparc !== codparc) {
      throw new ForbiddenException('Este pedido não é seu.');
    }
    if (
      pedidoOnline.status === 'cancelado' ||
      pedidoOnline.metodo !== dto.metodo ||
      (ehModoTeste && dto.nunota > 0) ||
      (!ehModoTeste && dto.nunota < 0)
    ) {
      throw new ConflictException('pedido não aceita este pagamento');
    }

    // F2: bloqueia qualquer novo pagamento se já houve aprovação ou está em
    // confirmando_erp / erro_confirmacao_erp / confirmado_erp / confirmado_teste / revisao_manual.
    const pagamentoJaAprovado = await this.prisma.mercadopago_payments.findFirst({
      where: { nunota: dto.nunota, status: 'approved' },
      select: { id: true },
    });
    if (
      pedidoOnline.mp_payment_id_aprovado !== null ||
      pagamentoJaAprovado !== null ||
      pedidoOnline.confirmado_erp_em !== null ||
      STATUS_ORDER_BLOQUEIA_NOVO_PAGAMENTO.has(pedidoOnline.status)
    ) {
      throw new ConflictException('pedido já possui pagamento aprovado');
    }

    // Resolve dados e valor do pedido (T5 local para teste; ERP para produção).
    let valor = 0;
    if (ehModoTeste) {
      const pedidoTeste = await this.prisma.mercadopago_test_orders.findUnique({
        where: { nunota: dto.nunota },
      });
      if (!pedidoTeste) {
        throw new NotFoundException('Pedido não encontrado.');
      }
      if (pedidoTeste.codparc !== codparc) {
        throw new ForbiddenException('Este pedido não é seu.');
      }
      valor = Math.round(Number(pedidoTeste.valor ?? 0) * 100) / 100;
    } else {
      const pedido = await this.repo.findPedidoByNunota(dto.nunota);
      if (!pedido) {
        throw new NotFoundException('Pedido não encontrado.');
      }
      if (Number(pedido.codparc) !== codparc) {
        throw new ForbiddenException('Este pedido não é seu.');
      }
      if (pedido.ad_offline !== 'S') {
        throw new ConflictException(
          'Este pedido já foi confirmado e não aceita novo pagamento.',
        );
      }
      // F3: valida CODTIPVENDA do ERP == setting daquele meio e TOP do cliente (nunca 1008).
      if (
        Number(pedido.codtipvenda) !== codtipvendaEsperado ||
        Number(pedido.codtipoper) !== TOP_EMPRESA
      ) {
        throw new ConflictException('pedido não aceita este pagamento');
      }
      valor = Math.round(Number(pedido.vlrnota ?? 0) * 100) / 100;
    }

    if (!(valor > 0)) {
      throw new BadRequestException(
        'O pedido não possui valor válido para pagamento.',
      );
    }

    // F7: verifica tentativas anteriores; se houver creating/pending/in_process
    // ainda válido (não expirado), recusa com 409 devolvendo o pagamento pendente.
    const existentes = await this.prisma.mercadopago_payments.findMany({
      where: { nunota: dto.nunota },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    });

    const agoraMs = Date.now();
    for (const anterior of existentes) {
      if (!STATUS_PAGAMENTO_PENDENTE_ATIVO.has(anterior.status)) continue;

      if (anterior.status === 'creating') {
        const refData = anterior.updated_at ?? anterior.created_at;
        const creatingExpirado =
          refData !== null && agoraMs - refData.getTime() >= PRAZO_CREATING_MS;

        if (creatingExpirado) {
          await this.prisma.mercadopago_payments
            .update({
              where: { id: anterior.id },
              data: {
                status: 'failed',
                status_detail: STATUS_DETAIL_TIMEOUT_REDE,
                updated_at: new Date(agoraMs),
              },
            })
            .catch(() => undefined);
          anterior.status = 'failed';
          anterior.status_detail = STATUS_DETAIL_TIMEOUT_REDE;
          continue;
        }
      } else {
        const expirado =
          anterior.expira_em !== null &&
          anterior.expira_em.getTime() <= agoraMs;

        if (expirado) {
          await this.prisma.mercadopago_payments
            .update({
              where: { id: anterior.id },
              data: { status: 'expired', updated_at: new Date(agoraMs) },
            })
            .catch(() => undefined);
          anterior.status = 'expired';
          continue;
        }
      }

      throw new ConflictException({
        message: 'Já existe um pagamento pendente para este pedido.',
        pagamento_pendente: this.formatarPagamento(anterior, false),
      });
    }

    // D7: pagador sempre da empresa logada; valida tudo antes de chamar o MP.
    const payer = await this.montarPagador(codparc, usuario, dto.metodo);

    // F5: detecta tentativa anterior que falhou por timeout/rede para o mesmo
    // nunota + metodo + valor (sem mp_payment_id) para reaproveitar idempotency_key.
    const valorCentavos = Math.round(valor * 100);
    const tentativaReaproveitavel = existentes.find(
      (p) =>
        p.mp_payment_id === null &&
        p.status === 'failed' &&
        p.status_detail === STATUS_DETAIL_TIMEOUT_REDE &&
        p.metodo === dto.metodo &&
        Math.round(Number(p.valor) * 100) === valorCentavos,
    );

    // F5: antes de nova cobrança, consulta o MP por external_reference (nunota)
    // para evitar cobrança duplicada caso o gateway tenha criado o pagamento em
    // tentativa anterior que estourou timeout/rede.
    if (
      tentativaReaproveitavel &&
      typeof this.mpClient.buscarPagamentosPorReferencia === 'function'
    ) {
      const remotos = await this.mpClient.buscarPagamentosPorReferencia({
        accessToken: accessToken!,
        externalReference: String(dto.nunota),
      });
      await this.tratarPagamentosRemotosEncontrados({
        remotos,
        nunota: dto.nunota,
        codparc,
        userId: BigInt(usuario.id),
        metodo: dto.metodo,
        valorPedido: valor,
        tentativaSemId: tentativaReaproveitavel,
      });
    }

    const parcelas = dto.metodo === 'cartao' ? (dto.installments ?? 1) : 1;
    const paymentMethodId =
      dto.metodo === 'cartao'
        ? dto.payment_method_id!.trim()
        : dto.metodo === 'pix'
          ? 'pix'
          : 'bolbradesco';
    const issuerId =
      dto.metodo === 'cartao' ? dto.issuer_id?.trim() || null : null;

    // F5: reaproveita a MESMA idempotency_key após timeout/erro de rede; caso
    // contrário gera novo UUID (D1: nova tentativa após recusa/expiração).
    let idempotencyKey: string;
    let registro: any;
    if (tentativaReaproveitavel) {
      idempotencyKey = tentativaReaproveitavel.idempotency_key;
      registro = await this.prisma.mercadopago_payments.update({
        where: { id: tentativaReaproveitavel.id },
        data: {
          status: 'creating',
          status_detail: null,
          parcelas,
          payment_method_id: paymentMethodId,
          issuer_id: issuerId,
          updated_at: new Date(),
        },
      });
    } else {
      idempotencyKey = randomUUID();
      registro = await this.prisma.mercadopago_payments.create({
        data: {
          nunota: dto.nunota,
          codparc,
          user_id: BigInt(usuario.id),
          metodo: dto.metodo,
          idempotency_key: idempotencyKey,
          status: 'creating',
          valor,
          parcelas,
          payment_method_id: paymentMethodId,
          issuer_id: issuerId,
        },
      });
    }

    // D7: NUNCA envia `date_of_expiration` (usa validade padrão do Mercado Pago).
    const notificationUrl = process.env.MERCADOPAGO_WEBHOOK_URL?.trim() || undefined;
    const payload: MercadoPagoCreatePaymentPayload = {
      transaction_amount: valor,
      description: `Pedido #${dto.nunota}`,
      external_reference: String(dto.nunota),
      payment_method_id: paymentMethodId,
      payer,
      ...(notificationUrl ? { notification_url: notificationUrl } : {}),
    };

    if (dto.metodo === 'cartao') {
      payload.token = dto.token!.trim();
      payload.installments = parcelas;
      if (issuerId) {
        payload.issuer_id = issuerId;
      }
    }

    let mpResp: MercadoPagoPaymentResponse;
    try {
      mpResp = await this.mpClient.criarPagamento({
        accessToken: accessToken!,
        idempotencyKey,
        payload,
      });
    } catch (erro) {
      const ehTimeoutOuRede = !(erro instanceof BadRequestException);
      await this.prisma.mercadopago_payments
        .update({
          where: { id: registro.id },
          data: {
            status: 'failed',
            status_detail: ehTimeoutOuRede
              ? STATUS_DETAIL_TIMEOUT_REDE
              : erro instanceof Error
                ? erro.message.slice(0, 100)
                : 'erro_gateway',
            updated_at: new Date(),
          },
        })
        .catch(() => undefined);
      throw erro;
    }

    const mpPaymentId = String(mpResp.id);
    const status = String(mpResp.status ?? 'pending').toLowerCase();
    const statusDetail = mpResp.status_detail ?? null;
    const pixData = mpResp.point_of_interaction?.transaction_data;
    const boletoUrl = mpResp.transaction_details?.external_resource_url ?? null;
    const boletoLinha =
      mpResp.barcode?.content ?? mpResp.transaction_details?.digitable_line ?? null;
    const expiraEm = parseDataOpcional(mpResp.date_of_expiration);
    const aprovadoEm = parseDataOpcional(mpResp.date_approved);

    const atualizado = await this.prisma.mercadopago_payments.update({
      where: { id: registro.id },
      data: {
        mp_payment_id: mpPaymentId,
        status,
        status_detail: statusDetail,
        payment_method_id: mpResp.payment_method_id ?? registro.payment_method_id,
        issuer_id:
          mpResp.issuer_id != null ? String(mpResp.issuer_id) : registro.issuer_id,
        parcelas: Number(mpResp.installments ?? parcelas) || parcelas,
        pix_qr_code: dto.metodo === 'pix' ? (pixData?.qr_code ?? null) : null,
        pix_qr_code_base64:
          dto.metodo === 'pix' ? (pixData?.qr_code_base64 ?? null) : null,
        boleto_url: dto.metodo === 'boleto' ? boletoUrl : null,
        boleto_linha_digitavel: dto.metodo === 'boleto' ? boletoLinha : null,
        expira_em: expiraEm,
        aprovado_em: aprovadoEm,
        ultimo_payload_seguro: sanitizarRespostaMercadoPago(
          mpResp,
        ) as Prisma.InputJsonValue,
        updated_at: new Date(),
      },
    });

    let pedidoConfirmado = false;
    let mensagemCliente: string | undefined;

    // D1 / T5 / F1 / F2: Cartão aprovado na hora valida valor/ref e confirma.
    if (status === 'approved') {
      const divergencia = this.verificarDivergenciaValorEReferencia({
        mpPayment: mpResp,
        nunota: dto.nunota,
        valorPedido: valor,
      });

      if (divergencia) {
        await this.marcarRevisaoManual(dto.nunota, mpPaymentId, divergencia);
      } else if (ehModoTeste) {
        // T5: em modo teste marca localmente e NUNCA chama o ERP.
        const resTeste = await this.confirmarPedidoTeste(dto.nunota, mpPaymentId);
        if (resTeste.pagamentoDuplicado) {
          this.logger.error(
            `Pagamento duplicado aprovado (${mpPaymentId}) para pedido ${dto.nunota}, que já possuía pagamento aprovado (${resTeste.mpPaymentIdAprovado}). Sem estorno automático.`,
          );
          pedidoConfirmado = false;
        } else {
          pedidoConfirmado = resTeste.confirmado;
        }
      } else {
        try {
          const resultado = await this.confirmarPedidoSeAprovado(
            dto.nunota,
            mpPaymentId,
          );
          if (resultado.pagamentoDuplicado) {
            this.logger.error(
              `Pagamento duplicado aprovado (${mpPaymentId}) para pedido ${dto.nunota}, que já possuía pagamento aprovado (${resultado.mpPaymentIdAprovado}). Sem estorno automático.`,
            );
          }
          pedidoConfirmado = resultado.confirmado;
        } catch {
          // F2: pagamento foi aprovado no MP mas o ERP falhou; NÃO devolver
          // erro que leve o cliente a tentar pagar de novo. O reprocessamento
          // ocorre apenas pela rotina do F6.
          pedidoConfirmado = false;
          mensagemCliente =
            'Pagamento aprovado, estamos confirmando seu pedido.';
        }
      }
    }

    const formatado = this.formatarPagamento(atualizado, pedidoConfirmado);
    return mensagemCliente
      ? { ...formatado, mensagem: mensagemCliente }
      : formatado;
  }

  /**
   * Lista as tentativas de pagamento de um pedido da empresa logada.
   */
  async consultarPagamentosDoPedido(nunota: number, usuario: Sessao) {
    this.acesso.exigirEmpresaComCnpj(usuario);
    await this.acesso.exigirPedido(usuario, nunota);

    const [pedidoOnline, pagamentos] = await Promise.all([
      this.prisma.mercadopago_orders.findUnique({ where: { nunota } }),
      this.prisma.mercadopago_payments.findMany({
        where: { nunota },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      }),
    ]);

    const teste = nunota < 0;
    const confirmado = teste
      ? pedidoOnline?.status === 'confirmado_teste'
      : pedidoOnline?.confirmado_erp_em != null ||
        pedidoOnline?.status === 'confirmado_erp';

    const formatados = pagamentos.map((p) =>
      this.formatarPagamento(
        p,
        confirmado && p.mp_payment_id === pedidoOnline?.mp_payment_id_aprovado,
      ),
    );

    return {
      nunota,
      status_pedido: pedidoOnline?.status ?? null,
      pedido_confirmado: confirmado,
      confirmado_erp_em: teste
        ? null
        : (pedidoOnline?.confirmado_erp_em?.toISOString() ?? null),
      ultimo_pagamento: formatados[0] ?? null,
      pagamentos: formatados,
      teste,
    };
  }

  /**
   * Consulta uma tentativa de pagamento específica (somente da empresa dona).
   */
  async consultarPagamentoPorId(id: number, usuario: Sessao) {
    const { codparc } = this.acesso.exigirEmpresaComCnpj(usuario);

    const pagamento = await this.prisma.mercadopago_payments.findUnique({
      where: { id: BigInt(id) },
    });
    if (!pagamento) {
      throw new NotFoundException('Pagamento não encontrado.');
    }
    if (pagamento.codparc !== codparc) {
      throw new ForbiddenException('Este pagamento não é seu.');
    }

    const pedidoOnline = await this.prisma.mercadopago_orders.findUnique({
      where: { nunota: pagamento.nunota },
      select: {
        status: true,
        confirmado_erp_em: true,
        mp_payment_id_aprovado: true,
      },
    });
    const teste = pagamento.nunota < 0;
    const confirmado =
      pedidoOnline?.mp_payment_id_aprovado === pagamento.mp_payment_id &&
      (teste
        ? pedidoOnline?.status === 'confirmado_teste'
        : pedidoOnline?.confirmado_erp_em != null ||
          pedidoOnline?.status === 'confirmado_erp');

    return this.formatarPagamento(pagamento, confirmado);
  }

  /**
   * F6: Rotina protegida de admin para reprocessar SOMENTE a confirmação no ERP
   * de pedido preso em `confirmando_erp` ou `erro_confirmacao_erp`.
   *
   * Antes de chamar `CACSP.confirmarNota`, `OrderService.confirmarPagamentoOnline`
   * lê `STATUSNOTA` e `AD_OFFLINE` no ERP para nunca confirmar duas vezes uma
   * nota já confirmada (ex.: quando só o `saveRecord` do `AD_OFFLINE` falhou).
   */
  async reprocessarConfirmacaoErp(nunota: number) {
    if (nunota < 0) {
      throw new BadRequestException(
        'Pedidos de teste não são confirmados no ERP.',
      );
    }

    const pedidoOnline = await this.prisma.mercadopago_orders.findUnique({
      where: { nunota },
    });
    if (!pedidoOnline) {
      throw new NotFoundException('Pedido online não encontrado.');
    }

    if (
      pedidoOnline.status === 'confirmado_erp' ||
      pedidoOnline.confirmado_erp_em !== null
    ) {
      return { nunota, status: 'confirmado_erp', ja_confirmado: true };
    }

    if (
      pedidoOnline.status !== 'confirmando_erp' &&
      pedidoOnline.status !== 'erro_confirmacao_erp'
    ) {
      throw new ConflictException(
        'Pedido não está pendente de confirmação no ERP.',
      );
    }

    const pagamentoAprovado = await this.prisma.mercadopago_payments.findFirst({
      where: { nunota, status: 'approved' },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    });
    const mpPaymentId =
      pedidoOnline.mp_payment_id_aprovado ?? pagamentoAprovado?.mp_payment_id;
    if (!mpPaymentId) {
      throw new ConflictException(
        'Pedido não possui pagamento aprovado para confirmar no ERP.',
      );
    }

    await this.prisma.mercadopago_orders.update({
      where: { nunota },
      data: {
        status: 'confirmando_erp',
        mp_payment_id_aprovado: mpPaymentId,
        updated_at: new Date(),
      },
    });

    try {
      const res = await this.orderService.confirmarPagamentoOnline(nunota);
      await this.prisma.mercadopago_orders.update({
        where: { nunota },
        data: {
          status: 'confirmado_erp',
          mp_payment_id_aprovado: mpPaymentId,
          confirmado_erp_em: new Date(),
          ultimo_erro_erp: null,
          updated_at: new Date(),
        },
      });
      return {
        nunota,
        status: 'confirmado_erp',
        ja_confirmado: res.ja_confirmado,
      };
    } catch (erro) {
      const mensagem =
        erro instanceof Error
          ? erro.message.slice(0, 500)
          : 'erro_confirmacao_erp';
      this.logger.error(
        `Falha ao reprocessar confirmação ERP do pedido ${nunota} (pagamento ${mpPaymentId}): ${mensagem}`,
      );
      await this.prisma.mercadopago_orders
        .update({
          where: { nunota },
          data: {
            status: 'erro_confirmacao_erp',
            ultimo_erro_erp: mensagem,
            updated_at: new Date(),
          },
        })
        .catch(() => undefined);
      throw erro;
    }
  }

  /**
   * Processa notificação pública do webhook do Mercado Pago.
   *
   * 1. Valida assinatura HMAC-SHA256 (`x-signature`, `x-request-id`, `data.id`)
   *    com `crypto.timingSafeEqual` e janela de 5 min no `ts` (B1/F9), usando
   *    o segredo de teste em modo teste (T3).
   * 2. Garante idempotência por evento (`mercadopago_webhook_events`).
   * 3. SEMPRE consulta `GET /v1/payments/{id}` no Mercado Pago (nunca confia
   *    no status vindo no corpo do webhook).
   * 4. F5: se `mp_payment_id` não existir localmente mas `external_reference`
   *    apontar para pedido válido, reconcilia (grava `mp_payment_id` e segue);
   *    nunca marca `'pagamento_nao_encontrado'` como `processado: true`.
   * 5. F1/F7: confere existência do pedido, `transaction_amount` (centavos),
   *    `external_reference == nunota` e duplicidade de aprovação antes de
   *    confirmar; divergências vão para `revisao_manual` / `pedido_inexistente` /
   *    `pagamento_duplicado` com HTTP 200 e log de erro sem dados sensíveis.
   * 6. T5: pedido de teste (`nunota < 0`) confirma só localmente, nunca no ERP.
   * 7. D8: estornos/cancelamentos apenas atualizam localmente + log.
   */
  async processarWebhook(input: WebhookMercadoPagoInput) {
    const config = await this.settings.credenciaisMercadoPago();
    const ehModoTeste = config.modo === 'teste';
    const webhookSecret = ehModoTeste
      ? config.teste_webhook_secret
      : config.webhook_secret;
    const accessToken = ehModoTeste
      ? config.teste_access_token
      : config.access_token;

    const bodyData =
      input.body?.data && typeof input.body.data === 'object'
        ? (input.body.data as Record<string, unknown>)
        : null;
    const bodyDataId =
      bodyData?.id != null ? String(bodyData.id).trim() : '';
    const queryDataId = input.queryDataId?.trim() || '';

    if (
      queryDataId &&
      bodyDataId &&
      queryDataId.toLowerCase() !== bodyDataId.toLowerCase()
    ) {
      throw new UnauthorizedException('Assinatura do webhook inválida.');
    }
    const dataId = queryDataId || bodyDataId;

    const assinaturaValida = verifyMercadoPagoSignature({
      xSignature: input.xSignature,
      xRequestId: input.xRequestId,
      dataId,
      secret: webhookSecret,
    });
    if (!assinaturaValida) {
      this.logger.warn(
        'Webhook Mercado Pago rejeitado: assinatura ausente, inválida ou fora da janela de 5 minutos.',
      );
      throw new UnauthorizedException('Assinatura do webhook inválida.');
    }

    const action =
      typeof input.body?.action === 'string' ? input.body.action.trim() : '';
    const bodyType =
      typeof input.body?.type === 'string' ? input.body.type.trim() : '';
    const eventType = (
      bodyType ||
      input.queryType?.trim() ||
      action.split('.')[0] ||
      ''
    ).toLowerCase();

    if (eventType && eventType !== 'payment') {
      return { recebido: true, ignorado: true, motivo: 'tipo_nao_suportado' };
    }

    const notificationId =
      input.body?.id != null ? String(input.body.id).trim() : '';
    const xRequestId = input.xRequestId?.trim() || '';
    const eventKey = notificationId
      ? `notif:${notificationId}:${action || 'payment'}:${dataId}`.slice(0, 160)
      : `req:${xRequestId}:${dataId}`.slice(0, 160);

    // Reserva idempotente do evento.
    const evento = await this.reservarEventoWebhook({
      eventKey,
      xRequestId: xRequestId || null,
      notificationId: notificationId || null,
      mpPaymentId: dataId,
      action: action || null,
      eventType: eventType || 'payment',
    });

    if (evento.duplicado) {
      return { recebido: true, duplicado: true };
    }

    if (!accessToken) {
      await this.finalizarEventoWebhook(evento.id, {
        processado: false,
        resultado: 'sem_access_token',
        erro: 'Access token do Mercado Pago não configurado.',
      });
      throw new ServiceUnavailableException(
        'Access token do Mercado Pago não configurado.',
      );
    }

    // D1: SEMPRE consulta o pagamento diretamente no Mercado Pago antes de agir.
    const mpPayment = await this.mpClient.consultarPagamento({
      accessToken,
      mpPaymentId: dataId,
    });

    const mpPaymentId = String(mpPayment.id ?? dataId);
    const statusConsultado = String(mpPayment.status ?? '').toLowerCase();
    const statusDetail = mpPayment.status_detail ?? null;
    const aprovadoEm = parseDataOpcional(mpPayment.date_approved);

    let pagamentoLocal = await this.prisma.mercadopago_payments.findUnique({
      where: { mp_payment_id: mpPaymentId },
    });
    let outroAprovadoPreExistente: {
      id: bigint;
      mp_payment_id: string | null;
    } | null = null;

    // F5: pagamento desconhecido localmente -> tenta reconciliar por external_reference.
    if (!pagamentoLocal) {
      const nunotaRef = parseNunotaReferencia(mpPayment.external_reference);
      if (nunotaRef !== null) {
        if (ehModoTeste && nunotaRef > 0) {
          return this.ignorarWebhookModoTesteProducao({
            eventoId: evento.id,
            mpPaymentId,
            nunota: nunotaRef,
            statusConsultado,
          });
        }

        const pedidoOnlineRef = await this.prisma.mercadopago_orders.findUnique({
          where: { nunota: nunotaRef },
        });

        if (pedidoOnlineRef) {
          // Procura tentativa local em andamento ou que estourou timeout/rede
          // sem mp_payment_id (nunca reconcilia 'failed' recusada com 400).
          const tentativas = await this.prisma.mercadopago_payments.findMany({
            where: { nunota: nunotaRef },
            orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
          });
          const pendenteSemId = tentativas.find(
            (t) =>
              t.mp_payment_id === null &&
              (t.status === 'creating' ||
                t.status_detail === STATUS_DETAIL_TIMEOUT_REDE),
          );

          if (statusConsultado === 'approved' && (pendenteSemId || config.ativo)) {
            outroAprovadoPreExistente =
              await this.prisma.mercadopago_payments.findFirst({
                where: {
                  nunota: nunotaRef,
                  status: 'approved',
                  ...(pendenteSemId ? { id: { not: pendenteSemId.id } } : {}),
                },
                select: { id: true, mp_payment_id: true },
              });
          }

          if (pendenteSemId) {
            pagamentoLocal = await this.prisma.mercadopago_payments.update({
              where: { id: pendenteSemId.id },
              data: {
                mp_payment_id: mpPaymentId,
                status: statusConsultado,
                status_detail: statusDetail,
                aprovado_em: aprovadoEm ?? pendenteSemId.aprovado_em,
                ultimo_payload_seguro: sanitizarRespostaMercadoPago(
                  mpPayment,
                ) as Prisma.InputJsonValue,
                updated_at: new Date(),
              },
            });
          } else if (config.ativo) {
            // Cria vínculo reconciliado apenas quando a chave está ativa (T1).
            pagamentoLocal = await this.prisma.mercadopago_payments.create({
              data: {
                nunota: nunotaRef,
                codparc: pedidoOnlineRef.codparc,
                user_id: BigInt(0),
                metodo: pedidoOnlineRef.metodo,
                idempotency_key: `reconciled:${mpPaymentId}`.slice(0, 64),
                mp_payment_id: mpPaymentId,
                status: statusConsultado,
                status_detail: statusDetail,
                valor: Math.round(Number(mpPayment.transaction_amount ?? 0) * 100) / 100,
                parcelas: Number(mpPayment.installments ?? 1) || 1,
                payment_method_id: mpPayment.payment_method_id ?? null,
                issuer_id:
                  mpPayment.issuer_id != null ? String(mpPayment.issuer_id) : null,
                aprovado_em: aprovadoEm,
                ultimo_payload_seguro: sanitizarRespostaMercadoPago(
                  mpPayment,
                ) as Prisma.InputJsonValue,
              },
            });
          } else {
            // T1: chave desligada não cria pagamento novo; F5: não marca processado: true.
            await this.finalizarEventoWebhook(evento.id, {
              processado: false,
              statusConsultado,
              nunota: nunotaRef,
              resultado: 'pagamento_nao_encontrado',
            });
            return {
              recebido: true,
              ignorado: true,
              motivo: 'pagamento_nao_encontrado',
            };
          }
        } else {
          // Pedido não existe em mercadopago_orders: verifica se existe no ERP/teste (F1).
          const existePedido =
            nunotaRef < 0
              ? (await this.prisma.mercadopago_test_orders.findUnique({
                  where: { nunota: nunotaRef },
                })) !== null
              : (await this.repo.findPedidoByNunota(nunotaRef)) !== null;

          if (!existePedido) {
            this.logger.error(
              `Webhook Mercado Pago: pagamento ${mpPaymentId} refere-se ao pedido inexistente ${nunotaRef}.`,
            );
            await this.finalizarEventoWebhook(evento.id, {
              processado: true,
              statusConsultado,
              nunota: nunotaRef,
              resultado: 'pedido_inexistente',
            });
            return {
              recebido: true,
              duplicado: false,
              status: statusConsultado,
              resultado: 'pedido_inexistente',
            };
          }
        }
      }

      if (!pagamentoLocal) {
        // F5: nunca marcar 'pagamento_nao_encontrado' como processado: true.
        await this.finalizarEventoWebhook(evento.id, {
          processado: false,
          statusConsultado,
          resultado: 'pagamento_nao_encontrado',
        });
        return {
          recebido: true,
          ignorado: true,
          motivo: 'pagamento_nao_encontrado',
        };
      }
    } else {
      if (ehModoTeste && pagamentoLocal.nunota > 0) {
        return this.ignorarWebhookModoTesteProducao({
          eventoId: evento.id,
          mpPaymentId,
          nunota: pagamentoLocal.nunota,
          statusConsultado,
        });
      }

      // D1: verifica outro pagamento 'approved' no mesmo nunota (excluindo o próprio id)
      // antes de gravar este como 'approved', evitando falso-positivo mútuo em corrida
      // e garantindo que reentrega do mesmo pagamento não seja marcada como duplicado.
      if (statusConsultado === 'approved') {
        outroAprovadoPreExistente =
          await this.prisma.mercadopago_payments.findFirst({
            where: {
              nunota: pagamentoLocal.nunota,
              status: 'approved',
              id: { not: pagamentoLocal.id },
            },
            select: { id: true, mp_payment_id: true },
          });
      }

      await this.prisma.mercadopago_payments.update({
        where: { id: pagamentoLocal.id },
        data: {
          status: statusConsultado,
          status_detail: statusDetail,
          aprovado_em: aprovadoEm ?? pagamentoLocal.aprovado_em,
          ultimo_payload_seguro: sanitizarRespostaMercadoPago(
            mpPayment,
          ) as Prisma.InputJsonValue,
          updated_at: new Date(),
        },
      });
    }

    const nunota = pagamentoLocal.nunota;

    if (statusConsultado === 'approved') {
      const pedidoOnline = await this.prisma.mercadopago_orders.findUnique({
        where: { nunota },
      });

      const outroMpPaymentIdAprovado =
        pedidoOnline?.mp_payment_id_aprovado &&
        pedidoOnline.mp_payment_id_aprovado !== mpPaymentId
          ? pedidoOnline.mp_payment_id_aprovado
          : outroAprovadoPreExistente
            ? (outroAprovadoPreExistente.mp_payment_id ??
              `#${String(outroAprovadoPreExistente.id)}`)
            : null;

      // F7 / D1: se já havia OUTRO pagamento aprovado para o mesmo pedido
      // (via mp_payment_id_aprovado ou outro mercadopago_payments 'approved' no mesmo
      // nunota, inclusive após revisao_manual, em modo normal ou teste), registra
      // pagamento_duplicado e log de erro (sem estorno automático), HTTP 200.
      if (outroMpPaymentIdAprovado) {
        return this.registrarPagamentoDuplicado({
          eventoId: evento.id,
          nunota,
          mpPaymentId,
          mpPaymentIdAnterior: outroMpPaymentIdAprovado,
          statusConsultado,
        });
      }

      // F1: verifica existência do pedido atual e compara transaction_amount (centavos)
      // e external_reference == nunota ANTES de confirmar.
      const valorAtual = await this.obterValorAtualDoPedido(nunota);
      if (valorAtual === null) {
        this.logger.error(
          `Webhook Mercado Pago: pedido ${nunota} não existe mais ao aprovar pagamento ${mpPaymentId}.`,
        );
        if (pedidoOnline) {
          await this.prisma.mercadopago_orders
            .update({
              where: { nunota },
              data: {
                status: 'revisao_manual',
                ultimo_erro_erp: 'Pedido inexistente no momento da aprovação.',
                updated_at: new Date(),
              },
            })
            .catch(() => undefined);
        }
        await this.finalizarEventoWebhook(evento.id, {
          processado: true,
          statusConsultado,
          nunota,
          resultado: 'pedido_inexistente',
        });
        return {
          recebido: true,
          duplicado: false,
          status: statusConsultado,
          resultado: 'pedido_inexistente',
        };
      }

      const divergencia = this.verificarDivergenciaValorEReferencia({
        mpPayment,
        nunota,
        valorPedido: valorAtual,
      });
      if (divergencia) {
        await this.marcarRevisaoManual(nunota, mpPaymentId, divergencia);
        await this.finalizarEventoWebhook(evento.id, {
          processado: true,
          statusConsultado,
          nunota,
          resultado: 'revisao_manual',
        });
        return {
          recebido: true,
          duplicado: false,
          status: statusConsultado,
          resultado: 'revisao_manual',
        };
      }

      // T5: pedido de teste (nunota < 0) confirma SOMENTE localmente, nunca no ERP.
      if (nunota < 0) {
        const resTeste = await this.confirmarPedidoTeste(nunota, mpPaymentId);
        if (resTeste.pagamentoDuplicado) {
          return this.registrarPagamentoDuplicado({
            eventoId: evento.id,
            nunota,
            mpPaymentId,
            mpPaymentIdAnterior: resTeste.mpPaymentIdAprovado ?? 'desconhecido',
            statusConsultado,
          });
        }
        const resultado = resTeste.jaConfirmado
          ? 'ja_confirmado'
          : 'confirmado_teste';
        await this.finalizarEventoWebhook(evento.id, {
          processado: true,
          statusConsultado,
          nunota,
          resultado,
        });
        return {
          recebido: true,
          duplicado: false,
          status: statusConsultado,
          resultado,
          teste: true,
        };
      }

      // Defesa em profundidade: em modo teste nunca confirma pedido de produção no ERP.
      if (ehModoTeste) {
        return this.ignorarWebhookModoTesteProducao({
          eventoId: evento.id,
          mpPaymentId,
          nunota,
          statusConsultado,
        });
      }

      try {
        const res = await this.confirmarPedidoSeAprovado(nunota, mpPaymentId);
        if (res.pagamentoDuplicado) {
          return this.registrarPagamentoDuplicado({
            eventoId: evento.id,
            nunota,
            mpPaymentId,
            mpPaymentIdAnterior: res.mpPaymentIdAprovado ?? 'desconhecido',
            statusConsultado,
          });
        }
        const resultado = res.jaConfirmado ? 'ja_confirmado' : 'confirmado_erp';
        await this.finalizarEventoWebhook(evento.id, {
          processado: true,
          statusConsultado,
          nunota,
          resultado,
        });
        return {
          recebido: true,
          duplicado: false,
          status: statusConsultado,
          resultado,
        };
      } catch (erro) {
        const mensagem =
          erro instanceof Error
            ? erro.message.slice(0, 500)
            : 'erro_confirmacao_erp';
        await this.finalizarEventoWebhook(evento.id, {
          processado: false,
          statusConsultado,
          nunota,
          resultado: 'erro_confirmacao_erp',
          erro: mensagem,
        });
        throw erro;
      }
    }

    // D8: Estorno / chargeback / cancelamento apenas atualizam tabela local + log,
    // sem executar nada automático no ERP.
    if (STATUS_ESTORNO.has(statusConsultado) || statusConsultado === 'cancelled') {
      this.logger.warn(
        `Webhook Mercado Pago: pagamento ${mpPaymentId} do pedido ${nunota} mudou para '${statusConsultado}' (sem ação automática no ERP).`,
      );

      const pedidoOnline = await this.prisma.mercadopago_orders.findUnique({
        where: { nunota },
        select: { confirmado_erp_em: true, status: true },
      });

      const jaConfirmado =
        pedidoOnline?.confirmado_erp_em != null ||
        pedidoOnline?.status === 'confirmado_teste';

      if (jaConfirmado) {
        await this.prisma.mercadopago_orders.update({
          where: { nunota },
          data: {
            status: STATUS_ESTORNO.has(statusConsultado)
              ? 'estornado'
              : 'cancelado',
            updated_at: new Date(),
          },
        });
      }

      await this.finalizarEventoWebhook(evento.id, {
        processado: true,
        statusConsultado,
        nunota,
        resultado: 'status_atualizado',
      });

      return {
        recebido: true,
        duplicado: false,
        status: statusConsultado,
        resultado: 'status_atualizado',
      };
    }

    // rejected, expired, pending, in_process, authorized, in_mediation:
    // não confirma no ERP e não apaga o rascunho (D1).
    await this.finalizarEventoWebhook(evento.id, {
      processado: true,
      statusConsultado,
      nunota,
      resultado: 'status_atualizado',
    });

    return {
      recebido: true,
      duplicado: false,
      status: statusConsultado,
      resultado: 'status_atualizado',
    };
  }

  /**
   * D1 / D2: registra evento `pagamento_duplicado`, emite `logger.error` sem
   * segredos e responde HTTP 200 sem estorno automático e sem acionar o ERP.
   */
  private async registrarPagamentoDuplicado(params: {
    eventoId: bigint;
    nunota: number;
    mpPaymentId: string;
    mpPaymentIdAnterior: string;
    statusConsultado: string;
  }) {
    this.logger.error(
      `Webhook Mercado Pago: pagamento duplicado aprovado (${params.mpPaymentId}) para pedido ${params.nunota}, que já possuía pagamento aprovado (${params.mpPaymentIdAnterior}). Sem estorno automático.`,
    );
    await this.finalizarEventoWebhook(params.eventoId, {
      processado: true,
      statusConsultado: params.statusConsultado,
      nunota: params.nunota,
      resultado: 'pagamento_duplicado',
    });
    return {
      recebido: true,
      duplicado: false,
      status: params.statusConsultado,
      resultado: 'pagamento_duplicado',
      ...(params.nunota < 0 ? { teste: true } : {}),
    };
  }

  /**
   * Em modo teste, nunca processa ou confirma no ERP um pagamento cujo pedido
   * seja de produção (nunota > 0). Registra o evento de forma segura e responde 200.
   */
  private async ignorarWebhookModoTesteProducao(params: {
    eventoId: bigint;
    mpPaymentId: string;
    nunota: number;
    statusConsultado: string;
  }) {
    this.logger.warn(
      `Webhook Mercado Pago em modo teste ignorado para pedido de produção ${params.nunota} (pagamento ${params.mpPaymentId}).`,
    );
    await this.finalizarEventoWebhook(params.eventoId, {
      processado: true,
      statusConsultado: params.statusConsultado,
      nunota: params.nunota,
      resultado: 'ignorado_modo_teste',
    });
    return {
      recebido: true,
      duplicado: false,
      ignorado: true,
      status: params.statusConsultado,
      resultado: 'ignorado_modo_teste',
      teste: true,
    };
  }

  /**
   * F5: Processa pagamentos encontrados no MP por `external_reference` antes de
   * disparar nova cobrança após timeout/erro de rede.
   */
  private async tratarPagamentosRemotosEncontrados(params: {
    remotos: MercadoPagoPaymentResponse[];
    nunota: number;
    codparc: number;
    userId: bigint;
    metodo: MeioPagamentoMercadoPago;
    valorPedido: number;
    tentativaSemId: any;
  }) {
    const validos = params.remotos.filter(
      (r) => String(r.external_reference ?? '').trim() === String(params.nunota),
    );
    if (validos.length === 0) return;

    const aprovado = validos.find(
      (r) => String(r.status ?? '').toLowerCase() === 'approved',
    );
    if (aprovado) {
      const mpId = String(aprovado.id);
      await this.reconciliarTentativaLocal(params, aprovado, mpId);
      const divergencia = this.verificarDivergenciaValorEReferencia({
        mpPayment: aprovado,
        nunota: params.nunota,
        valorPedido: params.valorPedido,
      });
      if (divergencia) {
        await this.marcarRevisaoManual(params.nunota, mpId, divergencia);
      } else if (params.nunota < 0) {
        await this.confirmarPedidoTeste(params.nunota, mpId);
      } else {
        await this.confirmarPedidoSeAprovado(params.nunota, mpId).catch(
          () => undefined,
        );
      }
      throw new ConflictException('pedido já possui pagamento aprovado');
    }

    const agoraMs = Date.now();
    const pendente = validos.find((r) => {
      const st = String(r.status ?? '').toLowerCase();
      if (st !== 'pending' && st !== 'in_process') return false;
      const exp = parseDataOpcional(r.date_of_expiration);
      return exp === null || exp.getTime() > agoraMs;
    });

    if (pendente) {
      const mpId = String(pendente.id);
      const reconciliado = await this.reconciliarTentativaLocal(
        params,
        pendente,
        mpId,
      );
      throw new ConflictException({
        message: 'Já existe um pagamento pendente para este pedido.',
        pagamento_pendente: this.formatarPagamento(reconciliado, false),
      });
    }
  }

  private async reconciliarTentativaLocal(
    params: {
      nunota: number;
      codparc: number;
      userId: bigint;
      metodo: MeioPagamentoMercadoPago;
      valorPedido: number;
      tentativaSemId: any;
    },
    mpResp: MercadoPagoPaymentResponse,
    mpPaymentId: string,
  ) {
    const existentePorId = await this.prisma.mercadopago_payments.findUnique({
      where: { mp_payment_id: mpPaymentId },
    });
    const status = String(mpResp.status ?? 'pending').toLowerCase();
    const pixData = mpResp.point_of_interaction?.transaction_data;
    const boletoUrl = mpResp.transaction_details?.external_resource_url ?? null;
    const boletoLinha =
      mpResp.barcode?.content ?? mpResp.transaction_details?.digitable_line ?? null;
    const dadosAtualizacao = {
      mp_payment_id: mpPaymentId,
      status,
      status_detail: mpResp.status_detail ?? null,
      pix_qr_code: params.metodo === 'pix' ? (pixData?.qr_code ?? null) : null,
      pix_qr_code_base64:
        params.metodo === 'pix' ? (pixData?.qr_code_base64 ?? null) : null,
      boleto_url: params.metodo === 'boleto' ? boletoUrl : null,
      boleto_linha_digitavel: params.metodo === 'boleto' ? boletoLinha : null,
      expira_em: parseDataOpcional(mpResp.date_of_expiration),
      aprovado_em: parseDataOpcional(mpResp.date_approved),
      ultimo_payload_seguro: sanitizarRespostaMercadoPago(
        mpResp,
      ) as Prisma.InputJsonValue,
      updated_at: new Date(),
    };

    if (existentePorId) {
      return this.prisma.mercadopago_payments.update({
        where: { id: existentePorId.id },
        data: dadosAtualizacao,
      });
    }

    if (params.tentativaSemId) {
      return this.prisma.mercadopago_payments.update({
        where: { id: params.tentativaSemId.id },
        data: dadosAtualizacao,
      });
    }

    return this.prisma.mercadopago_payments.create({
      data: {
        nunota: params.nunota,
        codparc: params.codparc,
        user_id: params.userId,
        metodo: params.metodo,
        idempotency_key: `reconciled:${mpPaymentId}`.slice(0, 64),
        valor: params.valorPedido,
        parcelas: Number(mpResp.installments ?? 1) || 1,
        payment_method_id: mpResp.payment_method_id ?? null,
        issuer_id:
          mpResp.issuer_id != null ? String(mpResp.issuer_id) : null,
        ...dadosAtualizacao,
      },
    });
  }

  /**
   * F1: Lê o valor atual do pedido (local para teste; ERP para produção).
   * Devolve `null` se o pedido não existir mais.
   */
  private async obterValorAtualDoPedido(nunota: number): Promise<number | null> {
    if (nunota < 0) {
      const teste = await this.prisma.mercadopago_test_orders.findUnique({
        where: { nunota },
        select: { valor: true },
      });
      return teste ? Number(teste.valor) : null;
    }

    const pedido = await this.repo.findPedidoByNunota(nunota);
    if (!pedido) return null;
    return Number(pedido.vlrnota ?? 0);
  }

  /**
   * F1: Confere (a) `transaction_amount` do MP == valor atual do pedido em centavos
   * e (b) `external_reference` do MP == `String(nunota)`.
   */
  private verificarDivergenciaValorEReferencia(params: {
    mpPayment: MercadoPagoPaymentResponse;
    nunota: number;
    valorPedido: number;
  }): string | null {
    const esperadoCentavos = Math.round(params.valorPedido * 100);
    const recebidoCentavos =
      params.mpPayment.transaction_amount != null
        ? Math.round(Number(params.mpPayment.transaction_amount) * 100)
        : null;
    const externalRef =
      params.mpPayment.external_reference != null
        ? String(params.mpPayment.external_reference).trim()
        : null;

    if (externalRef !== String(params.nunota)) {
      return `Referência externa divergente (esperado=${params.nunota}, recebido=${externalRef ?? 'n/a'}).`;
    }

    if (recebidoCentavos === null || recebidoCentavos !== esperadoCentavos) {
      return `Valor divergente em centavos (esperado=${esperadoCentavos}, recebido=${recebidoCentavos ?? 'n/a'}).`;
    }

    return null;
  }

  private async marcarRevisaoManual(
    nunota: number,
    mpPaymentId: string,
    motivo: string,
  ) {
    this.logger.error(
      `Revisão manual obrigatória para pedido ${nunota} (pagamento ${mpPaymentId}): ${motivo}`,
    );
    await this.prisma.mercadopago_orders
      .update({
        where: { nunota },
        data: {
          status: 'revisao_manual',
          ultimo_erro_erp: motivo.slice(0, 500),
          updated_at: new Date(),
        },
      })
      .catch(() => undefined);
  }

  /**
   * T5: Confirmação exclusivamente local para pedidos de teste (`nunota < 0`).
   * NUNCA chama o ERP Sankhya.
   */
  private async confirmarPedidoTeste(
    nunota: number,
    mpPaymentId: string,
  ): Promise<{
    confirmado: boolean;
    jaConfirmado: boolean;
    pagamentoDuplicado: boolean;
    mpPaymentIdAprovado?: string | null;
  }> {
    const claimed = await this.prisma.mercadopago_orders.updateMany({
      where: {
        nunota,
        status: { notIn: ['confirmado_teste'] },
      },
      data: {
        status: 'confirmado_teste',
        mp_payment_id_aprovado: mpPaymentId,
        ultimo_erro_erp: null,
        updated_at: new Date(),
      },
    });
    if (claimed.count === 0) {
      const atual = await this.prisma.mercadopago_orders.findUnique({
        where: { nunota },
        select: { status: true, mp_payment_id_aprovado: true },
      });
      const pagamentoDuplicado = Boolean(
        atual?.mp_payment_id_aprovado &&
          atual.mp_payment_id_aprovado !== mpPaymentId,
      );
      return {
        confirmado: !pagamentoDuplicado && atual?.status === 'confirmado_teste',
        jaConfirmado: !pagamentoDuplicado,
        pagamentoDuplicado,
        mpPaymentIdAprovado: atual?.mp_payment_id_aprovado ?? null,
      };
    }
    return {
      confirmado: true,
      jaConfirmado: false,
      pagamentoDuplicado: false,
      mpPaymentIdAprovado: mpPaymentId,
    };
  }

  /**
   * Lock atômico em `mercadopago_orders` para garantir que `confirmarPagamentoOnline`
   * no ERP rode no máximo uma vez por pedido, mesmo sob webhooks simultâneos ou
   * aprovação imediata no cartão + webhook quase simultâneo.
   */
  private async confirmarPedidoSeAprovado(
    nunota: number,
    mpPaymentId: string,
  ): Promise<{
    confirmado: boolean;
    jaConfirmado: boolean;
    pagamentoDuplicado: boolean;
    mpPaymentIdAprovado?: string | null;
  }> {
    const claimed = await this.prisma.mercadopago_orders.updateMany({
      where: {
        nunota,
        confirmado_erp_em: null,
        status: { notIn: ['confirmando_erp', 'confirmado_erp'] },
      },
      data: {
        status: 'confirmando_erp',
        mp_payment_id_aprovado: mpPaymentId,
        updated_at: new Date(),
      },
    });

    if (claimed.count === 0) {
      const atual = await this.prisma.mercadopago_orders.findUnique({
        where: { nunota },
        select: {
          confirmado_erp_em: true,
          status: true,
          mp_payment_id_aprovado: true,
        },
      });
      const pagamentoDuplicado = Boolean(
        atual?.mp_payment_id_aprovado &&
          atual.mp_payment_id_aprovado !== mpPaymentId,
      );
      return {
        confirmado:
          !pagamentoDuplicado &&
          (atual?.confirmado_erp_em !== null || atual?.status === 'confirmado_erp'),
        jaConfirmado: !pagamentoDuplicado,
        pagamentoDuplicado,
        mpPaymentIdAprovado: atual?.mp_payment_id_aprovado ?? null,
      };
    }

    try {
      await this.orderService.confirmarPagamentoOnline(nunota);
      await this.prisma.mercadopago_orders.update({
        where: { nunota },
        data: {
          status: 'confirmado_erp',
          mp_payment_id_aprovado: mpPaymentId,
          confirmado_erp_em: new Date(),
          ultimo_erro_erp: null,
          updated_at: new Date(),
        },
      });
      return {
        confirmado: true,
        jaConfirmado: false,
        pagamentoDuplicado: false,
        mpPaymentIdAprovado: mpPaymentId,
      };
    } catch (erro) {
      const mensagem =
        erro instanceof Error
          ? erro.message.slice(0, 500)
          : 'erro_confirmacao_erp';
      this.logger.error(
        `Falha ao confirmar pedido ${nunota} no ERP após aprovação do pagamento ${mpPaymentId}: ${mensagem}`,
      );
      await this.prisma.mercadopago_orders
        .update({
          where: { nunota },
          data: {
            status: 'erro_confirmacao_erp',
            ultimo_erro_erp: mensagem,
            updated_at: new Date(),
          },
        })
        .catch(() => undefined);
      throw erro;
    }
  }

  private async reservarEventoWebhook(params: {
    eventKey: string;
    xRequestId: string | null;
    notificationId: string | null;
    mpPaymentId: string;
    action: string | null;
    eventType: string;
  }): Promise<{ id: bigint; duplicado: boolean }> {
    try {
      const criado = await this.prisma.mercadopago_webhook_events.create({
        data: {
          event_key: params.eventKey,
          x_request_id: params.xRequestId,
          mp_notification_id: params.notificationId,
          mp_payment_id: params.mpPaymentId,
          action: params.action,
          event_type: params.eventType,
        },
      });
      return { id: criado.id, duplicado: false };
    } catch {
      const existente = await this.prisma.mercadopago_webhook_events.findUnique({
        where: { event_key: params.eventKey },
      });
      if (!existente) {
        throw new ServiceUnavailableException(
          'Não foi possível registrar evento de webhook.',
        );
      }
      if (existente.processado) {
        return { id: existente.id, duplicado: true };
      }
      return { id: existente.id, duplicado: false };
    }
  }

  private async finalizarEventoWebhook(
    id: bigint,
    dados: {
      processado: boolean;
      statusConsultado?: string;
      nunota?: number;
      resultado: string;
      erro?: string;
    },
  ) {
    await this.prisma.mercadopago_webhook_events
      .update({
        where: { id },
        data: {
          processado: dados.processado,
          status_consultado: dados.statusConsultado ?? undefined,
          nunota: dados.nunota ?? undefined,
          resultado: dados.resultado,
          erro: dados.erro ?? null,
          processed_at: dados.processado ? new Date() : null,
        },
      })
      .catch(() => undefined);
  }

  /**
   * D7: Monta o pagador a partir da empresa logada (cadastro do ERP + sessão)
   * e recusa antes de chamar o Mercado Pago se faltar qualquer dado exigido.
   */
  private async montarPagador(
    codparc: number,
    usuario: Sessao,
    metodo: MeioPagamentoMercadoPago,
  ): Promise<MercadoPagoPayerPayload> {
    const cliente = await this.repo.findClienteOrcamento(codparc);

    const cnpj = onlyDigits(cliente?.cgc_cpf ?? usuario.documento ?? '');
    const razaoSocial = (
      cliente?.razaosocial ??
      cliente?.nomeparc ??
      usuario.nome ??
      ''
    ).trim();
    const email = (
      cliente?.email ??
      cliente?.emailnfe ??
      usuario.email ??
      ''
    ).trim();

    const faltando: string[] = [];
    if (!isCnpj(cnpj)) faltando.push('CNPJ válido');
    if (!razaoSocial) faltando.push('razão social');
    if (!email || !EMAIL_BASICO.test(email)) faltando.push('e-mail válido');

    const cep = onlyDigits(cliente?.cep ?? '');
    const logradouro = [cliente?.tipo_logradouro, cliente?.logradouro]
      .map((p) => p?.trim())
      .filter(Boolean)
      .join(' ')
      .trim();
    const numero = String(cliente?.numend ?? '').trim();
    const bairro = (cliente?.bairro ?? '').trim();
    const cidade = (cliente?.cidade ?? '').trim();
    const uf = (cliente?.uf ?? '').trim().toUpperCase();

    const enderecoCompleto =
      cep.length === 8 &&
      Boolean(logradouro) &&
      Boolean(numero) &&
      Boolean(bairro) &&
      Boolean(cidade) &&
      UF_VALIDA.test(uf);

    if (metodo === 'boleto') {
      if (cep.length !== 8) faltando.push('CEP');
      if (!logradouro) faltando.push('logradouro');
      if (!numero) faltando.push('número do endereço');
      if (!bairro) faltando.push('bairro');
      if (!cidade) faltando.push('cidade');
      if (!UF_VALIDA.test(uf)) faltando.push('UF');
    }

    if (faltando.length > 0) {
      throw new BadRequestException(
        `Dados cadastrais incompletos da empresa para pagamento: ${faltando.join(', ')}. Atualize o cadastro antes de tentar novamente.`,
      );
    }

    const { firstName, lastName } = dividirNomeEmpresa(razaoSocial);

    const payer: MercadoPagoPayerPayload = {
      email,
      first_name: firstName,
      last_name: lastName,
      entity_type: 'association',
      identification: {
        type: 'CNPJ',
        number: cnpj,
      },
    };

    if (enderecoCompleto) {
      payer.address = {
        zip_code: cep,
        street_name: logradouro,
        street_number: numero,
        neighborhood: bairro,
        city: cidade,
        federal_unit: uf,
      };
    }

    return payer;
  }

  private codtipvendaParaMeio(
    config: {
      codtipvenda_cartao: number | null;
      codtipvenda_pix: number | null;
      codtipvenda_boleto: number | null;
    },
    metodo: MeioPagamentoMercadoPago,
  ): number | null {
    if (metodo === 'cartao') return config.codtipvenda_cartao;
    if (metodo === 'pix') return config.codtipvenda_pix;
    return config.codtipvenda_boleto;
  }

  private formatarPagamento(
    p: {
      id: bigint;
      mp_payment_id: string | null;
      nunota: number;
      metodo: string;
      status: string;
      status_detail: string | null;
      valor: Prisma.Decimal | number;
      parcelas: number;
      payment_method_id: string | null;
      pix_qr_code: string | null;
      pix_qr_code_base64: string | null;
      boleto_url: string | null;
      boleto_linha_digitavel: string | null;
      expira_em: Date | null;
      aprovado_em: Date | null;
      created_at: Date;
    },
    pedidoConfirmado: boolean,
  ) {
    const expiraEm = p.expira_em ? p.expira_em.toISOString() : null;

    return {
      id: Number(p.id),
      mp_payment_id: p.mp_payment_id,
      nunota: p.nunota,
      metodo: p.metodo,
      status: p.status,
      status_detail: p.status_detail,
      valor: Number(p.valor),
      parcelas: p.parcelas,
      payment_method_id: p.payment_method_id,
      pedido_confirmado: pedidoConfirmado,
      teste: p.nunota < 0,
      expira_em: expiraEm,
      aprovado_em: p.aprovado_em ? p.aprovado_em.toISOString() : null,
      created_at: p.created_at.toISOString(),
      pix:
        p.metodo === 'pix'
          ? {
              qr_code: p.pix_qr_code,
              qr_code_base64: p.pix_qr_code_base64,
              expira_em: expiraEm,
            }
          : null,
      boleto:
        p.metodo === 'boleto'
          ? {
              url: p.boleto_url,
              linha_digitavel: p.boleto_linha_digitavel,
              expira_em: expiraEm,
            }
          : null,
    };
  }
}

function dividirNomeEmpresa(razaoSocial: string): {
  firstName: string;
  lastName: string;
} {
  const partes = razaoSocial.trim().split(/\s+/).filter(Boolean);
  if (partes.length <= 1) {
    const unico = (partes[0] ?? razaoSocial).slice(0, 100);
    return { firstName: unico, lastName: unico };
  }
  return {
    firstName: partes[0].slice(0, 100),
    lastName: partes.slice(1).join(' ').slice(0, 100),
  };
}

function parseDataOpcional(valor?: string | null): Date | null {
  if (!valor) return null;
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseNunotaReferencia(ref?: string | null): number | null {
  if (ref == null) return null;
  const limpo = String(ref).trim();
  if (!/^-?\d+$/.test(limpo)) return null;
  const n = Number(limpo);
  return Number.isSafeInteger(n) && n !== 0 ? n : null;
}
