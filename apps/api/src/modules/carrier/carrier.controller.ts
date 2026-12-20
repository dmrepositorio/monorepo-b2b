import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  IsObject,
  ValidateNested,
} from 'class-validator';
import { MedidasProdutosService } from '../catalogo-erp/medidas-produtos.service';
import { CONECTORES } from './conectores-frete';
import { ConectoresFreteService } from './conectores-frete.service';
import { ItemFrete, lerItensFrete } from './frete-volumes';
import { ComercialErpService } from '../erp-gateway/comercial-erp.service';
import { FreteService } from './frete.service';
import { ConfigFrete, FreteConfigService } from './frete-config.service';
import { FreteRegrasService } from './frete-regras.service';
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

  /**
   * Itens do carrinho, `codprod:qtd[:codvol]` separados por vírgula: o peso
   * das fórmulas (quando `peso` não vem) e os volumes dos conectores
   * (Melhor Envio, SuperFrete). Peso e medidas saem do cadastro do ERP.
   */
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  itens?: string;

  /**
   * Pedido já gravado no ERP: com a simulação do Sankhya ligada no painel, o
   * frete vem do simulador do próprio ERP (pela API Gateway).
   */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Pedido inválido' })
  @Min(1, { message: 'Pedido inválido' })
  nunota?: number;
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
      nunota: query.nunota,
      itens: itensDoFrete(query.itens),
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

const MAX_VALOR = 999_999_999_999;
const CEP = /^\d{5}-?\d{3}$/;

function itensDoFrete(texto?: string): ItemFrete[] {
  const itens = lerItensFrete(texto);
  if (!itens) throw new BadRequestException('Itens inválidos: use codprod:quantidade[:unidade], até 200.');
  return itens;
}

class ProdutosSemPesoDto {
  @IsOptional()
  @IsIn(['sem_peso', 'sem_medidas'], { message: 'Filtro: sem_peso ou sem_medidas' })
  filtro?: 'sem_peso' | 'sem_medidas';

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Grupo inválido' })
  @Min(1, { message: 'Grupo inválido' })
  grupo?: number;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  busca?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pagina?: number;

  /** Até 20.000, para a exportação em CSV. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20000)
  por_pagina?: number;
}

/** Só as chaves enviadas (o class-transformer pode criar as demais como undefined). */
const definidos = <T extends object>(o: T | undefined): Partial<T> =>
  Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined)) as Partial<T>;

class MedidasValoresDto {
  @IsOptional() @IsNumber({}, { message: 'Peso bruto inválido' }) pesobruto?: number;
  @IsOptional() @IsNumber({}, { message: 'Peso líquido inválido' }) pesoliq?: number;
  @IsOptional() @IsNumber({}, { message: 'Altura inválida' }) altura?: number;
  @IsOptional() @IsNumber({}, { message: 'Largura inválida' }) largura?: number;
  @IsOptional() @IsNumber({}, { message: 'Espessura inválida' }) espessura?: number;
}

/** Valores que a tela mostrava (null = vazio no ERP), para não gravar por cima. */
class MedidasAnterioresDto {
  @IsOptional() @IsNumber() pesobruto?: number | null;
  @IsOptional() @IsNumber() pesoliq?: number | null;
  @IsOptional() @IsNumber() altura?: number | null;
  @IsOptional() @IsNumber() largura?: number | null;
  @IsOptional() @IsNumber() espessura?: number | null;
}

class GravarMedidasDto {
  @IsObject()
  @ValidateNested()
  @Type(() => MedidasValoresDto)
  valores!: MedidasValoresDto;

  @IsObject()
  @ValidateNested()
  @Type(() => MedidasAnterioresDto)
  anteriores!: MedidasAnterioresDto;
}

class ConfigFreteDto {
  @IsBoolean()
  sankhya!: boolean;

  @IsIn(['percentual', 'valor'], { message: 'Rota sem fórmula: percentual ou valor' })
  rotaSemFormula!: 'percentual' | 'valor';

  @IsBoolean()
  simulacaoErp!: boolean;

  @IsIn(['reserva', 'sempre', 'desligado'], { message: 'Frete próprio: reserva, sempre ou desligado' })
  proprio!: 'reserva' | 'sempre' | 'desligado';

  /** Conectores, retirada e a combinar: saneados em lerConfigFrete. */
  @IsOptional()
  @IsArray()
  conectores?: unknown[];

  @IsOptional()
  @IsObject()
  retirada?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  aCombinar?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  peso?: Record<string, unknown>;
}

const valor = (campo: string) => [
  IsOptional(),
  IsNumber({ maxDecimalPlaces: 4 }, { message: `${campo} inválido` }),
  Min(0, { message: `${campo} inválido` }),
  Max(MAX_VALOR, { message: `${campo} inválido` }),
];
const aplicar = (ds: PropertyDecorator[]): PropertyDecorator => (alvo, chave) =>
  ds.forEach((d) => d(alvo, chave));

export class RegraFreteDto {
  @IsInt({ message: 'Transportadora inválida' })
  @Min(1, { message: 'Transportadora inválida' })
  codparctransp!: number;

  @IsOptional() @IsString() @MaxLength(120)
  descricao?: string | null;

  @IsOptional() @IsString() @MaxLength(30)
  modalidade?: string | null;

  @IsOptional() @IsInt({ message: 'UF inválida' }) @Min(1, { message: 'UF inválida' })
  coduf?: number | null;

