import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PartialType } from '@nestjs/swagger';
import { PaginasService } from './paginas.service';
import { RequirePermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';

class SalvarPaginaDto {
  @IsString()
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/, {
    message: 'Endereço só com letras minúsculas, números e hífen (ex.: politica-de-trocas)',
  })
  @MaxLength(80)
  slug!: string;

  @IsString()
  @MinLength(2, { message: 'Informe o título' })
  @MaxLength(160)
  titulo!: string;

  @IsString()
  @MaxLength(500_000, { message: 'Conteúdo grande demais' })
  conteudo!: string;

  @IsOptional()
  @IsBoolean()
  publicada?: boolean;

  @IsOptional()
  @IsBoolean()
  no_rodape?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(32767)
  ordem?: number;
}

class AtualizarPaginaDto extends PartialType(SalvarPaginaDto) {}

/**
 * Páginas institucionais da loja (/privacidade, /quem-somos…).
 *
 * `GET publica/:slug` é **público** — é o que a loja renderiza. O resto é do
 * painel e exige `admin.paginas.gerenciar`.
 */
@ApiTags('paginas')
@Controller('paginas')
export class PaginasController {
  constructor(private readonly service: PaginasService) {}

  @Get('publica/:slug')
  @ApiOperation({ summary: 'Página publicada, para a loja.' })
  async publica(@Param('slug') slug: string) {
    return this.service.publica(slug);
  }

  @Get('rodape')
  @ApiOperation({ summary: 'Páginas marcadas para o rodapé da loja, na ordem. Público.' })
  async rodape() {
    return this.service.rodape();
  }

  @Get()
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_PAGINAS_GERENCIAR)
  async listar() {
    return this.service.listar();
  }

  @Get(':id')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_PAGINAS_GERENCIAR)
  async detalhe(@Param('id', ParseIntPipe) id: number) {
    return this.service.detalhe(id);
  }

  @Post()
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_PAGINAS_GERENCIAR)
  async criar(@Body() dto: SalvarPaginaDto) {
    return this.service.criar(dto);
  }

  @Patch(':id')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_PAGINAS_GERENCIAR)
  async atualizar(@Param('id', ParseIntPipe) id: number, @Body() dto: AtualizarPaginaDto) {
    return this.service.atualizar(id, dto);
  }

  @Delete(':id')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_PAGINAS_GERENCIAR)
  async remover(@Param('id', ParseIntPipe) id: number) {
    return this.service.remover(id);
  }
}
