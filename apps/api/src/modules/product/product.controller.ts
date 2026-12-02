import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  Matches,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ProductService } from './product.service';
import { RequirePermission, Sessao, UsuarioLogado } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { AcessoService } from '../../common/auth/acesso.service';

class SearchProductsDto {
  /** Código, referência, descrição ou marca. Ausente = vitrine completa. */
  @IsOptional()
  @IsString({ message: 'Busca inválida' })
  @MinLength(2, { message: 'Busque por ao menos 2 caracteres' })
  @MaxLength(60, { message: 'Busca muito longa' })
  search?: string;

  /** Cursor da rolagem infinita: último `codprod` que o app já tem. */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Cursor inválido' })
  @Min(1, { message: 'Cursor inválido' })
  depois_de?: number;

  /** Filial da consulta; ausente usa a empresa da sessão. */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Empresa inválida' })
  @Min(1, { message: 'Empresa inválida' })
  codemp?: number;

  /** Cliente, para o preço sair da tabela dele. Sem ele vale a tabela 0. */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Cliente inválido' })
  @Min(1, { message: 'Cliente inválido' })
  codparc?: number;

  /** Categoria do TGFGRU. Vale qualquer nível: filtra a subárvore inteira. */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Categoria inválida' })
  @Min(1, { message: 'Categoria inválida' })
  codgrupoprod?: number;

  /** Só os produtos em promoção vigente — a página de ofertas. */
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  promocao?: boolean;

  /** PDV do vendedor: código traz só a peça, marca filtra exata, sem similares. */
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  estrito?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

class ProductDetailDto {
  /** Filial da consulta; ausente usa a empresa da sessão. */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Empresa inválida' })
  @Min(1, { message: 'Empresa inválida' })
  codemp?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Cliente inválido' })
  @Min(1, { message: 'Cliente inválido' })
  codparc?: number;
}

class PromocoesDto extends ProductDetailDto {
  /** Códigos separados por vírgula — a página que a tela já tem. */
  @Matches(/^\d+(,\d+){0,99}$/, { message: 'Produtos inválidos' })
  codprods!: string;
}

@ApiTags('products')
@RequirePermission(PERMISSOES.CATALOGO_VER)
@Controller('products')
export class ProductController {
  constructor(
    private readonly productService: ProductService,
    private readonly acesso: AcessoService,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'Vitrine paginada; com `search` filtra por código, referência, descrição ou marca.',
  })
  async search(
    @Query() query: SearchProductsDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    const codemp = this.acesso.empresa(usuario, query.codemp);
    return this.productService.search({
      termo: query.search,
      codemp,
      // Conta de cliente vê só a própria tabela, mande o que mandar na URL.
      codparc: await this.acesso.clienteOpcional(usuario, query.codparc),
      codgrupoprod: query.codgrupoprod,
      promocao: query.promocao,
      depoisDe: query.depois_de,
      limit: query.limit,
      estrito: query.estrito,
      esconderCentavo: usuario.perfil === 'empresa',
    });
  }

  @Get('promocoes')
  @ApiOperation({
    summary:
      'Dos produtos informados, os que estão em promoção para o cliente, com o preço de tabela.',
  })
  async promocoes(
    @Query() query: PromocoesDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    const codemp = this.acesso.empresa(usuario, query.codemp);
    return this.productService.promocoes({
      codprods: query.codprods.split(',').map(Number),
      codemp,
      codparc: await this.acesso.clienteOpcional(usuario, query.codparc),
    });
  }

  @Get(':codprod/similares/codigos')
  @ApiOperation({
    summary: 'Só os códigos dos similares (TGFPAL), para avisar item semelhante no carrinho.',
  })
  async similaresCodigos(@Param('codprod', ParseIntPipe) codprod: number) {
    return this.productService.findCodigosSimilares(codprod);
  }

  @Get(':codprod/similares')
  @ApiOperation({
    summary: 'Similares do ERP (TGFPAL, painel "Produtos alternativos"), com preço do cliente.',
  })
  async similares(
    @Param('codprod', ParseIntPipe) codprod: number,
    @Query() query: ProductDetailDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    const codemp = this.acesso.empresa(usuario, query.codemp);
    return this.productService.findSimilares({
      codprod,
      codemp,
      codparc: await this.acesso.clienteOpcional(usuario, query.codparc),
      esconderCentavo: usuario.perfil === 'empresa',
    });
  }

  @Get(':codprod')
  @ApiOperation({ summary: 'Detalhe do produto com saldo por local.' })
  async findOne(
    @Param('codprod', ParseIntPipe) codprod: number,
    @Query() query: ProductDetailDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    const codemp = this.acesso.empresa(usuario, query.codemp);
    return this.productService.findOne({
      codprod,
      codemp,
      codparc: await this.acesso.clienteOpcional(usuario, query.codparc),
      esconderCentavo: usuario.perfil === 'empresa',
    });
  }
}
