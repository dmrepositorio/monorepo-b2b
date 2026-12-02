import {
  Body,
  Controller,
  BadRequestException,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { OrderService } from './order.service';
import { OrderCreateThrottlerGuard } from './order-create-throttler.guard';
import { CreateOrderDto } from './dto/create-order.dto';
import { SaveOrderItemDto } from './dto/order-item.dto';
import {
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { AcessoService } from '../../common/auth/acesso.service';

class ListOrdersDto {
  /** Um dos dois: pedidos do vendedor ou pedidos da empresa (B2B). */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Vendedor inválido' })
  @Min(1, { message: 'Vendedor inválido' })
  seller_id?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Cliente inválido' })
  @Min(1, { message: 'Cliente inválido' })
  customer_id?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  /** Só os rascunhos que ainda não foram enviados (AD_OFFLINE = 'S'). */
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  rascunho?: boolean;

  /** Número do pedido/nota, CNPJ/CPF ou nome do cliente. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  busca?: string;

  /** Página de `limit` pedidos, a partir de 1. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pagina?: number;
}

@ApiTags('orders')
@Controller('orders')
export class OrderController {
  constructor(
    private readonly orderService: OrderService,
    private readonly acesso: AcessoService,
  ) {}

  @RequirePermission(PERMISSOES.PEDIDOS_VER)
  @Get()
  @ApiOperation({ summary: 'Pedidos do vendedor (TGFCAB, TIPMOV=P).' })
  async list(@Query() query: ListOrdersDto, @UsuarioLogado() usuario: Sessao) {
    // Vendedor e cliente da query não valem por si: a empresa vê só os dela,
    // o vendedor só os dele ou de cliente da carteira.
    if (!this.acesso.backOffice(usuario)) {
      if (query.customer_id || usuario.codparc) {
        query.customer_id = await this.acesso.cliente(usuario, query.customer_id);
        query.seller_id = undefined;
      } else {
        query.seller_id = this.acesso.vendedor(usuario);
      }
    }

    if (!query.customer_id && !query.seller_id) {
      // BadRequestException com mapa de campos: é o que o filtro converte em
      // 412 com `{campo: [mensagens]}`, o formato que o app já entende.
      throw new BadRequestException({
        seller_id: ['Informe seller_id ou customer_id'],
      });
    }

    if (query.rascunho) {
      return this.orderService.findRascunhos(
        { codvend: query.seller_id, codparc: query.customer_id },
        query.limit,
      );
    }

    const filtro = { busca: query.busca, pagina: query.pagina };

    if (query.customer_id) {
      return this.orderService.findByCustomer(query.customer_id, query.limit, filtro);
    }

    return this.orderService.findBySeller(query.seller_id!, query.limit, filtro);
  }

  @RequirePermission(PERMISSOES.PEDIDOS_CRIAR)
  @UseGuards(OrderCreateThrottlerGuard)
  @Post()
  // 200 e não o 201 padrão do Nest: o RestClient do app trata qualquer outro
  // código como erro. Com 201 o pedido entrava no ERP e a tela acusava falha,
  // e o vendedor reenviava — duplicando o pedido.
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Sobe o rascunho para o ERP (CACSP): TOP 1008 do vendedor, 1000 do cliente (CNPJ).',
  })
  async create(@Body() body: CreateOrderDto, @UsuarioLogado() usuario: Sessao) {
    // Pagamento online é exclusivo de empresa logada com CNPJ válido (D3/D4).
    if (body.pagamento_online) {
      this.acesso.exigirEmpresaComCnpj(usuario);
    }

    // Conta de cliente compra só como ela mesma, e sempre como venda passiva —
    // o app não manda `origem`, e o login com CNPJ caía como vendedor.
    if (usuario.codparc) {
      body.codparc = usuario.codparc;
      body.origem = 'empresa';
    }

    // O pedido entra no ERP pelo usuário técnico, então o vendedor é o que o
    // login fixou na sessão — não o que o app manda.
    if (!usuario.codvendSessao) {
      throw new BadRequestException('Sua conta não tem vendedor vinculado para fazer pedidos.');
    }
    body.codvend = usuario.codvendSessao;
    body.codparc = await this.acesso.cliente(usuario, body.codparc);

    // O uuid pode já ter pedido: só devolve ou refaz se o pedido for deste
    // usuário — senão um uuid vazado abriria (ou apagaria) o pedido alheio.
    return this.orderService.create(
      body,
      (nunota) => this.acesso.exigirPedidoEscrita(usuario, nunota),
      usuario,
    );
  }

  /**
   * Confere um pedido principal antes de lançar o complemento e devolve a
   * entrega que o complemento herda (a tela trava esse campo).
   */
  @RequirePermission(PERMISSOES.PEDIDOS_CRIAR)
  @Get(':nunota/principal')
  @ApiOperation({ summary: 'Valida o pedido principal de um complemento.' })
  async principal(
    @Param('nunota', ParseIntPipe) nunota: number,
    @Query('codparc', ParseIntPipe) codparc: number,
    @UsuarioLogado() usuario: Sessao,
  ) {
    // Cliente da carteira (ou a própria empresa); o principal() exige que o
    // pedido seja desse cliente — é isso que garante que ele é do usuário.
    const cliente = await this.acesso.cliente(usuario, codparc);
    return this.orderService.principal(nunota, cliente);
  }

  @RequirePermission(PERMISSOES.PEDIDOS_VER)
  @Get(':nunota')
  @ApiOperation({ summary: 'Um pedido com seus itens.' })
  async findOne(
    @Param('nunota', ParseIntPipe) nunota: number,
    @UsuarioLogado() usuario: Sessao,
  ) {
    await this.acesso.exigirPedido(usuario, nunota);
    return this.orderService.findByNunota(nunota);
  }

  @RequirePermission(PERMISSOES.PEDIDOS_CRIAR)
  @Patch(':nunota/itens')
  @ApiOperation({
    summary:
      'Altera a quantidade de um item do rascunho. Produto novo entra por POST /orders com revisão maior.',
  })
  async alterarQuantidade(
    @Param('nunota', ParseIntPipe) nunota: number,
    @Body() body: SaveOrderItemDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    await this.acesso.exigirPedidoEscrita(usuario, nunota);
    return this.orderService.alterarQuantidade(nunota, body);
  }

  @RequirePermission(PERMISSOES.PEDIDOS_CRIAR)
  @Delete(':nunota/itens/:sequencia')
  @ApiOperation({ summary: 'Remove item do rascunho.' })
  async removerItem(
    @Param('nunota', ParseIntPipe) nunota: number,
    @Param('sequencia', ParseIntPipe) sequencia: number,
    @UsuarioLogado() usuario: Sessao,
  ) {
    await this.acesso.exigirPedidoEscrita(usuario, nunota);
    return this.orderService.removerItem(nunota, sequencia);
  }

  @RequirePermission(PERMISSOES.PEDIDOS_CRIAR)
  @Delete(':nunota')
  @ApiOperation({ summary: 'Descarta o rascunho. Recusa pedido já enviado.' })
  async descartar(
    @Param('nunota', ParseIntPipe) nunota: number,
    @UsuarioLogado() usuario: Sessao,
  ) {
    await this.acesso.exigirPedidoEscrita(usuario, nunota);
    return this.orderService.descartar(nunota);
  }

  @RequirePermission(PERMISSOES.PEDIDOS_CRIAR)
  @Post(':nunota/confirmar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Envia o pedido. TOP 1008 (vendedor) fica só incluído, sem confirmar; TOP 1000 (CNPJ) confirma a nota no ERP.',
  })
  async confirmar(
    @Param('nunota', ParseIntPipe) nunota: number,
    @UsuarioLogado() usuario: Sessao,
  ) {
    await this.acesso.exigirPedidoEscrita(usuario, nunota);
    return this.orderService.confirmar(nunota);
  }

  @RequirePermission(PERMISSOES.PEDIDOS_CRIAR)
  @Post(':nunota/pix')
  @ApiOperation({
    summary: 'Gera (ou devolve a vigente) a cobrança Pix. Na TOP 1008 só sai após confirmar: antes disso devolve situacao aguardando_confirmacao.',
  })
  async gerarPix(
    @Param('nunota', ParseIntPipe) nunota: number,
    @UsuarioLogado() usuario: Sessao,
  ) {
    await this.acesso.exigirPedidoEscrita(usuario, nunota);
    return this.orderService.gerarPix(nunota);
  }

  @RequirePermission(PERMISSOES.PEDIDOS_VER)
  @Get(':nunota/pix')
  @ApiOperation({ summary: 'Situação da cobrança Pix do pedido.' })
  async consultarPix(
    @Param('nunota', ParseIntPipe) nunota: number,
    @UsuarioLogado() usuario: Sessao,
  ) {
    await this.acesso.exigirPedido(usuario, nunota);
    return this.orderService.consultarPix(nunota);
  }
}
