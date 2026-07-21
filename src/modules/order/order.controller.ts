import {
  Body,
  Controller,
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
  @Type(() => Number)
  @IsInt({ message: 'Vendedor inválido' })
  @Min(1, { message: 'Vendedor inválido' })
  seller_id!: number;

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
