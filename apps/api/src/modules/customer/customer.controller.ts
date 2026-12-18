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
  Optional,
  Query,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CustomerService } from './customer.service';
import {
  AtenderClienteDto,
  CreateCustomerDto,
  CreateEnderecoEntregaDto,
  ListCustomersDto,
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
import { AcessoService } from '../../common/auth/acesso.service';
import { TokenService } from '../../common/auth/token.service';
import { ArquivoGateway } from '../erp-gateway/gateway.client';
import { FinanceiroClienteService } from '../erp-gateway/financeiro-cliente.service';

@ApiTags('customers')
@Controller('customers')
export class CustomerController {
  constructor(
    private readonly customerService: CustomerService,
    private readonly acesso: AcessoService,
    private readonly tokens: TokenService,
    @Optional() private readonly financeiroGw?: FinanceiroClienteService,
  ) {}

  private get financeiro(): FinanceiroClienteService {
    if (!this.financeiroGw) {
      throw new ServiceUnavailableException(
        'Financeiro e notas precisam da API Gateway do Sankhya configurada.',
      );
    }
    return this.financeiroGw;
  }

  @RequirePermission(PERMISSOES.CLIENTES_VER)
  @Get()
  @ApiOperation({
    summary: 'Busca clientes por código, CNPJ/CPF, razão social, nome fantasia ou cidade.',
  })
  async search(
    @Query() query: SearchCustomersDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    // Vendedor busca só na carteira; empresa não busca cliente nenhum.
    const codvend = this.acesso.backOffice(usuario) ? null : this.acesso.vendedor(usuario);
    return this.customerService.search(
      query.search,
      codvend,
      query.ativo,
      query.limit,
      query.pagina,
    );
  }

  @RequirePermission(PERMISSOES.CLIENTES_VER)
  @Get('lista')
  @ApiOperation({
    summary: 'Lista e busca paginada de clientes da carteira, com total, filtros e ordenação.',
  })
  async list(
    @Query() query: ListCustomersDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    const codvend = this.acesso.backOffice(usuario) ? null : this.acesso.vendedor(usuario);
    return this.customerService.list(query, codvend);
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
      this.acesso.vendedor(usuario, codvend),
      query.limit,
      query.ativo,
      query.pagina,
      query.propria,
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

  @RequirePermission(PERMISSOES.CLIENTES_VER)
  @Get(':codparc/situacao')
  @ApiOperation({
    summary: 'Situação (com aviso de bloqueio), crédito de devolução e cidade–UF do cliente.',
  })
  async situacao(
    @Param('codparc', ParseIntPipe) codparc: number,
    @UsuarioLogado() usuario: Sessao,
  ) {
    await this.acesso.exigirCliente(usuario, codparc);
    return this.customerService.situacao(codparc);
  }

  @RequirePermission(PERMISSOES.PEDIDOS_CRIAR)
  @Get(':codparc/enderecos')
  @ApiOperation({ summary: 'Endereços de entrega: o do cadastro e os salvos no ERP.' })
  async enderecos(
    @Param('codparc', ParseIntPipe) codparc: number,
    @UsuarioLogado() usuario: Sessao,
  ) {
    await this.acesso.exigirCliente(usuario, codparc);
    return this.customerService.enderecosEntrega(codparc);
  }

  // 200 em vez do 201 padrão do Nest: o app trata != 200 como erro.
  @RequirePermission(PERMISSOES.PEDIDOS_CRIAR)
  @Post(':codparc/enderecos')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cadastra endereço de entrega no ERP (contato do parceiro). Só na UF do cliente.',
  })
  async criarEndereco(
    @Param('codparc', ParseIntPipe) codparc: number,
    @Body() dto: CreateEnderecoEntregaDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    await this.acesso.exigirCliente(usuario, codparc);
    return this.customerService.criarEnderecoEntrega(codparc, dto);
  }

  @RequirePermission(PERMISSOES.PEDIDOS_CRIAR)
  @Get(':codparc/cidades')
  @ApiOperation({ summary: 'Cidades da UF do cliente, para a cidade de entrega.' })
  async cidades(
    @Param('codparc', ParseIntPipe) codparc: number,
    @UsuarioLogado() usuario: Sessao,
  ) {
    await this.acesso.exigirCliente(usuario, codparc);
    return this.customerService.cidadesEntrega(codparc);
  }

  @RequirePermission(PERMISSOES.CLIENTES_VER)
  @Get(':codparc/titulos')
  @ApiOperation({
    summary: 'Títulos a receber em aberto do cliente, com linha digitável e totais.',
  })
  async titulos(
    @Param('codparc', ParseIntPipe) codparc: number,
    @UsuarioLogado() usuario: Sessao,
  ) {
    await this.acesso.exigirCliente(usuario, codparc);
    return this.financeiro.titulos(codparc);
  }

  @RequirePermission(PERMISSOES.CLIENTES_VER)
  @Get(':codparc/titulos/:codigo/boleto')
  @ApiOperation({ summary: 'PDF do boleto de um título em aberto do cliente.' })
  async boleto(
    @Param('codparc', ParseIntPipe) codparc: number,
    @Param('codigo', ParseIntPipe) codigo: number,
    @UsuarioLogado() usuario: Sessao,
    @Res() res: Response,
  ) {
    await this.acesso.exigirCliente(usuario, codparc);
    enviarPdf(res, await this.financeiro.boleto(codparc, codigo), `boleto-${codigo}.pdf`);
  }

  @RequirePermission(PERMISSOES.CLIENTES_VER)
  @Get(':codparc/notas')
  @ApiOperation({
    summary: 'NF-e do cliente dos últimos `meses` (padrão 12, até 60), mais recentes primeiro, 30 por página (pagina começa em 0).',
  })
  async notas(
    @Param('codparc', ParseIntPipe) codparc: number,
    @Query('pagina') pagina: string | undefined,
    @Query('meses') meses: string | undefined,
    @UsuarioLogado() usuario: Sessao,
  ) {
    await this.acesso.exigirCliente(usuario, codparc);
    const p = Number(pagina ?? 0);
    const m = Number(meses ?? 0);
    return this.financeiro.notas(
      codparc,
      Number.isInteger(p) && p >= 0 ? p : 0,
      Number.isInteger(m) && m > 0 ? m : undefined,
    );
  }

  @RequirePermission(PERMISSOES.CLIENTES_VER)
  @Get(':codparc/notas/:nunota/danfe')
  @ApiOperation({ summary: 'PDF do DANFE de uma NF-e do cliente.' })
  async danfe(
    @Param('codparc', ParseIntPipe) codparc: number,
    @Param('nunota', ParseIntPipe) nunota: number,
    @UsuarioLogado() usuario: Sessao,
    @Res() res: Response,
  ) {
    await this.acesso.exigirCliente(usuario, codparc);
    enviarPdf(res, await this.financeiro.danfe(codparc, nunota), `DANFE-${nunota}.pdf`);
  }

  // Depois de cep/ e seller/, que são rotas de dois segmentos.
  @RequirePermission(PERMISSOES.CLIENTES_VER)
  @Get(':codparc')
  @ApiOperation({ summary: 'Um cliente pelo código.' })
  async findByCode(
    @Param('codparc', ParseIntPipe) codparc: number,
    @UsuarioLogado() usuario: Sessao,
  ) {
    await this.acesso.exigirCliente(usuario, codparc);
    return this.customerService.findByCode(codparc);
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
    if (!this.acesso.backOffice(usuario)) dto.seller_id = this.acesso.vendedor(usuario);
    return this.customerService.create(dto);
  }

  /**
   * Vendedor passa a atender um cliente da carteira (ou para, com `codparc`
   * nulo). Fica na sessão do servidor: preço, frete e pedidos da loja usam
   * esse cliente — o browser não escolhe por conta própria.
   */
  @RequirePermission(PERMISSOES.CLIENTES_VER)
  @Put('atendimento')
  @ApiOperation({ summary: 'Escolhe o cliente que o vendedor está atendendo.' })
  async atender(
    @Body() dto: AtenderClienteDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    let cliente: Record<string, unknown> | null = null;
    if (dto.codparc) {
      this.acesso.vendedor(usuario);
      await this.acesso.exigirCliente(usuario, dto.codparc);
      // A situação vai junto: a loja mostra logo depois de escolher o cliente.
      const [dados, situacao] = await Promise.all([
        this.customerService.findByCode(dto.codparc),
        this.customerService.situacao(dto.codparc),
      ]);
      cliente = { ...dados, situacao };
    }
    return this.tokens.gravarDados(usuario.sid, 'customer', cliente);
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
    await this.acesso.exigirCliente(usuario, codparc);
    return this.customerService.update(codparc, dto);
  }
}

function enviarPdf(res: Response, arquivo: ArquivoGateway, nomePadrao: string) {
  const nome = (arquivo.nome ?? nomePadrao).replace(/[^\w.-]/g, '_');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${nome}"`);
  res.setHeader('Content-Length', String(arquivo.conteudo.length));
  res.setHeader('Cache-Control', 'no-store');
  res.end(arquivo.conteudo);
}
