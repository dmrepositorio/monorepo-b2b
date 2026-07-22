import {
  Body,
  Controller,
  BadRequestException,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { OrderService } from './order.service';
import { CreateOrderDto } from './dto/create-order.dto';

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
}

@ApiTags('orders')
@Controller('orders')
export class OrderController {
  constructor(private readonly orderService: OrderService) {}

  @Get()
  @ApiOperation({ summary: 'Pedidos do vendedor (TGFCAB, TIPMOV=P).' })
  async list(@Query() query: ListOrdersDto) {
    if (query.customer_id) {
      return this.orderService.findByCustomer(query.customer_id, query.limit);
    }

    if (!query.seller_id) {
      // BadRequestException com mapa de campos: é o que o filtro converte em
      // 412 com `{campo: [mensagens]}`, o formato que o app já entende.
      throw new BadRequestException({
        seller_id: ['Informe seller_id ou customer_id'],
      });
    }

    return this.orderService.findBySeller(query.seller_id, query.limit);
  }

  @Post()
  @ApiOperation({ summary: 'Cria pedido no ERP (CACSP, TOP 1000).' })
  async create(@Body() body: CreateOrderDto) {
    return this.orderService.create(body);
  }

  @Get(':nunota')
  @ApiOperation({ summary: 'Um pedido com seus itens.' })
  async findOne(@Param('nunota', ParseIntPipe) nunota: number) {
    return this.orderService.findByNunota(nunota);
  }
}
