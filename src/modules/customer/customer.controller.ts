import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CustomerService } from './customer.service';
import {
  CreateCustomerDto,
  SearchCustomersDto,
  SellerCustomersDto,
  UpdateCustomerDto,
} from './dto/customer.dto';

@ApiTags('customers')
@Controller('customers')
export class CustomerController {
  constructor(private readonly customerService: CustomerService) {}

  @Get()
  @ApiOperation({
    summary: 'Busca clientes por código, CNPJ/CPF ou razão social.',
  })
  async search(@Query() query: SearchCustomersDto) {
    return this.customerService.search(query.search);
  }

  @Get('seller/:codvend')
  @ApiOperation({
    summary:
      'Clientes da carteira do vendedor. `limit` alto serve à carga offline.',
  })
  async bySeller(
    @Param('codvend', ParseIntPipe) codvend: number,
    @Query() query: SellerCustomersDto,
  ) {
    return this.customerService.findBySeller(codvend, query.limit);
  }

  @Get('cep/:cep')
  @ApiOperation({
    summary: 'Resolve o CEP nas chaves de endereço do ERP.',
    description:
      'Devolve codend/codbai/codcid mais logradouro, bairro, cidade e UF.',
  })
  async address(@Param('cep') cep: string) {
    return this.customerService.findAddress(cep);
  }

  // Depois de cep/ e seller/, que são rotas de dois segmentos.
  @Get(':codparc')
  @ApiOperation({ summary: 'Um cliente pelo código.' })
  async findByCode(@Param('codparc', ParseIntPipe) codparc: number) {
    return this.customerService.findByCode(codparc);
  }

  // 200 em vez do 201 padrão do Nest: o app trata != 200 como erro.
  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cadastra um cliente no ERP.' })
  async create(@Body() dto: CreateCustomerDto) {
    return this.customerService.create(dto);
  }

  @Put(':codparc')
  @ApiOperation({
    summary: 'Altera contato e endereço do cliente.',
    description: 'CNPJ/CPF e tipo de pessoa não são alteráveis.',
  })
  async update(
    @Param('codparc', ParseIntPipe) codparc: number,
    @Body() dto: UpdateCustomerDto,
  ) {
    return this.customerService.update(codparc, dto);
  }
}