  @IsOptional() @IsInt({ message: 'Cidade inválida' }) @Min(1, { message: 'Cidade inválida' })
  codcid?: number | null;

  @IsOptional() @Matches(CEP, { message: 'CEP inicial inválido' })
  cep_ini?: string | null;

  @IsOptional() @Matches(CEP, { message: 'CEP final inválido' })
  cep_fim?: string | null;

  @aplicar(valor('Total mínimo')) valor_min?: number | null;
  @aplicar(valor('Total máximo')) valor_max?: number | null;
  @aplicar(valor('Peso mínimo')) peso_min?: number | null;
  @aplicar(valor('Peso máximo')) peso_max?: number | null;
  @aplicar(valor('Valor fixo')) valor_fixo?: number | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 }, { message: 'Percentual inválido' })
  @Min(0, { message: 'Percentual inválido' })
  @Max(100, { message: 'Percentual inválido' })
  percentual?: number | null;

  @aplicar(valor('Valor por kg')) valor_kg?: number | null;
  @aplicar(valor('Pedágio')) pedagio_100kg?: number | null;
  @aplicar(valor('Mínimo')) minimo?: number | null;
  @aplicar(valor('Grátis acima de')) gratis_acima?: number | null;

  @IsOptional() @IsInt({ message: 'Prazo inválido' }) @Min(0) @Max(365)
  prazo_dias?: number | null;

  @IsOptional() @IsInt() @Min(-1000) @Max(1000)
  prioridade?: number | null;

  @IsOptional() @IsBoolean()
  padrao?: boolean | null;

  @IsOptional() @IsBoolean()
  ativo?: boolean | null;
}

class SimularFreteDto extends OpcoesFreteDto {}

/**
 * Painel » Frete: como o frete é decidido (configuração), o frete próprio do
 * B2B (regras) e o simulador, que mostra o resultado de cada fonte.
 */
@ApiTags('carriers')
@RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
@Controller('carriers/frete')
export class FreteAdminController {
  constructor(
    private readonly frete: FreteService,
    private readonly config: FreteConfigService,
    private readonly regras: FreteRegrasService,
    private readonly conectores: ConectoresFreteService,
    private readonly medidas: MedidasProdutosService,
  ) {}

  @Get('produtos-sem-peso')
  @ApiOperation({
    summary: 'Produtos do espelho sem peso bruto (ou com medidas incompletas) no cadastro do ERP.',
  })
  produtosSemPeso(@Query() q: ProdutosSemPesoDto) {
    return this.medidas.semPeso({
      filtro: q.filtro,
      grupo: q.grupo,
      busca: q.busca,
      pagina: q.pagina,
      porPagina: q.por_pagina,
    });
  }

  @Put('produtos/:codprod/medidas')
  @ApiOperation({
    summary:
      'Grava peso (kg) e medidas (mm) no cadastro do produto do Sankhya pela API Gateway; 409 se o produto mudou no ERP.',
  })
  gravarMedidas(
    @Param('codprod', ParseIntPipe) codprod: number,
    @Body() dto: GravarMedidasDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    return this.medidas.gravar(
      codprod,
      { valores: definidos(dto.valores), anteriores: definidos(dto.anteriores) },
      { id: usuario?.id ?? null, nome: usuario?.nome || usuario?.email || 'painel' },
    );
  }

  @Get('origem')
  @ApiOperation({
    summary: 'Empresa vendedora (padrão do B2B) e o CEP do cadastro dela no ERP: origem dos conectores.',
  })
  origem() {
    return this.frete.origemConectores();
  }

  @Get('conectores')
  @ApiOperation({ summary: 'Conectores de frete: token configurado no servidor e ambiente.' })
  statusConectores() {
    return CONECTORES.map((id) => this.conectores.status(id));
  }

  @Get('config')
  @ApiOperation({ summary: 'Configuração do frete (fontes e ordem).' })
  verConfig() {
    return this.config.ler();
  }

  @Put('config')
  @ApiOperation({ summary: 'Troca a configuração do frete.' })
  salvarConfig(@Body() body: ConfigFreteDto) {
    return this.config.salvar(body as unknown as Partial<ConfigFrete>);
  }

  @Get('regras')
  @ApiOperation({ summary: 'Regras do frete próprio do B2B.' })
  listarRegras() {
    return this.regras.listar();
  }

  @Post('regras')
  @ApiOperation({ summary: 'Cria uma regra de frete próprio.' })
  criarRegra(@Body() body: RegraFreteDto, @UsuarioLogado() usuario: Sessao) {
    return this.regras.criar(body, usuario.id);
  }

  @Put('regras/:id')
  @ApiOperation({ summary: 'Troca uma regra de frete próprio.' })
  alterarRegra(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: RegraFreteDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    return this.regras.alterar(id, body, usuario.id);
  }

  @Delete('regras/:id')
  @ApiOperation({ summary: 'Remove uma regra de frete próprio.' })
  removerRegra(@Param('id', ParseIntPipe) id: number) {
    return this.regras.remover(id);
  }

  @Post('simular')
  @ApiOperation({ summary: 'Simula o frete de um cliente, mostrando cada fonte.' })
  simular(@Body() body: SimularFreteDto) {
    return this.frete.calcular(body.codparc, body.total ?? 0, body.codcid, {
      codemp: body.codemp,
      peso: body.peso,
      nunota: body.nunota,
      itens: itensDoFrete(body.itens),
    });
  }
}
