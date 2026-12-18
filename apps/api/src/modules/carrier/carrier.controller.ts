import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ComercialErpService } from '../erp-gateway/comercial-erp.service';
import { FreteService } from './frete.service';
import {
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { AcessoService } from '../../common/auth/acesso.service';

class ListCarriersDto {
  @IsOptional()
  @IsString()
  @MaxLength(60)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

class OpcoesFreteDto {
  @Type(() => Number)
  @IsInt({ message: 'Cliente inválido' })
  @Min(1, { message: 'Cliente inválido' })
  codparc!: number;

  /** Cidade de entrega escolhida; sem ela, a do cadastro do cliente. */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Cidade inválida' })
  @Min(1, { message: 'Cidade inválida' })
  codcid?: number;

  /** Total do carrinho: decide CIF/FOB e o pedido mínimo da transportadora. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Total inválido' })
  @Min(0, { message: 'Total inválido' })
  total?: number;

  /** Empresa da venda (origem do frete); sem ela, a empresa padrão. */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Empresa inválida' })
  @Min(1, { message: 'Empresa inválida' })
  codemp?: number;

  /** Peso bruto da nota, para fórmulas que usam PESO. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Peso inválido' })
  @Min(0, { message: 'Peso inválido' })
  peso?: number;
}

/**
 * Transportadoras do ERP para o pedido.
 *
 * Busca e não lista fixa: são ~610 ativas, e o seletor filtra enquanto o
 * cliente digita. Sem escolha, o ERP usa a do cadastro do cliente.
 */
@ApiTags('carriers')
@RequirePermission(PERMISSOES.PEDIDOS_CRIAR)
@Controller('carriers')
export class CarrierController {
  constructor(
    private readonly erp: ComercialErpService,
    private readonly frete: FreteService,
    private readonly acesso: AcessoService,
  ) {}

  /**
   * As opções de entrega do cliente: as transportadoras das "Tabelas para
   * cálculo de frete" do Sankhya com rota para a cidade dele, cada uma com o
   * frete calculado para o total do carrinho e o prazo da rota.
   */
  @Get('opcoes')
  @ApiOperation({
    summary:
      'Transportadoras com rota para a cidade do cliente, com frete pelas tabelas de cálculo de frete do Sankhya.',
  })
  async opcoes(@Query() query: OpcoesFreteDto, @UsuarioLogado() usuario: Sessao) {
    const codparc = await this.acesso.cliente(usuario, query.codparc);
    return this.frete.opcoes(codparc, query.total ?? 0, query.codcid, {
      codemp: query.codemp,
      peso: query.peso,
    });
  }

  @Get()
  @ApiOperation({ summary: 'Transportadoras ativas (Parceiro com TRANSPORTADORA = S).' })
  async list(@Query() query: ListCarriersDto) {
    return this.erp.buscarTransportadoras(query.search?.trim() ?? '', query.limit ?? 30);
  }
}

/**
 * Tela "Frete (Sankhya)" do painel: só leitura. O cadastro das tabelas, rotas
 * e transportadoras é feito no Sankhya (Comercial » Arquivo » Cadastros »
 * Tabelas para cálculo de frete).
 */
@ApiTags('carriers')
@RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
@Controller('carriers/tabelas-erp')
export class FreteErpController {
  constructor(private readonly frete: FreteService) {}

  @Get()
  @ApiOperation({ summary: 'Tabelas de cálculo de frete do Sankhya, com transportadoras e rotas.' })
  listar() {
    return this.frete.tabelasErp();
  }
}
