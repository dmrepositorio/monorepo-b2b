import {
  Body,
  Controller,
  BadRequestException,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
import { OrderService } from './order.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { SaveOrderItemDto } from './dto/order-item.dto';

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
}

@ApiTags('orders')
@Controller('orders')
export class OrderController {
  constructor(private readonly orderService: OrderService) {}

  @Get()
  @ApiOperation({ summary: 'Pedidos do vendedor (TGFCAB, TIPMOV=P).' })
  async list(@Query() query: ListOrdersDto) {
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

    if (query.customer_id) {
      return this.orderService.findByCustomer(query.customer_id, query.limit);
    }

    return this.orderService.findBySeller(query.seller_id!, query.limit);
  }

  @Post()
  @ApiOperation({ summary: 'Sobe o rascunho para o ERP (CACSP, TOP 1000).' })
  async create(@Body() body: CreateOrderDto) {
    return this.orderService.create(body);
  }

  @Get(':nunota')
  @ApiOperation({ summary: 'Um pedido com seus itens.' })
  async findOne(@Param('nunota', ParseIntPipe) nunota: number) {
    return this.orderService.findByNunota(nunota);
  }

  @Patch(':nunota/itens')
  @ApiOperation({
    summary:
      'Altera a quantidade de um item do rascunho. Produto novo entra por POST /orders com revisão maior.',
  })
  async alterarQuantidade(
    @Param('nunota', ParseIntPipe) nunota: number,
    @Body() body: SaveOrderItemDto,
  ) {
    return this.orderService.alterarQuantidade(nunota, body);
  }

  @Delete(':nunota/itens/:sequencia')
  @ApiOperation({ summary: 'Remove item do rascunho.' })
  async removerItem(
    @Param('nunota', ParseIntPipe) nunota: number,
    @Param('sequencia', ParseIntPipe) sequencia: number,
  ) {
    return this.orderService.removerItem(nunota, sequencia);
  }

  @Delete(':nunota')
  @ApiOperation({ summary: 'Descarta o rascunho. Recusa pedido já enviado.' })
  async descartar(@Param('nunota', ParseIntPipe) nunota: number) {
    return this.orderService.descartar(nunota);
  }

  @Post(':nunota/confirmar')
  @ApiOperation({ summary: 'Envia de verdade: confirma a nota no ERP.' })
  async confirmar(@Param('nunota', ParseIntPipe) nunota: number) {
    return this.orderService.confirmar(nunota);
  }
}
