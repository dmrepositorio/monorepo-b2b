import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PlateService } from './plate.service';
import { RequirePermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { ExigeRecurso } from '../../common/licenca/recurso.decorator';
import { RECURSOS } from '../../common/licenca/recursos.catalog';

@ApiTags('plate')
@ExigeRecurso(RECURSOS.BUSCA_VEICULO)
@RequirePermission(PERMISSOES.CATALOGO_VER)
@Controller('plate')
export class PlateController {
  constructor(private readonly plateService: PlateService) {}

  @Get(':placa')
  @ApiOperation({
    summary: 'Dados do veículo pela placa (APIBrasil).',
    description:
      'Consulta paga: cada placa nova consome saldo. Repetições em 24h ' +
      'saem do cache.',
  })
  async lookup(@Param('placa') placa: string) {
    return this.plateService.lookup(placa);
  }
}
