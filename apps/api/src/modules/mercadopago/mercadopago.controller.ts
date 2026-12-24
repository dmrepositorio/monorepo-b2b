import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import {
  Autenticado,
  IgnoraSessao,
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { AcessoService } from '../../common/auth/acesso.service';
import { PERMISSOES } from '../admin/permissions.catalog';
import { MercadoPagoService } from './mercadopago.service';
import { CriarPagamentoMercadoPagoDto } from './dto/criar-pagamento.dto';
import { PciCardDataGuard } from './pci-card-data.guard';

/**
 * Rotas autenticadas de pagamento online (Mercado Pago) para empresas com CNPJ.
 *
 * - Anônimo sem sessão -> 401 (`SessionGuard`).
 * - Vendedor, admin/supervisor ou conta sem CNPJ válido -> 403 (`exigirEmpresaComCnpj`).
 * - Posse do pedido sempre validada na sessão (`exigirPedido`).
 */
@ApiTags('payments')
@ApiBearerAuth()
@Controller('payments/mercadopago')
export class MercadoPagoController {
  constructor(
    private readonly mercadoPago: MercadoPagoService,
    private readonly acesso: AcessoService,
  ) {}

  @Get('config')
  @Autenticado()
  @ApiOperation({
    summary:
      'Disponibilidade dos meios (cartão, Pix, boleto) e public_key do Mercado Pago.',
  })
  async config(@UsuarioLogado() usuario: Sessao) {
    this.acesso.exigirEmpresaComCnpj(usuario);
    return this.mercadoPago.configuracaoPublica(usuario);
  }

  @Post()
  @RequirePermission(PERMISSOES.PEDIDOS_CRIAR)
  @UseGuards(PciCardDataGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Cria pagamento no Mercado Pago (cartão tokenizado, Pix ou boleto) para um pedido em rascunho.',
  })
  async criar(
    @Body() body: CriarPagamentoMercadoPagoDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    this.acesso.exigirEmpresaComCnpj(usuario);
    return this.mercadoPago.criarPagamento(body, usuario);
  }

  @Get('orders/:nunota')
  @RequirePermission(PERMISSOES.PEDIDOS_VER)
  @ApiOperation({
    summary: 'Consulta o status e as tentativas de pagamento online de um pedido.',
  })
  async consultarPorPedido(
    @Param('nunota', ParseIntPipe) nunota: number,
    @UsuarioLogado() usuario: Sessao,
  ) {
    this.acesso.exigirEmpresaComCnpj(usuario);
    return this.mercadoPago.consultarPagamentosDoPedido(nunota, usuario);
  }

  @Post('admin/orders/:nunota/reprocessar')
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Reprocessa somente a confirmação no ERP de pedido preso em confirmando_erp ou erro_confirmacao_erp (F6).',
  })
  async reprocessarConfirmacaoErp(
    @Param('nunota', ParseIntPipe) nunota: number,
  ) {
    return this.mercadoPago.reprocessarConfirmacaoErp(nunota);
  }

  @Get(':id')
  @RequirePermission(PERMISSOES.PEDIDOS_VER)
  @ApiOperation({ summary: 'Consulta uma tentativa de pagamento pelo ID local.' })
  async consultarPorId(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioLogado() usuario: Sessao,
  ) {
    this.acesso.exigirEmpresaComCnpj(usuario);
    return this.mercadoPago.consultarPagamentoPorId(id, usuario);
  }
}

/**
 * Única rota pública nova: webhook do Mercado Pago.
 *
 * Fora do guard global de `X-API-KEY` (`@Public()`) e de sessão (`@IgnoraSessao()`),
 * protegida exclusivamente por validação criptográfica HMAC-SHA256 com
 * `crypto.timingSafeEqual`.
 *
 * Lê `req` diretamente (sem DTO com `forbidNonWhitelisted`) para tolerar campos
 * adicionais enviados pelo Mercado Pago, extraindo e validando manualmente apenas
 * os campos necessários — nunca gravando o corpo cru no banco.
 */
@ApiTags('webhooks')
@Controller('webhooks/mercadopago')
export class MercadoPagoWebhookController {
  constructor(private readonly mercadoPago: MercadoPagoService) {}

  @Public()
  @IgnoraSessao()
  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Webhook público do Mercado Pago (assinatura HMAC-SHA256 validada).',
  })
  async receber(@Req() req: Request) {
    const query = req.query as Record<string, unknown>;
    const queryDataId =
      typeof query?.['data.id'] === 'string'
        ? query['data.id']
        : typeof query?.id === 'string'
          ? query.id
          : undefined;
    const queryType =
      typeof query?.type === 'string'
        ? query.type
        : typeof query?.topic === 'string'
          ? query.topic
          : undefined;

    const body =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>)
        : {};

    return this.mercadoPago.processarWebhook({
      xSignature: req.header('x-signature') ?? undefined,
      xRequestId: req.header('x-request-id') ?? undefined,
      queryDataId,
      queryType,
      body,
    });
  }
}
