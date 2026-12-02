import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CompanyService } from './company.service';
import { Autenticado } from '../../common/auth/session.decorator';

/**
 * Filiais do grupo (TSIEMP).
 *
 * Exige `X-API-KEY` (guard global) e sessão válida (`@Autenticado()`): a lista
 * expõe estrutura societária, razão social e CNPJs, e nenhum fluxo anônimo da
 * loja ou do app depende desta rota antes do login.
 */
@ApiTags('companies')
@ApiBearerAuth()
@Autenticado()
@Controller('companies')
export class CompanyController {
  constructor(private readonly companyService: CompanyService) {}

  @Get()
  @ApiOperation({ summary: 'Filiais do grupo (TSIEMP), para escolher codemp.' })
  async list() {
    return this.companyService.list();
  }
}
