import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { FreteService } from './frete.service';

const MAX_VALOR = 999_999_999_999;

export class RegraFreteDto {
  @IsInt({ message: 'Transportadora inválida' })
  @Min(1, { message: 'Transportadora inválida' })
  codparctransp!: number;

  @IsOptional()
  @IsInt({ message: 'UF inválida' })
  @Min(1, { message: 'UF inválida' })
  coduf?: number | null;

  @IsOptional()
  @IsInt({ message: 'Cidade inválida' })
  @Min(1, { message: 'Cidade inválida' })
  codcid?: number | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Valor mínimo inválido' })
  @Min(0, { message: 'Valor mínimo inválido' })
  @Max(MAX_VALOR, { message: 'Valor mínimo inválido' })
  valor_min?: number | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Valor máximo inválido' })
  @Min(0, { message: 'Valor máximo inválido' })
  @Max(MAX_VALOR, { message: 'Valor máximo inválido' })
  valor_max?: number | null;

  @IsIn(['C', 'F', 'S', 'R'], { message: 'Tipo de frete inválido (C, F, S ou R)' })
  cif_fob!: 'C' | 'F' | 'S' | 'R';

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Valor do frete inválido' })
  @Min(0, { message: 'Valor do frete inválido' })
  @Max(MAX_VALOR, { message: 'Valor do frete inválido' })
  vlrfrete?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  tipo?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  descricao?: string | null;

  @IsOptional()
  @IsInt()
  @Min(-1000)
  @Max(1000)
  prioridade?: number | null;

  @IsOptional()
  @IsBoolean()
  padrao?: boolean | null;

  @IsOptional()
  @IsBoolean()
  ativo?: boolean | null;
}

/**
 * Cadastro das regras de frete do B2B (painel): UF, cidade, faixa do total e
 * transportadora, no lugar da view FRETE_SOCIAL da Social.
 */
@ApiTags('carriers')
@ApiBearerAuth()
@RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
@Controller('carriers/regras')
export class RegrasFreteController {
  constructor(private readonly frete: FreteService) {}

  @Get()
  @ApiOperation({ summary: 'Regras de frete cadastradas no B2B.' })
  listar() {
    return this.frete.listarRegras();
  }

  @Post()
  @ApiOperation({ summary: 'Cria uma regra de frete.' })
  criar(@Body() body: RegraFreteDto, @UsuarioLogado() usuario: Sessao) {
    return this.frete.criarRegra(body, usuario.id);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Troca uma regra de frete.' })
  alterar(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: RegraFreteDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    return this.frete.alterarRegra(id, body, usuario.id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Remove uma regra de frete.' })
  remover(@Param('id', ParseIntPipe) id: number) {
    return this.frete.removerRegra(id);
  }
}
