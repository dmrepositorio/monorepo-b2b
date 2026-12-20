import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';
import { SyncService } from './sync.service';
import { RequirePermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';

class SyncProdutosDto {
  /** Último `codprod` recebido. Ausente começa do início. */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Cursor inválido' })
  @Min(0, { message: 'Cursor inválido' })
  depois_de?: number;

  /**
   * Modo delta: só o que mudou depois deste instante. Formato
   * `YYYY-MM-DD HH:MM:SS`. Ausente = carga completa.
   */
  @IsOptional()
  @IsString({ message: 'Data inválida' })
  @Matches(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/, {
    message: 'Use o formato YYYY-MM-DD HH:MM:SS',
  })
  desde?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5000)
  limit?: number;
}

class SyncEstoqueDto {
  @Type(() => Number)
  @IsInt({ message: 'Empresa inválida' })
  @Min(1, { message: 'Empresa inválida' })
  codemp!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Cursor inválido' })
  @Min(0, { message: 'Cursor inválido' })
  depois_de_prod?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Cursor inválido' })
  @Min(0, { message: 'Cursor inválido' })
  depois_de_local?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5000)
  limit?: number;
}

/**
 * Carga do catálogo para o app offline.
 *
 * Todas as rotas são paginadas por cursor: o app repete a chamada passando o
 * `proximo` da resposta anterior até vir nulo.
 */
@ApiTags('sync')
@RequirePermission(PERMISSOES.CATALOGO_VER)
@Controller('sync')
export class SyncController {
  constructor(private readonly syncService: SyncService) {}

  @Get('produtos')
  @ApiOperation({
    summary:
      'Produtos com preço base e agrupamento mínimo. Com `desde`, só o que mudou.',
  })
  async produtos(@Query() query: SyncProdutosDto) {
    return this.syncService.produtos({
      depoisDe: query.depois_de,
      desde: query.desde,
      limit: query.limit,
    });
  }

  @Get('estoque')
  @ApiOperation({ summary: 'Saldo por produto e local.' })
  async estoque(@Query() query: SyncEstoqueDto) {
    return this.syncService.estoque({
      codemp: query.codemp,
      depoisDeProd: query.depois_de_prod,
      depoisDeLocal: query.depois_de_local,
      limit: query.limit,
    });
  }

  @Get('tabelas-preco')
  @ApiOperation({
    summary: 'Percentual de cada tabela: preço do cliente = base x (1 + pct/100).',
  })
  async tabelas() {
    return this.syncService.tabelas();
  }

  @Get('frete')
  @ApiOperation({
    summary:
      'Faixas de frete por cidade para o app offline, derivadas das rotas das tabelas de cálculo de frete do Sankhya.',
  })
  async frete() {
    return this.syncService.frete();
  }
}
