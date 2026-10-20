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
import {
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';

@ApiTags('customers')
@Controller('customers')
export class CustomerController {
  constructor(private readonly customerService: CustomerService) {}

  @RequirePermission(PERMISSOES.CLIENTES_VER)
  @Get()
  @ApiOperation({
    summary: 'Busca clientes por código, CNPJ/CPF ou razão social.',
  })
  async search(
    @Query() query: SearchCustomersDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    return this.customerService.search(query.search, usuario.codvend);
  }

  @RequirePermission(PERMISSOES.CLIENTES_VER)
  @Get('seller/:codvend')
  @ApiOperation({
    summary:
      'Clientes da carteira do vendedor. `limit` alto serve à carga offline.',
  })
  async bySeller(
    @Param('codvend', ParseIntPipe) codvend: number,
    @Query() query: SellerCustomersDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    // Vendedor só lista a própria carteira, seja qual for o código na URL.
    return this.customerService.findBySeller(
      usuario.codvend ?? codvend,
      query.limit,
    );
  }

  // Sem permissão de propósito: quem usa isto é o formulário de cadastro PJ,
  // preenchido por visitante que ainda não tem conta. Exigir `clientes.ver`
  // deixava os campos de endereço eternamente vazios e travados.
  //
  // Não vaza nada: a resposta é dado postal (logradouro, bairro, cidade, UF)
  // mais as chaves de endereço do ERP — nenhum dado de cliente.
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
  @RequirePermission(PERMISSOES.CLIENTES_VER)
  @Get(':codparc')
  @ApiOperation({ summary: 'Um cliente pelo código.' })
  async findByCode(
    @Param('codparc', ParseIntPipe) codparc: number,
    @UsuarioLogado() usuario: Sessao,
  ) {
    return this.customerService.findByCode(codparc, usuario.codvend);
  }

  // 200 em vez do 201 padrão do Nest: o app trata != 200 como erro.
  @RequirePermission(PERMISSOES.CLIENTES_EDITAR)
  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cadastra um cliente no ERP.' })
  async create(
    @Body() dto: CreateCustomerDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    // Cliente cadastrado por vendedor entra na carteira dele; senão some
    // da busca, que é restrita à carteira.
    if (usuario.codvend) dto.seller_id = usuario.codvend;
    return this.customerService.create(dto);
  }

  @RequirePermission(PERMISSOES.CLIENTES_EDITAR)
  @Put(':codparc')
  @ApiOperation({
    summary: 'Altera contato e endereço do cliente.',
    description: 'CNPJ/CPF e tipo de pessoa não são alteráveis.',
  })
  async update(
    @Param('codparc', ParseIntPipe) codparc: number,
    @Body() dto: UpdateCustomerDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    return this.customerService.update(codparc, dto, usuario.codvend);
  }
}
