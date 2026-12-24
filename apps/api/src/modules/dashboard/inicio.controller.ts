import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Allow } from 'class-validator';
import { RequirePermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { InicioService, periodoValido } from './inicio.service';

class PeriodoDto {
  /** Validadas no serviço, com a mensagem que a tela mostra. */
  @ApiProperty({ example: '2026-12-01' })
  @Allow()
  de!: string;

  @ApiProperty({ example: '2026-12-31' })
  @Allow()
  ate!: string;
}

/** Números da empresa toda: por isso não basta `dashboard.ver`, que vendedor e cliente têm. */
@ApiTags('dashboard')
@RequirePermission(PERMISSOES.ADMIN_INDICADORES_VER)
@Controller('dashboard/inicio')
export class InicioController {
  constructor(private readonly inicio: InicioService) {}

  @Get('geral')
  @ApiOperation({ summary: 'Usuários, vendedores e avisos do Início.' })
  geral() {
    return this.inicio.geral();
  }

  @Get('vendas')
  @ApiOperation({ summary: 'Vendas, pedidos e ranking de vendedores no período (Sankhya).' })
  vendas(@Query() q: PeriodoDto) {
    return this.inicio.vendas(periodoValido(q.de, q.ate));
  }

  @Get('produtos')
  @ApiOperation({ summary: 'Produtos e serviços mais vendidos no período (Sankhya).' })
  produtos(@Query() q: PeriodoDto) {
    return this.inicio.produtos(periodoValido(q.de, q.ate));
  }
}
