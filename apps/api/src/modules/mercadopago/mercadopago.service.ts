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
   */
  async configuracaoPublica() {
    const config = await this.settings.credenciaisMercadoPago();
    return {
      public_key: config.public_key,
      meios: config.meios_disponiveis,
    };
  }

  /**
   * Cria uma cobrança no Mercado Pago sobre um pedido em rascunho no ERP.
   *
   * Regras aplicadas:
   * - D1: cartão aprovado na hora confirma no ERP; Pix/boleto ficam em rascunho
   *   até confirmação via webhook; recusado/cancelado/expirado mantém rascunho
   *   para nova tentativa com novo `X-Idempotency-Key`.
   * - D2: valor vem SEMPRE do total do pedido no ERP; posse validada pela sessão.
   * - D3: somente empresa logada com CNPJ válido (403 caso contrário).
   * - D5: meio sem CODTIPVENDA ou credenciais obrigatórias retorna 409.
   * - D6: cartão aceita apenas token, payment_method_id, issuer_id, installments.
   * - D7: nunca envia `date_of_expiration`; pagador sempre da empresa logada;
   *   se faltar dado obrigatório do pagador, recusa antes de chamar o MP.
   */
  async criarPagamento(dto: CriarPagamentoMercadoPagoDto, usuario: Sessao) {
    const { codparc } = this.acesso.exigirEmpresaComCnpj(usuario);

    const config = await this.settings.credenciaisMercadoPago();
    const codtipvenda = this.codtipvendaParaMeio(config, dto.metodo);
    if (!config.meios_disponiveis[dto.metodo] || !config.access_token || !codtipvenda) {
      throw new ConflictException('meio de pagamento indisponível');
    }

    if (dto.metodo === 'cartao') {
      if (!dto.token?.trim()) {
        throw new BadRequestException('Informe o token do cartão.');
      }
      if (!dto.payment_method_id?.trim()) {
        throw new BadRequestException('Informe o método de pagamento do cartão.');
      }
    }

    // D2: só pode pagar pedido da própria empresa.
    await this.acesso.exigirPedido(usuario, dto.nunota);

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

    const pedidoOnlineAtual = await this.prisma.mercadopago_orders.findUnique({
      where: { nunota: dto.nunota },
    });
    if (
      pedidoOnlineAtual &&
      (pedidoOnlineAtual.confirmado_erp_em !== null ||
        pedidoOnlineAtual.status === 'confirmando_erp' ||
        pedidoOnlineAtual.status === 'confirmado_erp')
    ) {
      throw new ConflictException('Este pedido já possui pagamento aprovado.');
    }

    // D2: valor SEMPRE lido do total do pedido no ERP.
    const valor = Math.round(Number(pedido.vlrnota ?? 0) * 100) / 100;
    if (!(valor > 0)) {
      throw new BadRequestException(
        'O pedido não possui valor válido para pagamento.',
      );
    }

    // D7: pagador sempre da empresa logada; valida tudo antes de chamar o MP.
    const payer = await this.montarPagador(codparc, usuario, dto.metodo);

    const parcelas = dto.metodo === 'cartao' ? (dto.installments ?? 1) : 1;
    const idempotencyKey = randomUUID();

    // Garante trava D4 na tabela de pedidos online antes de falar com o gateway.
    await this.prisma.mercadopago_orders.upsert({
      where: { nunota: dto.nunota },
      create: {
        nunota: dto.nunota,
        codparc,
        metodo: dto.metodo,
        codtipvenda,
        status: 'aguardando_pagamento',
      },
      update: {
        metodo: dto.metodo,
        codtipvenda,
        updated_at: new Date(),
      },
    });

    const registro = await this.prisma.mercadopago_payments.create({
      data: {
        nunota: dto.nunota,
        codparc,
        user_id: BigInt(usuario.id),
        metodo: dto.metodo,
        idempotency_key: idempotencyKey,
        status: 'creating',
        valor,
        parcelas,
        payment_method_id:
          dto.metodo === 'cartao'
            ? dto.payment_method_id!.trim()
            : dto.metodo === 'pix'
              ? 'pix'
              : 'bolbradesco',
        issuer_id: dto.metodo === 'cartao' ? (dto.issuer_id?.trim() || null) : null,
      },
    });

    // D7: NUNCA envia `date_of_expiration` (usa validade padrão do Mercado Pago).
    const notificationUrl = process.env.MERCADOPAGO_WEBHOOK_URL?.trim() || undefined;
    const payload: MercadoPagoCreatePaymentPayload = {
      transaction_amount: valor,
      description: `Pedido #${dto.nunota}`,
      external_reference: String(dto.nunota),
      payment_method_id:
        dto.metodo === 'cartao'
          ? dto.payment_method_id!.trim()
          : dto.metodo === 'pix'
            ? 'pix'
            : 'bolbradesco',
      payer,
      ...(notificationUrl ? { notification_url: notificationUrl } : {}),
    };

    if (dto.metodo === 'cartao') {
      payload.token = dto.token!.trim();
      payload.installments = parcelas;
      if (dto.issuer_id?.trim()) {
        payload.issuer_id = dto.issuer_id.trim();
      }
    }

    let mpResp: MercadoPagoPaymentResponse;
    try {
      mpResp = await this.mpClient.criarPagamento({
        accessToken: config.access_token,
        idempotencyKey,
        payload,
      });
    } catch (erro) {
      await this.prisma.mercadopago_payments
        .update({
          where: { id: registro.id },
          data: {
            status: 'failed',
            status_detail:
              erro instanceof Error ? erro.message.slice(0, 100) : 'erro_gateway',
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
    // D1: Cartão aprovado na hora confirma o pedido no ERP imediatamente.
    // Pix/boleto ou qualquer status != approved permanecem em rascunho.
    if (status === 'approved') {
      const resultado = await this.confirmarPedidoSeAprovado(
        dto.nunota,
        mpPaymentId,
      );
      pedidoConfirmado = resultado.confirmado;
    }

    return this.formatarPagamento(atualizado, pedidoConfirmado);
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

    const confirmado = pedidoOnline?.confirmado_erp_em != null;
    const formatados = pagamentos.map((p) =>
      this.formatarPagamento(p, confirmado && p.mp_payment_id === pedidoOnline?.mp_payment_id_aprovado),
    );

    return {
      nunota,
      status_pedido: pedidoOnline?.status ?? null,
      pedido_confirmado: confirmado,
      confirmado_erp_em: pedidoOnline?.confirmado_erp_em?.toISOString() ?? null,
      ultimo_pagamento: formatados[0] ?? null,
      pagamentos: formatados,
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
      select: { confirmado_erp_em: true, mp_payment_id_aprovado: true },
    });
    const confirmado =
      pedidoOnline?.confirmado_erp_em != null &&
      pedidoOnline.mp_payment_id_aprovado === pagamento.mp_payment_id;

    return this.formatarPagamento(pagamento, confirmado);
  }

  /**
   * Processa notificação pública do webhook do Mercado Pago.
   *
   * 1. Valida assinatura HMAC-SHA256 (`x-signature`, `x-request-id`, `data.id`)
   *    com `crypto.timingSafeEqual` contra o `webhook_secret` configurado.
   * 2. Garante idempotência por evento (`mercadopago_webhook_events`).
   * 3. SEMPRE consulta `GET /v1/payments/{id}` no Mercado Pago (nunca confia
   *    no status vindo no corpo do webhook).
   * 4. Confirma no ERP SOMENTE quando o status consultado é `approved` e usando
   *    lock atômico em `mercadopago_orders` para nunca confirmar duas vezes.
   * 5. Estornos/cancelamentos (D8) apenas atualizam o status local e registram
   *    log, sem ação automática no ERP.
   */
  async processarWebhook(input: WebhookMercadoPagoInput) {
    const config = await this.settings.credenciaisMercadoPago();

    const bodyData =
      input.body?.data && typeof input.body.data === 'object'
        ? (input.body.data as Record<string, unknown>)
        : null;
    const bodyDataId =
      bodyData?.id != null ? String(bodyData.id).trim() : '';
    const queryDataId = input.queryDataId?.trim() || '';

    if (queryDataId && bodyDataId && queryDataId.toLowerCase() !== bodyDataId.toLowerCase()) {
      throw new UnauthorizedException('Assinatura do webhook inválida.');
    }
    const dataId = queryDataId || bodyDataId;

    const assinaturaValida = verifyMercadoPagoSignature({
      xSignature: input.xSignature,
      xRequestId: input.xRequestId,
      dataId,
      secret: config.webhook_secret,
    });
    if (!assinaturaValida) {
      this.logger.warn('Webhook Mercado Pago rejeitado: assinatura ausente ou inválida.');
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

    if (!config.access_token) {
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
      accessToken: config.access_token,
      mpPaymentId: dataId,
    });

    const mpPaymentId = String(mpPayment.id ?? dataId);
    const statusConsultado = String(mpPayment.status ?? '').toLowerCase();
    const statusDetail = mpPayment.status_detail ?? null;
    const aprovadoEm = parseDataOpcional(mpPayment.date_approved);

    const pagamentoLocal = await this.prisma.mercadopago_payments.findUnique({
      where: { mp_payment_id: mpPaymentId },
    });

    if (!pagamentoLocal) {
      await this.finalizarEventoWebhook(evento.id, {
        processado: true,
        statusConsultado,
        resultado: 'pagamento_nao_encontrado',
      });
      return { recebido: true, ignorado: true, motivo: 'pagamento_nao_encontrado' };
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

    if (statusConsultado === 'approved') {
      try {
        const res = await this.confirmarPedidoSeAprovado(
          pagamentoLocal.nunota,
          mpPaymentId,
        );
        const resultado = res.jaConfirmado ? 'ja_confirmado' : 'confirmado_erp';
        await this.finalizarEventoWebhook(evento.id, {
          processado: true,
          statusConsultado,
          nunota: pagamentoLocal.nunota,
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
          erro instanceof Error ? erro.message.slice(0, 500) : 'erro_confirmacao_erp';
        await this.finalizarEventoWebhook(evento.id, {
          processado: false,
          statusConsultado,
          nunota: pagamentoLocal.nunota,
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
        `Webhook Mercado Pago: pagamento ${mpPaymentId} do pedido ${pagamentoLocal.nunota} mudou para '${statusConsultado}' (sem ação automática no ERP).`,
      );

      const pedidoOnline = await this.prisma.mercadopago_orders.findUnique({
        where: { nunota: pagamentoLocal.nunota },
        select: { confirmado_erp_em: true },
      });

      // Se o pedido já havia sido confirmado no ERP, reflete estorno/cancelamento
      // localmente; se ainda era rascunho não pago, mantém aguardando_pagamento
      // para a empresa poder tentar pagar de novo (D1).
      if (pedidoOnline?.confirmado_erp_em) {
        await this.prisma.mercadopago_orders.update({
          where: { nunota: pagamentoLocal.nunota },
          data: {
            status: STATUS_ESTORNO.has(statusConsultado) ? 'estornado' : 'cancelado',
            updated_at: new Date(),
          },
        });
      }

      await this.finalizarEventoWebhook(evento.id, {
        processado: true,
        statusConsultado,
        nunota: pagamentoLocal.nunota,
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
      nunota: pagamentoLocal.nunota,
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
   * Lock atômico em `mercadopago_orders` para garantir que `confirmarPagamentoOnline`
   * no ERP rode no máximo uma vez por pedido, mesmo sob webhooks simultâneos ou
   * aprovação imediata no cartão + webhook quase simultâneo.
   */
  private async confirmarPedidoSeAprovado(
    nunota: number,
    mpPaymentId: string,
  ): Promise<{ confirmado: boolean; jaConfirmado: boolean }> {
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
        select: { confirmado_erp_em: true, status: true },
      });
      return {
        confirmado:
          atual?.confirmado_erp_em !== null || atual?.status === 'confirmado_erp',
        jaConfirmado: true,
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
      return { confirmado: true, jaConfirmado: false };
    } catch (erro) {
      const mensagem =
        erro instanceof Error ? erro.message.slice(0, 500) : 'erro_confirmacao_erp';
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
